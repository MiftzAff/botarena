# BotArena — a replayable duel arena for autonomous bots

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MiftzAff/botarena/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MiftzAff/botarena/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a static browser app in which autonomous bot strategies compete
in replayable sealed-bid delivery duels. Watch a duel live, replay a loss
order by order from its seed, run a round-robin leaderboard, and compare two
versions of your bot against the same opponents on the same seeds.

## How to open

No build step and no network requests — the app is plain files under `game/`.

```sh
node serve.ts          # then open http://localhost:8080
# or any static server, e.g.:
npx serve game
```

(Serve it over HTTP rather than double-clicking `game/index.html`: Chrome
does not load ES modules from `file://` pages.)

## The duel

- A duel is exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and pays at most a **ceiling of 8–28 points**.
- Each bot starts every playing with **24 capacity units**. Cost is
  **3 points per capacity unit**.
- On every order both bots see the order size, the price ceiling and their
  own remaining capacity, and submit one hidden whole-number bid, or pass.
- A bid is valid only if it is **above cost**, **not above the ceiling**, and
  the bot has enough capacity left. An order with no valid bid goes to nobody.
- The **lowest valid bid wins**; on equal bids the fixed seat priority gives
  the order to **Seat A**. The winner spends the capacity and earns
  `bid − cost`.
- The same order sequence is played **twice with the seats swapped** (capacity
  resets to 24). The higher total score wins the duel; equal totals draw.

Determinism: the same seed and the same two bots always produce exactly the
same duel log. The seed and a short duel-log hash are shown in the Arena and
in large type on the Replay screen, so a replay can be verified at a glance.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders (both halves), with both bids, the
   winner, capacity left and running score visible.
2. **Replay** — open any finished duel from its seed (or import an exported
   log) and step through every order, with a plain-language reason why each
   order was won or lost.
3. **Leaderboard** — round-robin of all built-in bots, each pair in both seat
   orders, with wins/draws/losses, league points (3 per win, 1 per draw) and
   average score.
4. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same seeds; see the score difference and the orders
   where the result changed.
5. **Developer** — the bot interface, a try-your-bot sandbox, and JSON export
   and import of a full duel log.

## Built-in bots (all deterministic)

- **Sprint** — bids cost + 1 to win volume; runs out of capacity early.
- **Marge** — bids for margin, passes thin orders.
- **Taktik v1** — adapts its margin to remaining capacity and orders left.
- **Taktik v2** — prices profit per capacity unit, keeps a reserve while many
  orders remain, then spends leftover capacity in the endgame.
- **Zufall-fix** — seeded pseudo-random bids; "random", but replayable from
  the duel seed.

## Bot interface

A bot is a JavaScript function that receives the visible state and returns a
whole-number bid, or `null` to pass (`game/js/bot-interface.js`):

```js
export function myBot(state) {
  const { order, cost, capacityLeft, ordersLeft } = state;
  if (capacityLeft < order.size) return null;      // cannot carry it
  if (order.ceiling <= cost) return null;          // no valid bid exists
  const margin = Math.max(1, Math.round((order.ceiling - cost) * 0.35));
  return Math.min(order.ceiling, cost + margin);   // whole-number bid
}
```

`state` is `{ seed, half, seat, orderIndex, ordersLeft, order: { size,
ceiling }, cost, capacityLeft, scoreSoFar }` — exactly what the rules let a
bot see. A bid counts only if `cost < bid ≤ ceiling` and
`capacityLeft ≥ order.size`; Seat A wins equal bids.

## How to add a bot

1. Write your bid function as above (or paste it into the Developer page's
   sandbox first to test it against Sprint).
2. In `game/js/builtin-bots.js`, wrap it with
   `defineBot({ id, name, tagline, description, bid })` from
   `game/js/bot-interface.js`.
3. Add it to the `BUILTIN_BOTS` list — it then appears in the Arena, Replay,
   Leaderboard and Version comparison. Keep it deterministic (seed any
   randomness from the duel seed, like Zufall-fix) so duels replay exactly.

## Duel log JSON

The Developer and Replay screens export a full duel log
(`botarena-duel-log/v1`: seed, bots, orders, every bid, winner, capacity and
score after each order, totals, and the log hash) and import it back,
re-hashing on import so a tampered log is reported instead of replayed.

## Tests

```sh
node --test tests/duel-engine.test.mjs
```

Covers determinism (same seed → same hash), bid validity bounds, lowest-bid
wins, Seat A tie priority, the seat swap, no-valid-bid orders, leaderboard
math, version comparison, and the export/import round-trip.

## Layout

- `game/index.html` — the app (open via a static server, see above)
- `game/js/duel-engine.js` — pure deterministic duel engine
- `game/js/builtin-bots.js` — Sprint, Marge, Taktik v1/v2, Zufall-fix
- `game/js/bot-interface.js` — bot interface, duel-log export/import
- `game/js/leaderboard.js` — round-robin league table
- `game/js/version-compare.js` — X vs Y on identical opponents and seeds
- `game/js/arena-ui.js` — the five screens
- `main.ts` — hand-in program: writes `game/`, `screenshots/` and
  `dossier.json` to `/output` with the kit's `buildDossier`
- `screenshots/` — 1-arena, 2-replay, 3-leaderboard, 4-compare

## License

MIT — see [LICENSE](LICENSE).
