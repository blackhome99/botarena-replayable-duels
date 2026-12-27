// BotArena engine tests — run with: node --test tests/engine.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DUEL_RULES, generateOrders, validateBid, runDuel, hashDuelLog,
  runLeaderboard, compareBotVersions,
} from "../game/src/duel-engine.js";
import { REFERENCE_BOTS, taktikBot, taktikV2Bot, margeBot, sprintBot, zufallFixBot }
  from "../game/src/reference-bots.js";
import { exportDuelLogJson, importDuelLogJson } from "../game/src/bot-interface.js";

test("orders: exactly 30, size 1-5, ceiling 8-28, cost 3 per unit", () => {
  const orders = generateOrders("20261227");
  assert.equal(orders.length, 30);
  for (const order of orders) {
    assert.ok(order.size >= 1 && order.size <= 5);
    assert.ok(order.ceiling >= 8 && order.ceiling <= 28);
    assert.equal(order.cost, order.size * 3);
  }
});

test("determinism: same seed and bots give byte-identical logs", () => {
  const first = runDuel(taktikBot, margeBot, "20261227");
  const second = runDuel(taktikBot, margeBot, "20261227");
  assert.equal(JSON.stringify(first), JSON.stringify(second));
  assert.equal(first.hash, second.hash);
  const otherSeed = runDuel(taktikBot, margeBot, "42");
  assert.notEqual(first.hash, otherSeed.hash);
});

test("bid validation: above cost, at most ceiling, integer, enough capacity", () => {
  const order = { size: 2, ceiling: 14, cost: 6 };
  assert.equal(validateBid(7, order, 24).valid, true);
  assert.equal(validateBid(14, order, 24).valid, true);
  assert.equal(validateBid(6, order, 24).valid, false);   // not above cost
  assert.equal(validateBid(15, order, 24).valid, false);  // above ceiling
  assert.equal(validateBid(9.5, order, 24).valid, false); // not an integer
  assert.equal(validateBid(9, order, 1).valid, false);    // not enough capacity
  assert.equal(validateBid(null, order, 24).pass, true);
});

test("duel structure: two legs, seats swapped, capacity resets to 24", () => {
  const log = runDuel(sprintBot, zufallFixBot, "7");
  assert.equal(log.events.length, 60);
  assert.ok(log.events.slice(0, 30).every((e) => e.leg === 1 && e.seatPriorityBot === "A"));
  assert.ok(log.events.slice(30).every((e) => e.leg === 2 && e.seatPriorityBot === "B"));
  // Same order sequence in both legs.
  for (let i = 0; i < 30; i++) {
    assert.equal(log.events[i].size, log.events[i + 30].size);
    assert.equal(log.events[i].ceiling, log.events[i + 30].ceiling);
  }
  // Capacity never negative and never above the starting 24.
  for (const e of log.events) {
    assert.ok(e.capacityA >= 0 && e.capacityA <= DUEL_RULES.startingCapacity);
    assert.ok(e.capacityB >= 0 && e.capacityB <= DUEL_RULES.startingCapacity);
  }
});

test("scoring: winner earns bid minus cost, totals match the events", () => {
  const log = runDuel(taktikBot, margeBot, "20261227");
  let totalA = 0, totalB = 0;
  for (const e of log.events) {
    if (e.winner === "A") { assert.equal(e.profit, e.bidA - e.cost); totalA += e.profit; }
    if (e.winner === "B") { assert.equal(e.profit, e.bidB - e.cost); totalB += e.profit; }
    if (!e.winner) assert.equal(e.profit, 0);
  }
  assert.equal(log.totalA, totalA);
  assert.equal(log.totalB, totalB);
  assert.equal(log.winner, totalA > totalB ? "A" : totalB > totalA ? "B" : "draw");
});

test("lowest valid bid wins; equal bids go to Seat 1", () => {
  const fixed = (id, bid) => ({ id, name: id, decideBid: () => bid });
  // Both bid the same valid amount whenever possible: Seat 1 must win those.
  const log = runDuel(fixed("alpha", 20), fixed("beta", 20), "20261227");
  for (const e of log.events) {
    if (e.validA && e.validB) assert.equal(e.winner, e.seatPriorityBot);
  }
  // A strictly lower valid bid always beats a higher one.
  const log2 = runDuel(fixed("alpha", 10), fixed("beta", 20), "20261227");
  for (const e of log2.events) {
    if (e.validA && e.validB) assert.equal(e.winner, "A");
  }
});

test("no valid bid means the order goes to nobody", () => {
  const passer = (id) => ({ id, name: id, decideBid: () => null });
  const log = runDuel(passer("alpha"), passer("beta"), "1");
  assert.ok(log.events.every((e) => e.winner === null && e.profit === 0));
  assert.equal(log.winner, "draw");
});

test("leaderboard: round-robin, both seat orders, 3/1/0 points", () => {
  const league = runLeaderboard(REFERENCE_BOTS, "20261227");
  assert.equal(league.rows.length, REFERENCE_BOTS.length);
  assert.equal(league.duels.length, 20); // 10 pairs x 2 seat orders
  for (const row of league.rows) {
    assert.equal(row.played, 8);
    assert.equal(row.wins + row.draws + row.losses, 8);
    assert.equal(row.points, row.wins * 3 + row.draws);
    assert.ok(Math.abs(row.averageScore - row.totalScore / 8) < 1e-9);
  }
  const sorted = [...league.rows].sort((a, b) => b.points - a.points);
  assert.equal(league.rows[0].points, sorted[0].points);
});

test("version comparison: same opponents, same seeds, changed orders listed", () => {
  const opponents = REFERENCE_BOTS.filter((b) => b.id !== "taktik" && b.id !== "taktik-v2").slice(0, 3);
  const result = compareBotVersions(taktikBot, taktikV2Bot, opponents, ["20261227", "42"]);
  assert.equal(result.runs.length, 6);
  assert.equal(result.totals.diff, result.totals.scoreY - result.totals.scoreX);
  assert.ok(result.changedOrders.length > 0);
  // Comparing a bot with itself changes nothing.
  const identical = compareBotVersions(taktikBot, taktikBot, opponents, ["20261227"]);
  assert.equal(identical.totals.diff, 0);
  assert.equal(identical.changedOrders.length, 0);
});

test("export/import: round-trips, and a tampered log is refused", () => {
  const log = runDuel(taktikBot, margeBot, "20261227");
  const imported = importDuelLogJson(exportDuelLogJson(log));
  assert.equal(imported.hash, log.hash);
  assert.equal(hashDuelLog(imported), log.hash);
  const tampered = JSON.parse(exportDuelLogJson(log));
  tampered.totalA += 100;
  assert.throws(() => importDuelLogJson(JSON.stringify(tampered)), /Hash mismatch/);
  assert.throws(() => importDuelLogJson("not json"), /not valid JSON/);
});
