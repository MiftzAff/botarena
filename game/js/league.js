// BotArena League: a full season of replayable duels.
//
// With the 8 built-in bots, one season is a 5-round round-robin:
// 28 pairs x 5 rounds = 140 duels. Every duel is 60 sealed-bid orders
// (30 orders, seats swapped), so a season explains 8,400 orders, and the
// whole season folds into ONE hash: a chain over every duel-log hash in
// fixture order. Re-running the season from its base seed must reproduce
// the identical standings and the identical season hash — that is the
// replay guarantee, and verifyLeagueSeason() checks it mechanically.
//
// Standings use football points (3 win / 1 draw / 0 loss) with score
// difference and average score as tiebreaks, plus a sequential Elo rating
// (start 1500, K = 24) updated in fixture order, last-five form, streaks
// and per-bot order wins. Fixture seat order alternates by round so the
// fixed Seat A tie priority does not favour the same bot every round.

import { playDuel, hashText, ORDERS_PER_DUEL } from './duel-engine.js';
import { leaguePointsFor } from './leaderboard.js';

export const LEAGUE_ROUNDS = 5;
export const ELO_START = 1500;
export const ELO_K = 24;

/** Classify why an order ended as it did (the explained-orders breakdown). */
export function explainCategory(entry) {
  if (!entry.winnerSeat) return 'no-valid-bid';
  const winner = entry.seats[entry.winnerSeat];
  const loser = entry.seats[entry.winnerSeat === 'A' ? 'B' : 'A'];
  if (!loser.valid) return 'only-valid-bid';
  if (winner.bid === loser.bid) return 'tie-priority';
  return 'undercut';
}

export const EXPLAIN_CATEGORIES = [
  { id: 'undercut', label: 'Won by undercutting the other valid bid' },
  { id: 'only-valid-bid', label: 'Won with the only valid bid (rival passed / invalid)' },
  { id: 'tie-priority', label: 'Equal bids — fixed Seat A priority decided' },
  { id: 'no-valid-bid', label: 'No valid bid — order went to nobody' },
];

function emptyRow(bot) {
  return {
    botId: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0,
    leaguePoints: 0, scoreFor: 0, scoreAgainst: 0, scoreDiff: 0,
    averageScore: 0, elo: ELO_START, eloPeak: ELO_START,
    form: [], streak: '', ordersWon: 0, bestMargin: 0,
  };
}

/**
 * Run one league season. Deterministic: same bots + same base seed always
 * produce the same fixtures, standings, Elo path and season hash.
 */
export function runLeagueSeason(bots, baseSeed, rounds = LEAGUE_ROUNDS) {
  const table = new Map(bots.map((bot) => [bot.id, emptyRow(bot)]));
  const fixtures = [];
  const explained = Object.fromEntries(EXPLAIN_CATEGORIES.map((c) => [c.id, 0]));
  let explainedOrders = 0;
  let seasonHash = hashText(`botarena-league/v1:${baseSeed}:${bots.map((b) => b.id).join(',')}`);
  let biggestUpset = null;
  let closestDuel = null;
  let highestScoring = null;

  for (let round = 1; round <= rounds; round++) {
    for (let i = 0; i < bots.length; i++) {
      for (let j = i + 1; j < bots.length; j++) {
        // Alternate who is named first (Seat A in half 1) by round parity.
        const [first, second] = round % 2 === 1 ? [bots[i], bots[j]] : [bots[j], bots[i]];
        const seed = `${baseSeed}:league:r${round}:${first.id}-vs-${second.id}`;
        const duel = playDuel(first, second, seed);
        const rowFirst = table.get(first.id);
        const rowSecond = table.get(second.id);
        const scoreFirst = duel.totals[first.id];
        const scoreSecond = duel.totals[second.id];
        const margin = Math.abs(scoreFirst - scoreSecond);

        // Elo, sequential in fixture order (zero-sum, K = 24).
        const expectedFirst = 1 / (1 + 10 ** ((rowSecond.elo - rowFirst.elo) / 400));
        const actualFirst = duel.winnerBotId === null ? 0.5 : duel.winnerBotId === first.id ? 1 : 0;
        const eloBefore = { [first.id]: rowFirst.elo, [second.id]: rowSecond.elo };
        rowFirst.elo += ELO_K * (actualFirst - expectedFirst);
        rowSecond.elo += ELO_K * ((1 - actualFirst) - (1 - expectedFirst));
        rowFirst.eloPeak = Math.max(rowFirst.eloPeak, rowFirst.elo);
        rowSecond.eloPeak = Math.max(rowSecond.eloPeak, rowSecond.elo);

        for (const [bot, row, score, conceded] of [
          [first, rowFirst, scoreFirst, scoreSecond],
          [second, rowSecond, scoreSecond, scoreFirst],
        ]) {
          row.played += 1;
          row.scoreFor += score;
          row.scoreAgainst += conceded;
          if (duel.winnerBotId === null) { row.draws += 1; row.form.push('D'); }
          else if (duel.winnerBotId === bot.id) {
            row.wins += 1; row.form.push('W');
            row.bestMargin = Math.max(row.bestMargin, margin);
          } else { row.losses += 1; row.form.push('L'); }
        }

        for (const half of duel.halves) {
          for (const entry of half.entries) {
            explained[explainCategory(entry)] += 1;
            explainedOrders += 1;
            if (entry.winnerBotId) table.get(entry.winnerBotId).ordersWon += 1;
          }
        }

        // Hash chain: one season hash commits to every duel log, in order.
        seasonHash = hashText(`${seasonHash}:${duel.hash}`);

        const fixture = {
          round, seed, duel,
          firstId: first.id, secondId: second.id,
          scoreFirst, scoreSecond, margin,
          winnerBotId: duel.winnerBotId,
          eloBefore,
        };
        fixtures.push(fixture);

        if (duel.winnerBotId) {
          const loserId = duel.winnerBotId === first.id ? second.id : first.id;
          const eloGap = eloBefore[loserId] - eloBefore[duel.winnerBotId];
          if (eloGap > 0 && (!biggestUpset || eloGap > biggestUpset.eloGap)) {
            biggestUpset = { ...fixture, eloGap };
          }
        }
        if (!closestDuel || margin < closestDuel.margin) closestDuel = fixture;
        const combined = scoreFirst + scoreSecond;
        if (!highestScoring || combined > highestScoring.combined) {
          highestScoring = { ...fixture, combined };
        }
      }
    }
  }

  const rows = [...table.values()].map((row) => {
    let streakCount = 0;
    const last = row.form[row.form.length - 1];
    for (let k = row.form.length - 1; k >= 0 && row.form[k] === last; k--) streakCount += 1;
    return {
      ...row,
      leaguePoints: leaguePointsFor(row.wins, row.draws),
      scoreDiff: row.scoreFor - row.scoreAgainst,
      averageScore: row.played ? row.scoreFor / row.played : 0,
      elo: Math.round(row.elo),
      eloPeak: Math.round(row.eloPeak),
      form: row.form.slice(-5),
      streak: last ? `${last}${streakCount}` : '',
    };
  });
  rows.sort((a, b) =>
    b.leaguePoints - a.leaguePoints ||
    b.scoreDiff - a.scoreDiff ||
    b.averageScore - a.averageScore ||
    a.name.localeCompare(b.name));
  rows.forEach((row, index) => (row.rank = index + 1));

  return {
    format: 'botarena-league/v1',
    baseSeed: String(baseSeed),
    rounds,
    botCount: bots.length,
    duelCount: fixtures.length,
    ordersPerDuel: ORDERS_PER_DUEL * 2,
    explainedOrders,
    explained,
    seasonHash,
    rows,
    champion: rows[0] ?? null,
    runnerUp: rows[1] ?? null,
    fixtures,
    biggestUpset,
    closestDuel,
    highestScoring,
  };
}

/**
 * Re-run the season from its base seed and check that the season hash and
 * every standing reproduce exactly. Returns the evidence, not just a bool.
 */
export function verifyLeagueSeason(season, bots) {
  const replay = runLeagueSeason(bots, season.baseSeed, season.rounds);
  const hashMatches = replay.seasonHash === season.seasonHash;
  const standingsMatch = replay.rows.every((row, i) => {
    const original = season.rows[i];
    return original && row.botId === original.botId &&
      row.leaguePoints === original.leaguePoints &&
      row.elo === original.elo;
  });
  return {
    ok: hashMatches && standingsMatch,
    hashMatches,
    standingsMatch,
    duelsReplayed: replay.duelCount,
    explainedOrders: replay.explainedOrders,
    seasonHash: replay.seasonHash,
    champion: replay.champion?.name ?? null,
  };
}
