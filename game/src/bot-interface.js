// The BotArena developer interface: how a bot is written, and how a full
// duel log is exported to JSON and imported back for replay.
import { hashDuelLog } from "./duel-engine.js";

/**
 * A bot is a JavaScript object (or module default export) shaped like:
 *
 *   export default {
 *     id: "my-bot",
 *     name: "My Bot",
 *     decideBid(state) {
 *       // state.order        { size, ceiling, cost }  the order on the table
 *       // state.capacityLeft your remaining capacity units (starts at 24)
 *       // state.score        your running score in this duel
 *       // state.ordersLeft   orders remaining in this leg, including this one
 *       // state.leg          1 or 2 (seats swap for leg 2)
 *       // state.history      revealed results of earlier orders
 *       // state.rng()        your private seeded random stream, in [0, 1)
 *       // Return an integer bid above cost and at most the ceiling,
 *       // or null to pass. Anything else is an invalid bid and loses.
 *       return state.order.cost + 2;
 *     },
 *   };
 */
export const BOT_INTERFACE_EXAMPLE = `export default {
  id: "my-bot",
  name: "My Bot",
  decideBid(state) {
    const { order, capacityLeft, ordersLeft } = state;
    if (capacityLeft < order.size) return null;      // pass
    if (ordersLeft <= 5) return order.cost + 1;      // spend capacity late
    return Math.min(order.ceiling, order.cost + 3);  // steady margin
  },
};`;

/** Build a playable bot from simple strategy knobs (no code needed). */
export function makeCustomBot({ name, margin, lateMargin, minHeadroom }) {
  const cleanName = String(name || "Custom").slice(0, 24) || "Custom";
  return {
    id: `custom-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    name: cleanName,
    tagline: `Custom bot: margin +${margin}, late +${lateMargin}, needs headroom ${minHeadroom}.`,
    decideBid(state) {
      const { order, capacityLeft, ordersLeft } = state;
      const headroom = order.ceiling - order.cost;
      if (capacityLeft < order.size || headroom < minHeadroom) return null;
      const profit = ordersLeft <= 6 ? lateMargin : margin;
      const bid = order.cost + Math.min(profit, headroom);
      return bid > order.cost && bid <= order.ceiling ? bid : null;
    },
  };
}

/** Serialize a full duel log to pretty JSON for export. */
export function exportDuelLogJson(log) {
  return JSON.stringify(log, null, 2);
}

/**
 * Parse and verify an imported duel log. The embedded hash must match the
 * recomputed hash, so a tampered or truncated log is rejected, not replayed.
 */
export function importDuelLogJson(text) {
  let log;
  try {
    log = JSON.parse(text);
  } catch {
    throw new Error("That is not valid JSON.");
  }
  if (!log || log.format !== "botarena-duel-log/v1") {
    throw new Error("Not a BotArena duel log (missing format botarena-duel-log/v1).");
  }
  if (!Array.isArray(log.events) || log.events.length !== 60 || !Array.isArray(log.orders)) {
    throw new Error("Duel log must contain 30 orders and 60 events (two legs).");
  }
  const recomputed = hashDuelLog(log);
  if (recomputed !== log.hash) {
    throw new Error(`Hash mismatch: log says ${log.hash}, recomputed ${recomputed}. Refusing to replay.`);
  }
  return log;
}
