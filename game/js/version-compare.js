// Version comparison: bot version X and version Y face the same three
// opponents on the same seeds, so every score difference is the version's
// doing. Orders whose winner or profit changed are listed one by one.

import { playDuel } from './duel-engine.js';

function outcomeFor(duel, botId, halfIndex, orderIndex) {
  const entry = duel.halves[halfIndex].entries[orderIndex];
  const seat = entry.seats.A.botId === botId ? 'A' : 'B';
  return {
    bid: entry.seats[seat].bid,
    won: entry.winnerBotId === botId,
    profit: entry.winnerBotId === botId ? entry.profit : 0,
    winnerBotId: entry.winnerBotId,
  };
}

/** Compare version X vs version Y against identical opponents and seeds. */
export function compareBotVersions(versionX, versionY, opponents, seeds) {
  const matchups = [];
  const changedOrders = [];
  let totalX = 0;
  let totalY = 0;

  for (const opponent of opponents) {
    const row = {
      opponentId: opponent.id,
      opponentName: opponent.name,
      scoreX: 0,
      scoreY: 0,
      winsX: 0,
      drawsX: 0,
      lossesX: 0,
      winsY: 0,
      drawsY: 0,
      lossesY: 0,
    };
    for (const seed of seeds) {
      const duelX = playDuel(versionX, opponent, seed);
      const duelY = playDuel(versionY, opponent, seed);
      row.scoreX += duelX.totals[versionX.id];
      row.scoreY += duelY.totals[versionY.id];
      for (const [duel, bot, prefix] of [[duelX, versionX, 'X'], [duelY, versionY, 'Y']]) {
        if (duel.winnerBotId === null) row[`draws${prefix}`] += 1;
        else if (duel.winnerBotId === bot.id) row[`wins${prefix}`] += 1;
        else row[`losses${prefix}`] += 1;
      }
      for (let half = 0; half < 2; half++) {
        for (let order = 0; order < 30; order++) {
          const before = outcomeFor(duelX, versionX.id, half, order);
          const after = outcomeFor(duelY, versionY.id, half, order);
          if (before.won !== after.won || before.profit !== after.profit || before.bid !== after.bid) {
            changedOrders.push({
              opponentName: opponent.name,
              seed: String(seed),
              half: half + 1,
              orderIndex: order + 1,
              size: duelX.orders[order].size,
              ceiling: duelX.orders[order].ceiling,
              bidX: before.bid,
              bidY: after.bid,
              profitX: before.profit,
              profitY: after.profit,
              winnerChanged: before.won !== after.won,
            });
          }
        }
      }
    }
    row.diff = row.scoreY - row.scoreX;
    totalX += row.scoreX;
    totalY += row.scoreY;
    matchups.push(row);
  }

  return {
    versionX: { id: versionX.id, name: versionX.name },
    versionY: { id: versionY.id, name: versionY.name },
    seeds: seeds.map(String),
    matchups,
    changedOrders,
    totalX,
    totalY,
    totalDiff: totalY - totalX,
  };
}
