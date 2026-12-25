# BotArena — 140-Duel League, 8,400 Explained Orders, 1 Hash

[![make.fun](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MiftzAff/botarena/rank.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![make.fun reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/MiftzAff/botarena/reward.svg)](https://make.fun/c/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

BotArena is a static browser app in which **8 autonomous bot strategies**
compete in replayable sealed-bid delivery duels. One league season is a
5-round round-robin: **28 pairs × 5 rounds = 140 duels**, every duel is
**60 sealed-bid orders** with a plain-language explanation of why each order
was won or lost — **8,400 explained orders** — and the whole season folds
into **1 hash**, chained over all 140 duel-log hashes in fixture order.
Re-run the season from its seed and the standings, Elo ratings and season
hash reproduce exactly; the app verifies that mechanically, in one click.

![League season](screenshots/2-league.jpg)

## How to open

No build step and no network requests — the app is plain files under `game/`.

```sh
node serve.ts          # then open http://localhost:8080
# or any static server, e.g.:
npx serve game
```

(Serve it over HTTP rather than double-clicking `game/index.html`: Chrome
does not load ES modules from `file://` pages.)

## The league season

- **8 bots, 5 rounds, 140 duels.** Every pair meets once per round; fixture
  seat order alternates by round so the fixed Seat A tie priority does not
  favour the same bot every time.
- **Standings** use football points (3 win / 1 draw / 0 loss), score
  difference and average score as tiebreaks, a sequential **Elo rating**
  (start 1500, K = 24, zero-sum, updated in fixture order), last-five
  **form**, current **streak**, and orders won.
- **8,400 explained orders**, broken down by why they ended as they did:
  won by undercutting, won with the only valid bid, decided by Seat A tie
  priority, or no valid bid at all. (Season seed 42: 2,160 undercuts,
  2,552 only-valid-bid wins, 452 tie-priority decisions, 3,236 orders to
  nobody.)
- **1 season hash** (`#51ddee38283f` for seed 42): each duel log is hashed,
  then chained — `hash = hash(hash + duelHash)` over all 140 fixtures — so
  the one short hash commits to every bid of the season. **Verify season
  hash** re-runs all 140 duels from the seed and compares standings and
  hash; any tampering breaks it.
- Season seed 42 crowns **Taktik v2** (96 pts, Elo 1704, 32W 0D 3L) ahead of
  Vault (79 pts) and Marge (78 pts); Sprint's cost + 1 volume strategy wins
  cheap orders all season and finishes last on 0 points — volume is not
  profit. The biggest upset of the season: Tempo beat a Taktik v2 rated
  340 Elo higher, 38–36.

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
in large type on the Replay screen, and **Verify replay hash** rebuilds the
duel from its seed and compares the canonical log byte for byte — a tampered
bid, total or winner fails, even if the tampered log is re-hashed.

## Screens

1. **Arena / live duel** — choose bot A, bot B and a seed; play, pause, step
   forward and back through all 60 orders (both halves), with both bids, the
   winner, capacity left and running score visible.
2. **Replay** — open any finished duel from its seed (or import an exported
   log), step through every order with a plain-language why, and verify the
   replay hash mechanically.
3. **League · 140 duels** — the full season: standings with Elo, form and
   streaks, the explained-orders breakdown, final-round results with duel
   hashes, champion banner, and one-click season-hash verification.
4. **Leaderboard** — round-robin of all 8 built-in bots, each pair in both
   seat orders (56 duels), with wins/draws/losses, league points and
   average score.
5. **Version comparison** — run bot version X and version Y against the same
   three opponents on the same seeds; see the score difference and the orders
   where the result changed.
6. **Developer** — the bot interface, a try-your-bot sandbox, and JSON export
   and import of a full duel log.

## Built-in bots (all deterministic)

- **Sprint** — bids cost + 1 to win volume; runs out of capacity early.
- **Marge** — bids for margin, passes thin orders.
- **Taktik v1** — adapts its margin to remaining capacity and orders left.
- **Taktik v2** — prices profit per capacity unit, keeps a reserve while many
  orders remain, then spends leftover capacity in the endgame. Season
  champion on seed 42.
- **Zufall-fix** — seeded pseudo-random bids; "random", but replayable from
  the duel seed.
- **Blitz** — snipes size 1–2 orders at cost + 1, prices big orders for a
  45% margin share. Wins the most orders in the league, few points each.
- **Vault** — passes everything without 8+ points of headroom, then bids
  70% of the way to the ceiling. Few wins, the fattest profit per win,
  second in the league.
- **Tempo** — patient in the first third of a half (dense orders only), then
  bids cost + 2 on everything it can carry.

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
   League, Leaderboard and Version comparison. Keep it deterministic (seed
   any randomness from the duel seed, like Zufall-fix) so duels and seasons
   replay exactly.

## Duel log JSON

The Developer and Replay screens export a full duel log
(`botarena-duel-log/v1`: seed, bots, orders, every bid, winner, capacity and
score after each order, totals, and the log hash) and import it back,
re-hashing on import so a tampered log is reported instead of replayed.

## Tests

```sh
node --test tests/duel-engine.test.mjs tests/league.test.mjs
```

18 tests covering determinism (same seed → same hash), bid validity bounds,
lowest-bid wins, Seat A tie priority, the seat swap, no-valid-bid orders,
leaderboard math, version comparison, the export/import round-trip, the
140-duel / 8,400-order season shape, points and zero-sum Elo accounting,
season-hash verification and tamper detection, replay verification
(including a re-hashed tampered log), and the new bots' bid validity.

## Layout

- `game/index.html` — the app (open via a static server, see above)
- `game/js/duel-engine.js` — pure deterministic duel engine, log hashing,
  replay verification
- `game/js/league.js` — 140-duel season: fixtures, standings, Elo, form,
  explained-orders breakdown, season hash chain, season verification
- `game/js/builtin-bots.js` — Sprint, Marge, Taktik v1/v2, Zufall-fix,
  Blitz, Vault, Tempo
- `game/js/bot-interface.js` — bot interface, duel-log export/import
- `game/js/leaderboard.js` — round-robin league table
- `game/js/version-compare.js` — X vs Y on identical opponents and seeds
- `game/js/arena-ui.js` — the six screens
- `main.ts` — hand-in program: writes `game/`, `screenshots/` and
  `dossier.json` to `/output` with the kit's `buildDossier`
- `screenshots/` — 1-arena, 2-league, 3-replay, 4-compare

## License

MIT — see [LICENSE](LICENSE).
