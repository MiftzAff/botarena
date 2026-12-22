// Round-robin leaderboard: every pair of built-in bots duels in both seat
// orders (so Seat A tie priority helps each bot once), 3 league points for
// a win, 1 for a draw, 0 for a loss, plus each bot's average duel score.

import { playDuel } from './duel-engine.js';

export function leaguePointsFor(wins, draws) {
  return wins * 3 + draws;
}

/** Run the full round-robin on deterministic per-pair seeds. */
export function runRoundRobinLeaderboard(bots, baseSeed) {
  const table = new Map(
    bots.map((bot) => [
      bot.id,
      { botId: bot.id, name: bot.name, played: 0, wins: 0, draws: 0, losses: 0, leaguePoints: 0, totalScore: 0, averageScore: 0 },
    ]),
  );
  const matches = [];
  for (let i = 0; i < bots.length; i++) {
    for (let j = i + 1; j < bots.length; j++) {
      for (const [first, second] of [[bots[i], bots[j]], [bots[j], bots[i]]]) {
        const seed = `${baseSeed}:${first.id}-vs-${second.id}`;
        const duel = playDuel(first, second, seed);
        matches.push({ seed, duel });
        for (const bot of [first, second]) {
          const row = table.get(bot.id);
          row.played += 1;
          row.totalScore += duel.totals[bot.id];
          if (duel.winnerBotId === null) row.draws += 1;
          else if (duel.winnerBotId === bot.id) row.wins += 1;
          else row.losses += 1;
        }
      }
    }
  }
  const rows = [...table.values()].map((row) => ({
    ...row,
    leaguePoints: leaguePointsFor(row.wins, row.draws),
    averageScore: row.played ? row.totalScore / row.played : 0,
  }));
  rows.sort((a, b) => b.leaguePoints - a.leaguePoints || b.averageScore - a.averageScore || a.name.localeCompare(b.name));
  rows.forEach((row, index) => (row.rank = index + 1));
  return { baseSeed: String(baseSeed), rows, matches };
}
