// League season + replay verification tests (v2).
// Run: node --test tests/league.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILTIN_BOTS, findBuiltinBot } from '../game/js/builtin-bots.js';
import { playDuel, verifyDuelReplay, hashDuelLog } from '../game/js/duel-engine.js';
import {
  runLeagueSeason, verifyLeagueSeason, explainCategory, ELO_START,
} from '../game/js/league.js';

test('league: 8 bots, 5 rounds, exactly 140 duels and 8,400 explained orders', () => {
  const season = runLeagueSeason(BUILTIN_BOTS, '42');
  assert.equal(BUILTIN_BOTS.length, 8);
  assert.equal(season.duelCount, 140);
  assert.equal(season.explainedOrders, 8400);
  const categorised = Object.values(season.explained).reduce((a, b) => a + b, 0);
  assert.equal(categorised, 8400);
  for (const row of season.rows) assert.equal(row.played, 35);
});

test('league: deterministic — same seed same standings, Elo and season hash', () => {
  const a = runLeagueSeason(BUILTIN_BOTS, '42');
  const b = runLeagueSeason(BUILTIN_BOTS, '42');
  assert.equal(a.seasonHash, b.seasonHash);
  assert.deepEqual(
    a.rows.map((r) => [r.botId, r.leaguePoints, r.elo]),
    b.rows.map((r) => [r.botId, r.leaguePoints, r.elo]),
  );
  const other = runLeagueSeason(BUILTIN_BOTS, '7');
  assert.notEqual(other.seasonHash, a.seasonHash);
});

test('league: points accounting and zero-sum Elo', () => {
  const season = runLeagueSeason(BUILTIN_BOTS, '42');
  const decisive = season.fixtures.filter((f) => f.winnerBotId).length;
  const draws = season.fixtures.length - decisive;
  const totalPoints = season.rows.reduce((n, r) => n + r.leaguePoints, 0);
  assert.equal(totalPoints, decisive * 3 + draws * 2);
  const eloSum = season.rows.reduce((n, r) => n + r.elo, 0);
  assert.ok(Math.abs(eloSum - BUILTIN_BOTS.length * ELO_START) <= BUILTIN_BOTS.length,
    `Elo sum ${eloSum} should stay near ${BUILTIN_BOTS.length * ELO_START} (rounding only)`);
  // Standings are sorted by points, then diff.
  for (let i = 1; i < season.rows.length; i++) {
    assert.ok(season.rows[i - 1].leaguePoints >= season.rows[i].leaguePoints);
  }
  assert.equal(season.champion.rank, 1);
  for (const row of season.rows) {
    assert.equal(row.form.length, 5);
    assert.ok(row.form.every((r) => 'WDL'.includes(r)));
    assert.match(row.streak, /^[WDL]\d+$/);
  }
});

test('league: verifyLeagueSeason replays the season and detects tampering', () => {
  const season = runLeagueSeason(BUILTIN_BOTS, '42');
  const check = verifyLeagueSeason(season, BUILTIN_BOTS);
  assert.equal(check.ok, true);
  assert.equal(check.duelsReplayed, 140);
  const tampered = { ...season, seasonHash: '000000000000' };
  assert.equal(verifyLeagueSeason(tampered, BUILTIN_BOTS).ok, false);
  const swapped = { ...season, rows: [...season.rows].reverse() };
  assert.equal(verifyLeagueSeason(swapped, BUILTIN_BOTS).standingsMatch, false);
});

test('explainCategory: every order lands in exactly one known category', () => {
  const duel = playDuel(findBuiltinBot('blitz'), findBuiltinBot('vault'), '42');
  const known = new Set(['undercut', 'only-valid-bid', 'tie-priority', 'no-valid-bid']);
  for (const half of duel.halves) {
    for (const entry of half.entries) {
      assert.ok(known.has(explainCategory(entry)));
      assert.ok(entry.why.length > 10, 'every order carries a plain-language why');
    }
  }
});

test('verifyDuelReplay: honest log verifies, tampered log fails', () => {
  const botA = findBuiltinBot('tempo');
  const botB = findBuiltinBot('taktik-v2');
  const duel = playDuel(botA, botB, '2026');
  const check = verifyDuelReplay(duel, botA, botB);
  assert.equal(check.ok, true);
  assert.equal(check.ordersReplayed, 60);
  assert.equal(check.replayedHash, duel.hash);

  const tampered = JSON.parse(JSON.stringify(duel));
  tampered.totals[botA.id] += 10;
  assert.equal(verifyDuelReplay(tampered, botA, botB).ok, false);
  // Even re-hashing the tampered log cannot fool the replay check.
  tampered.hash = hashDuelLog(tampered);
  const rehashed = verifyDuelReplay(tampered, botA, botB);
  assert.equal(rehashed.ok, false);
  assert.equal(rehashed.logMatches, false);
});

test('new bots Blitz, Vault, Tempo only ever bid validly or pass', () => {
  for (const id of ['blitz', 'vault', 'tempo']) {
    const bot = findBuiltinBot(id);
    assert.equal(bot.id, id);
    const duel = playDuel(bot, findBuiltinBot('sprint'), '99');
    for (const half of duel.halves) {
      for (const entry of half.entries) {
        for (const seat of ['A', 'B']) {
          const side = entry.seats[seat];
          if (side.botId !== id || side.passed) continue;
          assert.ok(Number.isInteger(side.bid));
          assert.ok(side.bid > entry.cost && side.bid <= entry.ceiling,
            `${id} bid ${side.bid} outside (cost ${entry.cost}, ceiling ${entry.ceiling}]`);
        }
      }
    }
  }
});
