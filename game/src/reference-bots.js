// Reference bots shipped with BotArena. Every bot is a plain object with a
// decideBid(state) function: it receives the visible state and returns an
// integer bid, or null to pass. All five are deterministic — Zufall-fix draws
// only from state.rng, the seeded stream the engine hands it.
// "Headroom" below is ceiling minus cost: the profit on the table.

function bidForProfit(state, profit) {
  const { order, capacityLeft } = state;
  if (capacityLeft < order.size) return null;
  const bid = order.cost + Math.max(1, Math.round(profit));
  if (bid <= order.cost || bid > order.ceiling) return null;
  return bid;
}

function headroomOf(state) {
  return state.order.ceiling - state.order.cost;
}

/** Sprint: prices keenly at about a third of the headroom to win volume. */
export const sprintBot = {
  id: "sprint",
  name: "Sprint",
  tagline: "Bids low to win volume before capacity runs out.",
  decideBid(state) {
    return bidForProfit(state, Math.max(2, headroomOf(state) * 0.34));
  },
};

/** Marge: only plays for real margin; passes thin orders entirely. */
export const margeBot = {
  id: "marge",
  name: "Marge",
  tagline: "Holds out for margin, passes anything thin.",
  decideBid(state) {
    const headroom = headroomOf(state);
    if (headroom < 5) return null;
    return bidForProfit(state, Math.max(5, headroom * 0.62));
  },
};

/** Taktik: adapts its price to remaining capacity versus orders left. */
export const taktikBot = {
  id: "taktik",
  name: "Taktik",
  tagline: "Adapts its price to capacity left and orders remaining.",
  decideBid(state) {
    const { order, capacityLeft, ordersLeft } = state;
    const headroom = headroomOf(state);
    if (headroom < 1) return null;
    if (ordersLeft > 8 && headroom < order.size * 2) return null; // too thin for its size
    const capacityPerOrder = capacityLeft / Math.max(1, ordersLeft);
    let fraction;
    if (ordersLeft <= 6) fraction = 0.15;              // spend it or lose it
    else if (capacityPerOrder < 0.8) fraction = 0.55;  // scarce: charge more
    else if (capacityPerOrder > 1.6) fraction = 0.3;   // plenty: win volume
    else fraction = 0.42;
    if (order.size >= 4 && ordersLeft > 6) fraction += 0.08; // big orders must pay
    return bidForProfit(state, headroom * fraction);
  },
};

/** Taktik v2: density-aware — small orders are cheap capacity, price them keenly. */
export const taktikV2Bot = {
  id: "taktik-v2",
  name: "Taktik v2",
  tagline: "Taktik retuned: keen on small orders, patient with big ones.",
  decideBid(state) {
    const { order, capacityLeft, ordersLeft } = state;
    const headroom = headroomOf(state);
    if (headroom < 1) return null;
    if (ordersLeft > 8 && headroom < order.size * 2) return null;
    const capacityPerOrder = capacityLeft / Math.max(1, ordersLeft);
    let fraction;
    if (ordersLeft <= 8) fraction = 0.12;
    else if (order.size <= 2) fraction = 0.35;
    else if (order.size >= 4) fraction = capacityPerOrder < 1 ? 0.6 : 0.5;
    else fraction = capacityPerOrder < 0.8 ? 0.5 : 0.42;
    return bidForProfit(state, headroom * fraction);
  },
};

/** Zufall-fix: seeded pseudo-random bids — wild, but perfectly replayable. */
export const zufallFixBot = {
  id: "zufall-fix",
  name: "Zufall-fix",
  tagline: "Seeded pseudo-random bids. Chaotic, yet replayable.",
  decideBid(state) {
    const { order, capacityLeft, rng } = state;
    const headroom = headroomOf(state);
    if (capacityLeft < order.size || headroom < 1) return null;
    if (rng() < 0.05) return null;
    return order.cost + 1 + Math.floor(rng() * headroom);
  },
};

export const REFERENCE_BOTS = [sprintBot, margeBot, taktikBot, taktikV2Bot, zufallFixBot];

export function botById(id) {
  return REFERENCE_BOTS.find((bot) => bot.id === id) ?? REFERENCE_BOTS[0];
}
