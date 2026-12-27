// BotArena duel engine: sealed-bid delivery orders, fully deterministic.
// A duel is one seeded sequence of 30 orders played twice with seats swapped.
// Seat 1 has fixed priority: on equal valid bids, the bot in Seat 1 wins.

export const DUEL_RULES = Object.freeze({
  ordersPerSequence: 30,
  legsPerDuel: 2,
  startingCapacity: 24,
  costPerUnit: 3,
  minOrderSize: 1,
  maxOrderSize: 5,
  minCeiling: 8,
  maxCeiling: 28,
  seatPriority: "Seat 1 wins ties",
});

// --- Deterministic randomness -------------------------------------------------

/** Hash any seed (string or number) to a 32-bit unsigned integer. */
export function hashSeed(seed) {
  const text = String(seed);
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32: small, fast, seedable PRNG. Same seed, same stream, everywhere. */
export function seededRandom(seed) {
  let state = hashSeed(seed) || 1;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 delivery orders for a seed: size 1-5 units, ceiling 8-28 points. */
export function generateOrders(seed) {
  const rng = seededRandom(`orders:${seed}`);
  const orders = [];
  for (let i = 0; i < DUEL_RULES.ordersPerSequence; i++) {
    const size = DUEL_RULES.minOrderSize +
      Math.floor(rng() * (DUEL_RULES.maxOrderSize - DUEL_RULES.minOrderSize + 1));
    const ceiling = DUEL_RULES.minCeiling +
      Math.floor(rng() * (DUEL_RULES.maxCeiling - DUEL_RULES.minCeiling + 1));
    orders.push({ index: i, size, ceiling, cost: size * DUEL_RULES.costPerUnit });
  }
  return orders;
}

// --- Bid validation -----------------------------------------------------------

/**
 * A bid is valid only if it is an integer above the bot's cost
 * (3 points per capacity unit), not above the price ceiling, and the bot
 * still has enough capacity. Returning null (or undefined) is a pass.
 */
export function validateBid(bid, order, capacityLeft) {
  if (bid === null || bid === undefined) return { valid: false, pass: true, reason: "passed" };
  if (!Number.isInteger(bid)) return { valid: false, pass: false, reason: `bid ${bid} is not an integer` };
  if (capacityLeft < order.size) {
    return { valid: false, pass: false, reason: `only ${capacityLeft} capacity left for a ${order.size}-unit order` };
  }
  if (bid <= order.cost) return { valid: false, pass: false, reason: `bid ${bid} is not above cost ${order.cost}` };
  if (bid > order.ceiling) return { valid: false, pass: false, reason: `bid ${bid} is above ceiling ${order.ceiling}` };
  return { valid: true, pass: false, reason: "valid bid" };
}

// --- Running a duel -----------------------------------------------------------

function visibleStateFor({ seed, leg, order, capacityLeft, score, history, rng }) {
  // Exactly what a bot may see: the order, its own capacity and score,
  // how many orders remain, the revealed history, and its private rng stream.
  return {
    seed,
    leg,
    orderIndex: order.index,
    ordersLeft: DUEL_RULES.ordersPerSequence - order.index,
    order: { size: order.size, ceiling: order.ceiling, cost: order.cost },
    capacityLeft,
    score,
    history,
    rng,
  };
}

function explainOutcome({ botA, botB, checkA, checkB, bidA, bidB, winner, seatPriorityBot }) {
  const name = (side) => (side === "A" ? botA.name : botB.name);
  if (!winner) {
    if (!checkA.valid && !checkB.valid) {
      return `No valid bid (${botA.name} ${checkA.reason}; ${botB.name} ${checkB.reason}) — order goes to nobody.`;
    }
    return "No valid bid — order goes to nobody.";
  }
  const loser = winner === "A" ? "B" : "A";
  const winBid = winner === "A" ? bidA : bidB;
  const loseBid = winner === "A" ? bidB : bidA;
  const loseCheck = winner === "A" ? checkB : checkA;
  if (!loseCheck.valid) {
    return `${name(winner)} wins with the only valid bid (${winBid}); ${name(loser)} ${loseCheck.reason}.`;
  }
  if (winBid === loseBid) {
    return `Equal bids at ${winBid} — ${name(seatPriorityBot)} holds Seat 1, and Seat 1 wins ties.`;
  }
  return `${name(winner)} wins: bid ${winBid} undercuts ${name(loser)}'s ${loseBid}.`;
}

/**
 * Run a full duel between two bots on one seed.
 * Leg 1: botA sits in Seat 1. Leg 2: the same 30 orders again, seats swapped,
 * capacity reset to 24 for both. Higher total score wins; equal is a draw.
 * Returns the complete duel log — the same seed and bots always produce
 * exactly the same log, byte for byte.
 */
export function runDuel(botA, botB, seed) {
  const orders = generateOrders(seed);
  const events = [];
  let scoreA = 0;
  let scoreB = 0;

  for (let leg = 1; leg <= DUEL_RULES.legsPerDuel; leg++) {
    const seatPriorityBot = leg === 1 ? "A" : "B"; // Seat 1 holder this leg
    let capacityA = DUEL_RULES.startingCapacity;
    let capacityB = DUEL_RULES.startingCapacity;
    const rngA = seededRandom(`bot:${seed}:${botA.id}:leg${leg}`);
    const rngB = seededRandom(`bot:${seed}:${botB.id}:leg${leg}`);
    const history = [];

    for (const order of orders) {
      const bidA = botA.decideBid(visibleStateFor({
        seed, leg, order, capacityLeft: capacityA, score: scoreA, history, rng: rngA,
      }));
      const bidB = botB.decideBid(visibleStateFor({
        seed, leg, order, capacityLeft: capacityB, score: scoreB, history, rng: rngB,
      }));
      const checkA = validateBid(bidA, order, capacityA);
      const checkB = validateBid(bidB, order, capacityB);

      let winner = null;
      if (checkA.valid && checkB.valid) {
        if (bidA < bidB) winner = "A";
        else if (bidB < bidA) winner = "B";
        else winner = seatPriorityBot;
      } else if (checkA.valid) winner = "A";
      else if (checkB.valid) winner = "B";

      let profit = 0;
      if (winner === "A") {
        profit = bidA - order.cost;
        capacityA -= order.size;
        scoreA += profit;
      } else if (winner === "B") {
        profit = bidB - order.cost;
        capacityB -= order.size;
        scoreB += profit;
      }

      const event = {
        leg,
        orderIndex: order.index,
        step: events.length,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        bidA: bidA ?? null,
        bidB: bidB ?? null,
        validA: checkA.valid,
        validB: checkB.valid,
        noteA: checkA.reason,
        noteB: checkB.reason,
        seatPriorityBot,
        winner,
        profit,
        capacityA,
        capacityB,
        scoreA,
        scoreB,
        reason: explainOutcome({ botA, botB, checkA, checkB, bidA, bidB, winner, seatPriorityBot }),
      };
      events.push(event);
      history.push({
        leg, orderIndex: order.index, size: order.size, ceiling: order.ceiling,
        bidA: event.bidA, bidB: event.bidB, winner,
      });
    }
  }

  const log = {
    format: "botarena-duel-log/v1",
    seed: String(seed),
    botA: { id: botA.id, name: botA.name },
    botB: { id: botB.id, name: botB.name },
    rules: { ...DUEL_RULES },
    orders,
    events,
    totalA: scoreA,
    totalB: scoreB,
    winner: scoreA > scoreB ? "A" : scoreB > scoreA ? "B" : "draw",
  };
  log.hash = hashDuelLog(log);
  return log;
}

/** Short stable hash of a duel log (cyrb53 over its canonical JSON). */
export function hashDuelLog(log) {
  const { hash, ...rest } = log;
  const text = JSON.stringify(rest);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return value.toString(16).padStart(14, "0").slice(0, 12);
}

// --- Leaderboard ---------------------------------------------------------------

/**
 * Round-robin league: every pair of bots duels in both seat orders
 * (A vs B and B vs A) on the same pair seed. 3 points per win, 1 per draw.
 */
export function runLeaderboard(bots, baseSeed) {
  const table = new Map(bots.map((bot) => [bot.id, {
    id: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0,
    points: 0, totalScore: 0, averageScore: 0,
  }]));
  const duels = [];

  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      const pairSeed = `${baseSeed}-${bots[i].id}-vs-${bots[j].id}`;
      for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
        const log = runDuel(first, second, pairSeed);
        duels.push({
          seed: pairSeed, botA: first.name, botB: second.name,
          totalA: log.totalA, totalB: log.totalB, winner: log.winner, hash: log.hash,
        });
        const rowA = table.get(first.id);
        const rowB = table.get(second.id);
        rowA.played++; rowB.played++;
        rowA.totalScore += log.totalA;
        rowB.totalScore += log.totalB;
        if (log.winner === "A") { rowA.wins++; rowB.losses++; rowA.points += 3; }
        else if (log.winner === "B") { rowB.wins++; rowA.losses++; rowB.points += 3; }
        else { rowA.draws++; rowB.draws++; rowA.points += 1; rowB.points += 1; }
      }
    }
  }

  const rows = [...table.values()];
  for (const row of rows) row.averageScore = row.played ? row.totalScore / row.played : 0;
  rows.sort((a, b) => b.points - a.points || b.averageScore - a.averageScore || a.name.localeCompare(b.name));
  return { baseSeed: String(baseSeed), rows, duels };
}

// --- Version comparison ---------------------------------------------------------

/**
 * Run version X and version Y of a bot against the same opponents on the
 * same seeds, then diff the two runs order by order.
 */
export function compareBotVersions(botX, botY, opponents, seeds) {
  const runs = [];
  const changedOrders = [];
  let scoreX = 0, scoreY = 0, winsX = 0, winsY = 0, drawsX = 0, drawsY = 0;

  for (const opponent of opponents) {
    for (const seed of seeds) {
      const logX = runDuel(botX, opponent, seed);
      const logY = runDuel(botY, opponent, seed);
      scoreX += logX.totalA; scoreY += logY.totalA;
      if (logX.winner === "A") winsX++; else if (logX.winner === "draw") drawsX++;
      if (logY.winner === "A") winsY++; else if (logY.winner === "draw") drawsY++;
      runs.push({
        opponent: opponent.name, seed: String(seed),
        scoreX: logX.totalA, opponentScoreX: logX.totalB, hashX: logX.hash,
        scoreY: logY.totalA, opponentScoreY: logY.totalB, hashY: logY.hash,
      });
      for (let step = 0; step < logX.events.length; step++) {
        const ex = logX.events[step];
        const ey = logY.events[step];
        const profitX = ex.winner === "A" ? ex.profit : 0;
        const profitY = ey.winner === "A" ? ey.profit : 0;
        if (ex.winner !== ey.winner || profitX !== profitY || ex.bidA !== ey.bidA) {
          changedOrders.push({
            opponent: opponent.name, seed: String(seed),
            leg: ex.leg, orderIndex: ex.orderIndex, size: ex.size, ceiling: ex.ceiling,
            bidX: ex.bidA, bidY: ey.bidA, opponentBid: ex.bidB,
            winnerX: ex.winner, winnerY: ey.winner, profitX, profitY,
          });
        }
      }
    }
  }

  return {
    botX: botX.name, botY: botY.name,
    opponents: opponents.map((o) => o.name), seeds: seeds.map(String),
    runs, changedOrders,
    totals: { scoreX, scoreY, diff: scoreY - scoreX, winsX, winsY, drawsX, drawsY },
  };
}
