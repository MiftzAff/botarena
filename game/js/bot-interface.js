// BotArena developer interface: a bot is a JavaScript function that receives
// the visible state and returns a whole-number bid, or null to pass.
//   function myBot(state) { return state.cost + 2; }  // bid, or null = pass
// state = { seed, half, seat, orderIndex, ordersLeft,
//           order: { size, ceiling }, cost, capacityLeft, scoreSoFar }
// A bid counts only if cost < bid <= ceiling and capacityLeft >= order.size.

import { hashDuelLog, validateBid } from './duel-engine.js';

export const BOT_INTERFACE_EXAMPLE = `// A BotArena bot: visible state in, bid (or null = pass) out.
export function myBot(state) {
  const { order, cost, capacityLeft, ordersLeft } = state;
  if (capacityLeft < order.size) return null;      // cannot carry it
  if (order.ceiling <= cost) return null;          // no valid bid exists
  const margin = Math.max(1, Math.round((order.ceiling - cost) * 0.35));
  return Math.min(order.ceiling, cost + margin);   // whole-number bid
}`;

/** Wrap a plain bid function as a named bot the arena can seat. */
export function defineBot({ id, name, tagline, description, bid }) {
  return {
    id,
    name,
    tagline,
    description,
    // Built-ins may use the seed/seat to stay deterministic; a plain
    // developer bot just receives the visible state on every order.
    createBidder(seed, seat, half) {
      return (visibleState) => bid(visibleState, { seed, seat, half });
    },
  };
}

/** Check a developer bot's answer against the bidding rules. */
export function checkBotBid(rawBid, visibleState) {
  return validateBid(rawBid, visibleState.order, visibleState.capacityLeft);
}

/** Export a full duel log as pretty JSON (seed, orders, bids, hash). */
export function exportDuelLogJson(duel) {
  return JSON.stringify({ ...duel, hash: hashDuelLog(duel) }, null, 2);
}

/**
 * Import a duel log exported earlier. The log is re-hashed on import, so a
 * tampered or truncated log is reported instead of silently replayed.
 */
export function importDuelLogJson(text) {
  let duel;
  try {
    duel = JSON.parse(text);
  } catch {
    throw new Error('Import failed: that is not valid JSON.');
  }
  if (duel?.format !== 'botarena-duel-log/v1') {
    throw new Error('Import failed: expected a botarena-duel-log/v1 export.');
  }
  if (!Array.isArray(duel.orders) || duel.orders.length !== 30 || !Array.isArray(duel.halves) || duel.halves.length !== 2) {
    throw new Error('Import failed: a duel log holds 30 orders played twice (2 halves).');
  }
  const recomputed = hashDuelLog(duel);
  return { duel, hashMatches: duel.hash === recomputed, recomputedHash: recomputed };
}

/** Download helper used by the Developer page's Export button. */
export function downloadDuelLog(duel) {
  const blob = new Blob([exportDuelLogJson(duel)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `botarena-duel-seed-${duel.seed}-${duel.hash}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}
