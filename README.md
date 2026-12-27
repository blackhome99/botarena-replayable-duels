# BotArena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/blackhome99/botarena-replayable-duels/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/blackhome99/botarena-replayable-duels/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable duel arena for autonomous bots. Two bot strategies compete in
sealed-bid delivery-order duels: watch a duel live, replay a loss move by
move from its seed, run a round-robin league, and compare two versions of
your own bot on identical tasks.

The app is plain static files, runs fully offline in desktop Chrome, and
makes no network requests. No build step, no dependencies, no tracking.

## How to open the app

Serve the `game/` folder with any static HTTP server, then open it in a
browser:

```sh
cd game
python3 -m http.server 8080
# open http://localhost:8080
```

(ES modules need an HTTP origin, so double-clicking `index.html` will not
load the scripts in Chrome — use the server above, or `npx serve game`.)

Deep links for specific screens: `?shot=arena&seed=20261227&a=taktik&b=marge&step=11`,
`?shot=replay&step=1`, `?shot=leaderboard`, `?shot=compare`.

## The duel rules

- A duel is exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and pays at most an **8–28 point price ceiling**.
- Each bot starts with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their
  own remaining capacity, and each submits one hidden integer bid, or passes.
- A bid is valid only if it is **above the bot's cost (3 points per capacity
  unit)**, **not above the ceiling**, and the bot has enough capacity left.
- The **lowest valid bid wins**. On equal bids, fixed seat priority decides:
  **Seat 1 wins ties** (shown on screen).
- The winner spends the capacity and earns **its own bid minus its cost**.
- The whole 30-order sequence is **played twice with the seats swapped**
  (capacity resets to 24 for leg 2). Higher total score wins; equal totals
  are a draw. An order with no valid bid goes to nobody.

The same seed and the same two bots always produce exactly the same duel
log. The seed and a short hash of the log are shown large on the Arena and
Replay screens.

## Screens

1. **Arena / live duel** — pick bot A, bot B and a seed; play, pause, and
   step forward/back through all 60 orders with both bids, the winner,
   capacity left and running score visible.
2. **Replay** — open any finished duel from its seed and step through every
   order, with the reason each order was won or lost.
3. **Leaderboard** — round-robin of all built-in bots (each pair in both
   seat orders), with W/D/L, league points (3 per win, 1 per draw) and
   average score.
4. **Version comparison** — run version X and version Y against the same
   three opponents on the same seeds; see the score difference and every
   order where the result changed.
5. **Developer** — the bot interface, a no-code custom bot builder, and
   JSON export/import of a full duel log (import verifies the log hash).

## Built-in bots

All deterministic; `Zufall-fix` draws only from its seeded stream.

| Bot | Strategy |
| --- | --- |
| Sprint | Bids low (~34% of headroom) to win volume. |
| Marge | Holds out for margin (~62% of headroom), passes thin orders. |
| Taktik | Adapts its price to remaining capacity vs orders left. |
| Taktik v2 | Density-aware retune: keen on small orders, patient with big ones. |
| Zufall-fix | Seeded pseudo-random bids — chaotic, yet replayable. |

## The bot interface

A bot is a JavaScript object or module with a `decideBid(state)` function.
The engine calls it once per order with only what that bot may see, and it
returns an integer bid, or `null` to pass:

```js
export default {
  id: "my-bot",
  name: "My Bot",
  decideBid(state) {
    // state.order        { size, ceiling, cost }  the order on the table
    // state.capacityLeft your remaining capacity units (starts at 24)
    // state.score        your running score in this duel
    // state.ordersLeft   orders remaining in this leg, including this one
    // state.leg          1 or 2 (seats swap for leg 2)
    // state.history      revealed results of earlier orders
    // state.rng()        your private seeded random stream, in [0, 1)
    const { order, capacityLeft, ordersLeft } = state;
    if (capacityLeft < order.size) return null;      // pass
    if (ordersLeft <= 5) return order.cost + 1;      // spend capacity late
    return Math.min(order.ceiling, order.cost + 3);  // steady margin
  },
};
```

A bid at or below cost, above the ceiling, non-integer, or beyond your
remaining capacity is invalid and loses the order. Use `state.rng()` (never
`Math.random()`) so your bot stays deterministic and replayable.

## How to add a bot

1. Add your bot object to `game/src/reference-bots.js` (or a new module and
   import it in `game/src/app.js`), following the interface above.
2. Add it to the `REFERENCE_BOTS` array — it then appears in every bot
   picker, the leaderboard, and version comparison automatically.
3. Or skip code entirely: the Developer screen's custom bot builder creates
   a playable bot from margin knobs.

## Repository layout

```
game/index.html          app shell (open via a static server)
game/style.css           arena theme, system fonts only
game/src/duel-engine.js  deterministic engine: orders, bids, legs, hash,
                         leaderboard, version comparison
game/src/reference-bots.js  the five built-in bots
game/src/bot-interface.js   bot interface docs, custom bot builder,
                            duel-log JSON export/import with hash check
game/src/app.js          the five screens, driven by the engine
screenshots/             real captures of the running app
main.ts                  Node 22 entry program: writes game/, screenshots/
                         and dossier.json to /output (MAKEFUN_OUTPUT_DIR locally)
vendor/makefun-game.ts   make.fun's dossier library, vendored unchanged
tests/engine.test.mjs    engine tests: node --test tests/engine.test.mjs
```

## Tests

```sh
node --test tests/engine.test.mjs
```

Covers order generation, determinism (same seed → byte-identical log), bid
validation, seat swap and capacity reset, scoring, tie priority, the
leaderboard, version comparison, and log export/import tamper refusal.

## License

MIT — see [LICENSE](LICENSE).

---

<sub>Entered on [make.fun](https://make.fun/?ref=f6c1z0pe&utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>
