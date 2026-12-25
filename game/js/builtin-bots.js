// The built-in reference bots. Every one is deterministic: same seed, same
// seat, same bids — Zufall-fix draws only from its own seeded stream.

import { createSeededRandom } from './duel-engine.js';
import { defineBot } from './bot-interface.js';

function canBid(state) {
  return state.capacityLeft >= state.order.size && state.order.ceiling > state.cost;
}

/** Sprint: bids cost + 1 to win volume, spends capacity fast. */
export const sprintBot = defineBot({
  id: 'sprint',
  name: 'Sprint',
  tagline: 'cost + 1, win volume',
  description: 'Always bids one point above cost. Wins almost every order it can carry, earns little per order, and runs out of capacity early.',
  bid(state) {
    return canBid(state) ? state.cost + 1 : null;
  },
});

/** Marge: bids for margin, passes thin orders. */
export const margeBot = defineBot({
  id: 'marge',
  name: 'Marge',
  tagline: 'margin first, passes thin orders',
  description: 'Bids halfway between cost and ceiling and passes when the best possible margin is under 4 points. Few wins, fat profit each.',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.cost;
    if (headroom < 4) return null;
    return state.cost + Math.max(2, Math.round(headroom * 0.55));
  },
});

/** Taktik v1: adapts its margin to capacity left vs orders left. */
export const taktikV1Bot = defineBot({
  id: 'taktik-v1',
  name: 'Taktik v1',
  tagline: 'adapts to capacity and orders left',
  description: 'First Taktik version: when capacity is plentiful for the orders remaining it bids low to fill the van; when capacity is scarce it holds out for margin.',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.cost;
    const capacityPerOrder = state.capacityLeft / Math.max(1, state.ordersLeft + 1);
    const share = capacityPerOrder > 1.6 ? 0.18 : capacityPerOrder > 1 ? 0.35 : 0.55;
    return state.cost + Math.max(1, Math.round(headroom * share));
  },
});

/**
 * Taktik v2: the improved version compared against v1. It prices profit per
 * capacity unit, saves room for dense orders early, and spends leftover
 * capacity aggressively in the last orders instead of stranding it.
 */
export const taktikV2Bot = defineBot({
  id: 'taktik-v2',
  name: 'Taktik v2',
  tagline: 'profit per unit, spends late capacity',
  description: 'Second Taktik version: ranks orders by profit per capacity unit, keeps a reserve while many orders remain, then bids cost + 1 near the end so no capacity is wasted.',
  bid(state) {
    if (!canBid(state)) return null;
    const { order, cost, capacityLeft, ordersLeft } = state;
    const headroom = order.ceiling - cost;
    const profitPerUnitAtCeiling = headroom / order.size;
    // Early: skip thin orders and keep capacity for denser ones — with 90
    // units of demand against 48 of supply, patience is worth points.
    if (ordersLeft > 6 && profitPerUnitAtCeiling < 1.6) return null;
    if (ordersLeft <= 4) return cost + 1; // stranded capacity earns nothing
    const scarcity = capacityLeft / Math.max(1, ordersLeft + 1);
    const share = scarcity > 1.8 ? 0.3 : scarcity > 1.2 ? 0.42 : 0.5;
    return Math.min(order.ceiling, cost + Math.max(1, Math.round(headroom * share)));
  },
});

/** Zufall-fix: seeded pseudo-random bids — "random", but replayable. */
export const zufallFixBot = {
  id: 'zufall-fix',
  name: 'Zufall-fix',
  tagline: 'seeded pseudo-random, replayable',
  description: 'Draws each bid from a random stream seeded by the duel seed and its seat, so its "random" play replays exactly from the seed.',
  createBidder(seed, seat, half) {
    const random = createSeededRandom(`zufall-fix:${seed}:${seat}:${half}`);
    return (state) => {
      const draw = random();
      if (!canBid(state) || draw < 0.18) return null;
      const headroom = state.order.ceiling - state.cost;
      return state.cost + 1 + Math.floor(random() * headroom);
    };
  },
};

/** Blitz: snipes small orders at cost + 1, prices big ones for margin. */
export const blitzBot = defineBot({
  id: 'blitz',
  name: 'Blitz',
  tagline: 'snipes small orders, margins the big',
  description: 'Bids cost + 1 on orders of size 1-2 to bank cheap volume, and asks a 45% margin share on size 3-5 so big capacity is never spent thin.',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.cost;
    if (state.order.size <= 2) return state.cost + 1;
    return Math.min(state.order.ceiling, state.cost + Math.max(2, Math.round(headroom * 0.45)));
  },
});

/** Vault: only opens for fat headroom, then bids high to protect margin. */
export const vaultBot = defineBot({
  id: 'vault',
  name: 'Vault',
  tagline: 'passes everything but fat orders',
  description: 'Passes unless the ceiling leaves at least 8 points of headroom, then bids 70% of the way to the ceiling. Very few wins, the fattest profit per win in the arena.',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.cost;
    if (headroom < 8 && state.ordersLeft > 3) return null;
    if (state.ordersLeft <= 3) return state.cost + 1; // spend stranded capacity
    return Math.min(state.order.ceiling, state.cost + Math.round(headroom * 0.7));
  },
});

/** Tempo: waits out the opening, then attacks the second half of the book. */
export const tempoBot = defineBot({
  id: 'tempo',
  name: 'Tempo',
  tagline: 'patient early, aggressive late',
  description: 'In the first third of a half it only takes dense orders (profit per unit at the ceiling of 2+); after that it bids cost + 2 on everything it can carry, so its capacity is spent where rivals are already empty.',
  bid(state) {
    if (!canBid(state)) return null;
    const headroom = state.order.ceiling - state.cost;
    if (state.ordersLeft > 19 && headroom / state.order.size < 2) return null;
    return Math.min(state.order.ceiling, state.cost + 2);
  },
});

export const BUILTIN_BOTS = [
  sprintBot, margeBot, taktikV1Bot, taktikV2Bot, zufallFixBot,
  blitzBot, vaultBot, tempoBot,
];

export function findBuiltinBot(botId) {
  return BUILTIN_BOTS.find((bot) => bot.id === botId) ?? BUILTIN_BOTS[0];
}
