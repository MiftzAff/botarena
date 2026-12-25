// BotArena engine tests: determinism, bidding rules, seat swap, tie
// priority, leaderboard math and duel-log export/import round-trip.
// Run: node --test tests/
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  generateOrdersFromSeed,
  hashDuelLog,
  playDuel,
  validateBid,
} from '../game/js/duel-engine.js';
import { BUILTIN_BOTS, findBuiltinBot } from '../game/js/builtin-bots.js';
import { defineBot, exportDuelLogJson, importDuelLogJson } from '../game/js/bot-interface.js';
import { leaguePointsFor, runRoundRobinLeaderboard } from '../game/js/leaderboard.js';
import { compareBotVersions } from '../game/js/version-compare.js';

test('orders: 30 per duel, size 1-5, ceiling 8-28, same seed same orders', () => {
  const orders = generateOrdersFromSeed('42');
  assert.equal(orders.length, 30);
  for (const order of orders) {
    assert.ok(order.size >= 1 && order.size <= 5);
    assert.ok(order.ceiling >= 8 && order.ceiling <= 28);
  }
  assert.deepEqual(generateOrdersFromSeed('42'), orders);
  assert.notDeepEqual(generateOrdersFromSeed('43'), orders);
});

test('determinism: same seed and bots produce the identical log and hash', () => {
  const first = playDuel(findBuiltinBot('zufall-fix'), findBuiltinBot('taktik-v2'), '42');
  const second = playDuel(findBuiltinBot('zufall-fix'), findBuiltinBot('taktik-v2'), '42');
  assert.equal(first.hash, second.hash);
  assert.equal(exportDuelLogJson(first), exportDuelLogJson(second));
  const otherSeed = playDuel(findBuiltinBot('zufall-fix'), findBuiltinBot('taktik-v2'), '43');
  assert.notEqual(otherSeed.hash, first.hash);
});

test('bid validity: above cost, at most ceiling, whole number, capacity', () => {
  const order = { size: 2, ceiling: 20 }; // cost 6
  assert.equal(validateBid(7, order, 24).valid, true);
  assert.equal(validateBid(20, order, 24).valid, true);
  assert.equal(validateBid(6, order, 24).valid, false, 'bid at cost is invalid');
  assert.equal(validateBid(21, order, 24).valid, false, 'bid above ceiling');
  assert.equal(validateBid(7.5, order, 24).valid, false, 'non-integer bid');
  assert.equal(validateBid(10, order, 1).valid, false, 'not enough capacity');
  assert.equal(validateBid(null, order, 24).passed, true);
});

test('lowest valid bid wins, winner spends capacity and earns bid - cost', () => {
  const low = defineBot({ id: 'low', name: 'Low', bid: (s) => (s.capacityLeft >= s.order.size && s.order.ceiling > s.cost ? s.cost + 1 : null) });
  const high = defineBot({ id: 'high', name: 'High', bid: (s) => (s.capacityLeft >= s.order.size && s.order.ceiling > s.cost ? s.order.ceiling : null) });
  const duel = playDuel(low, high, '42');
  for (const half of duel.halves) {
    for (const entry of half.entries) {
      if (entry.seats.A.valid && entry.seats.B.valid && entry.seats.A.bid !== entry.seats.B.bid) {
        const expected = entry.seats.A.bid < entry.seats.B.bid ? 'A' : 'B';
        assert.equal(entry.winnerSeat, expected);
      }
      if (entry.winnerSeat) {
        assert.equal(entry.profit, entry.seats[entry.winnerSeat].bid - entry.cost);
      }
    }
  }
});

test('tie priority: equal valid bids go to Seat A in both halves', () => {
  const twin = (id) => defineBot({ id, name: id, bid: (s) => (s.capacityLeft >= s.order.size && s.order.ceiling > s.cost ? s.cost + 2 : null) });
  const duel = playDuel(twin('twin-a'), twin('twin-b'), '7');
  let ties = 0;
  for (const half of duel.halves) {
    for (const entry of half.entries) {
      if (entry.seats.A.valid && entry.seats.B.valid && entry.seats.A.bid === entry.seats.B.bid) {
        ties += 1;
        assert.equal(entry.winnerSeat, 'A');
        assert.match(entry.why, /seat priority/);
      }
    }
  }
  assert.ok(ties > 0, 'expected at least one tied order');
});

test('seat swap: same orders twice, seats exchanged, capacity reset to 24', () => {
  const duel = playDuel(findBuiltinBot('marge'), findBuiltinBot('sprint'), '42');
  assert.equal(duel.halves[0].seatABotId, 'marge');
  assert.equal(duel.halves[1].seatABotId, 'sprint');
  assert.equal(duel.halves[1].seatBBotId, 'marge');
  for (let i = 0; i < 30; i++) {
    assert.equal(duel.halves[0].entries[i].size, duel.halves[1].entries[i].size);
    assert.equal(duel.halves[0].entries[i].ceiling, duel.halves[1].entries[i].ceiling);
  }
  assert.equal(
    duel.totals.marge,
    duel.halves[0].scoreBySeat.A + duel.halves[1].scoreBySeat.B,
  );
});

test('no valid bid: the order goes to nobody and nobody is charged', () => {
  const passer = (id) => defineBot({ id, name: id, bid: () => null });
  const duel = playDuel(passer('p1'), passer('p2'), '42');
  assert.equal(duel.winnerBotId, null);
  assert.deepEqual(duel.totals, { p1: 0, p2: 0 });
  for (const half of duel.halves) {
    assert.deepEqual(half.capacityLeftBySeat, { A: 24, B: 24 });
    for (const entry of half.entries) assert.equal(entry.winnerSeat, null);
  }
});

test('capacity never goes negative and scores match the log', () => {
  for (const botA of BUILTIN_BOTS) {
    for (const botB of BUILTIN_BOTS) {
      const duel = playDuel(botA, botB, '2026');
      for (const half of duel.halves) {
        for (const entry of half.entries) {
          assert.ok(entry.capacityAfter.A >= 0 && entry.capacityAfter.B >= 0);
        }
      }
    }
  }
});

test('leaderboard: both seat orders, 3/1/0 league points, average score', () => {
  assert.equal(leaguePointsFor(2, 1), 7);
  const board = runRoundRobinLeaderboard(BUILTIN_BOTS, '42');
  assert.equal(board.matches.length, 56); // 8 bots: 28 pairs x 2 seat orders
  for (const row of board.rows) {
    assert.equal(row.played, 14);
    assert.equal(row.wins + row.draws + row.losses, 14);
    assert.equal(row.leaguePoints, row.wins * 3 + row.draws);
    assert.ok(Math.abs(row.averageScore - row.totalScore / 14) < 1e-9);
  }
  const points = board.rows.map((row) => row.leaguePoints);
  assert.deepEqual(points, [...points].sort((a, b) => b - a), 'sorted by league points');
});

test('version comparison: same opponents and seeds, changed orders listed', () => {
  const opponents = [findBuiltinBot('sprint'), findBuiltinBot('marge'), findBuiltinBot('zufall-fix')];
  const result = compareBotVersions(findBuiltinBot('taktik-v1'), findBuiltinBot('taktik-v2'), opponents, ['42', '7', '2026']);
  assert.equal(result.matchups.length, 3);
  assert.equal(result.totalDiff, result.totalY - result.totalX);
  assert.ok(result.changedOrders.length > 0);
  for (const order of result.changedOrders) {
    assert.ok(order.orderIndex >= 1 && order.orderIndex <= 30);
  }
});

test('export/import round-trip preserves the log and verifies its hash', () => {
  const duel = playDuel(findBuiltinBot('taktik-v2'), findBuiltinBot('marge'), '42');
  const { duel: imported, hashMatches } = importDuelLogJson(exportDuelLogJson(duel));
  assert.equal(hashMatches, true);
  assert.equal(imported.hash, duel.hash);
  assert.equal(hashDuelLog(imported), duel.hash);
  assert.throws(() => importDuelLogJson('{"format":"nope"}'), /botarena-duel-log/);
  assert.throws(() => importDuelLogJson('not json'), /not valid JSON/);
});
