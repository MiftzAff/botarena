// BotArena duel engine — pure, deterministic, no DOM and no network.
// Rules: 30 sealed-bid delivery orders (size 1-5, ceiling 8-28), each bot
// starts every playing with 24 capacity, cost is 3 points per capacity unit,
// a bid is a whole number above cost and at most the ceiling (or a pass),
// the lowest valid bid wins, Seat A wins equal bids (fixed seat priority),
// the winner spends the capacity and earns bid - cost. The same order
// sequence is played twice with the seats swapped; higher total wins.

export const ORDERS_PER_DUEL = 30;
export const START_CAPACITY = 24;
export const COST_PER_UNIT = 3;
export const TIE_PRIORITY_SEAT = 'A'; // fixed: Seat A wins equal valid bids

/** Deterministic string seed -> 32-bit integer (xmur3-style finaliser). */
export function hashSeedString(seed) {
  const text = String(seed);
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Small fast seeded PRNG (mulberry32): same seed, same stream, everywhere. */
export function createSeededRandom(seed) {
  let state = hashSeedString(seed);
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The 30 delivery orders of a seed: size 1-5 units, ceiling 8-28 points. */
export function generateOrdersFromSeed(seed) {
  const random = createSeededRandom(`botarena-orders:${seed}`);
  return Array.from({ length: ORDERS_PER_DUEL }, (_, index) => ({
    index: index + 1,
    size: 1 + Math.floor(random() * 5),
    ceiling: 8 + Math.floor(random() * 21),
  }));
}

export function orderCost(order) {
  return COST_PER_UNIT * order.size;
}

/**
 * Judge one raw bid. Returns { valid, bid, reason } — a pass is bid null,
 * anything non-integer, at/below cost, above the ceiling, or beyond the
 * bot's remaining capacity is invalid and can never win the order.
 */
export function validateBid(rawBid, order, capacityLeft) {
  const cost = orderCost(order);
  if (rawBid === null || rawBid === undefined || rawBid === 'pass') {
    return { valid: false, bid: null, passed: true, reason: 'passed' };
  }
  if (!Number.isInteger(rawBid)) {
    return { valid: false, bid: rawBid, passed: false, reason: 'not a whole number' };
  }
  if (capacityLeft < order.size) {
    return { valid: false, bid: rawBid, passed: false, reason: `only ${capacityLeft} capacity left, order needs ${order.size}` };
  }
  if (rawBid <= cost) {
    return { valid: false, bid: rawBid, passed: false, reason: `bid ${rawBid} is not above cost ${cost}` };
  }
  if (rawBid > order.ceiling) {
    return { valid: false, bid: rawBid, passed: false, reason: `bid ${rawBid} is above ceiling ${order.ceiling}` };
  }
  return { valid: true, bid: rawBid, passed: false, reason: 'valid bid' };
}

/** Plain-language reason an order ended the way it did (replay "why"). */
export function explainOrderOutcome(entry) {
  const a = entry.seats.A;
  const b = entry.seats.B;
  const name = (seat) => entry.seats[seat].botName;
  if (!entry.winnerSeat) {
    if (a.passed && b.passed) return 'Both bots passed, so the order goes to nobody.';
    const parts = [];
    if (!a.valid) parts.push(`${name('A')} (Seat A): ${a.reason}`);
    if (!b.valid) parts.push(`${name('B')} (Seat B): ${b.reason}`);
    return `No valid bid (${parts.join('; ')}), so the order goes to nobody.`;
  }
  const winner = entry.seats[entry.winnerSeat];
  const loserSeat = entry.winnerSeat === 'A' ? 'B' : 'A';
  const loser = entry.seats[loserSeat];
  const profit = winner.bid - entry.cost;
  if (!loser.valid) {
    return `${winner.botName} wins with the only valid bid ${winner.bid} (${loser.botName}: ${loser.reason}); earns ${winner.bid} - cost ${entry.cost} = +${profit}.`;
  }
  if (winner.bid === loser.bid) {
    return `Equal bids ${winner.bid} = ${loser.bid}: fixed seat priority gives the order to Seat ${TIE_PRIORITY_SEAT} (${winner.botName}); earns ${winner.bid} - cost ${entry.cost} = +${profit}.`;
  }
  return `${winner.botName}'s bid ${winner.bid} is lower than ${loser.botName}'s ${loser.bid}, so ${winner.botName} wins and earns ${winner.bid} - cost ${entry.cost} = +${profit}.`;
}

/**
 * Play one playing of the order sequence. seatABot / seatBBot are bot
 * objects (see bot-interface.js): createBidder(seed, seat) returns the
 * bidding function that receives only the visible state.
 */
export function playHalfDuel({ orders, seed, half, seatABot, seatBBot }) {
  const bidders = {
    A: seatABot.createBidder(seed, 'A', half),
    B: seatBBot.createBidder(seed, 'B', half),
  };
  const bots = { A: seatABot, B: seatBBot };
  const capacity = { A: START_CAPACITY, B: START_CAPACITY };
  const score = { A: 0, B: 0 };
  const entries = [];

  for (const order of orders) {
    const seats = {};
    for (const seat of ['A', 'B']) {
      // The visible state: exactly what the brief lets a bot see.
      const visibleState = {
        seed: String(seed),
        half,
        seat,
        orderIndex: order.index,
        ordersLeft: ORDERS_PER_DUEL - order.index,
        order: { size: order.size, ceiling: order.ceiling },
        cost: orderCost(order),
        capacityLeft: capacity[seat],
        scoreSoFar: score[seat],
      };
      let rawBid;
      try {
        rawBid = bidders[seat](visibleState);
      } catch {
        rawBid = null; // a crashing bot passes; the duel stays replayable
      }
      const judged = validateBid(rawBid, order, capacity[seat]);
      seats[seat] = { botId: bots[seat].id, botName: bots[seat].name, ...judged };
    }

    let winnerSeat = null;
    if (seats.A.valid && seats.B.valid) {
      winnerSeat = seats.A.bid <= seats.B.bid ? TIE_PRIORITY_SEAT : 'B';
    } else if (seats.A.valid) winnerSeat = 'A';
    else if (seats.B.valid) winnerSeat = 'B';

    let profit = 0;
    if (winnerSeat) {
      profit = seats[winnerSeat].bid - orderCost(order);
      capacity[winnerSeat] -= order.size;
      score[winnerSeat] += profit;
    }

    const entry = {
      half,
      orderIndex: order.index,
      size: order.size,
      ceiling: order.ceiling,
      cost: orderCost(order),
      seats,
      winnerSeat,
      winnerBotId: winnerSeat ? seats[winnerSeat].botId : null,
      profit,
      capacityAfter: { ...capacity },
      scoreAfter: { ...score },
    };
    entry.why = explainOrderOutcome(entry);
    entries.push(entry);
  }

  return {
    half,
    seatABotId: seatABot.id,
    seatBBotId: seatBBot.id,
    entries,
    scoreBySeat: { ...score },
    capacityLeftBySeat: { ...capacity },
  };
}

/**
 * Play a full duel: the seed's 30 orders twice, seats swapped for the
 * second playing, each bot restarting at 24 capacity. Higher total wins.
 */
export function playDuel(botA, botB, seed) {
  const orders = generateOrdersFromSeed(seed);
  const half1 = playHalfDuel({ orders, seed, half: 1, seatABot: botA, seatBBot: botB });
  const half2 = playHalfDuel({ orders, seed, half: 2, seatABot: botB, seatBBot: botA });
  const totals = {
    [botA.id]: half1.scoreBySeat.A + half2.scoreBySeat.B,
    [botB.id]: half1.scoreBySeat.B + half2.scoreBySeat.A,
  };
  const winnerBotId =
    totals[botA.id] === totals[botB.id] ? null : totals[botA.id] > totals[botB.id] ? botA.id : botB.id;
  const duel = {
    format: 'botarena-duel-log/v1',
    seed: String(seed),
    bots: [
      { id: botA.id, name: botA.name },
      { id: botB.id, name: botB.name },
    ],
    tiePrioritySeat: TIE_PRIORITY_SEAT,
    orders,
    halves: [half1, half2],
    totals,
    winnerBotId,
    result: winnerBotId === null ? 'draw' : 'win',
  };
  duel.hash = hashDuelLog(duel);
  return duel;
}

/** Canonical JSON of the parts of a duel that must replay identically. */
export function canonicalDuelLog(duel) {
  return JSON.stringify({
    seed: duel.seed,
    bots: duel.bots.map((bot) => bot.id),
    orders: duel.orders.map((order) => [order.size, order.ceiling]),
    halves: duel.halves.map((half) =>
      half.entries.map((entry) => [
        entry.seats.A.bid,
        entry.seats.B.bid,
        entry.winnerSeat,
        entry.profit,
        entry.capacityAfter.A,
        entry.capacityAfter.B,
        entry.scoreAfter.A,
        entry.scoreAfter.B,
      ]),
    ),
    totals: duel.totals,
    winnerBotId: duel.winnerBotId,
  });
}

/** Short hash of any text (cyrb53, 12 hex chars) — duel logs, season chains. */
export function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return ((h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')).slice(0, 12);
}

/** Short duel-log hash shown next to the seed. */
export function hashDuelLog(duel) {
  return hashText(canonicalDuelLog(duel));
}

/**
 * Verify a duel log by replaying it: rebuild the duel from its seed and
 * the two bots, then compare the canonical log and its hash byte for
 * byte. A tampered bid, total or winner makes this return ok: false.
 */
export function verifyDuelReplay(duel, botA, botB) {
  const replayed = playDuel(botA, botB, duel.seed);
  const logMatches = canonicalDuelLog(replayed) === canonicalDuelLog(duel);
  const hashMatches = replayed.hash === duel.hash;
  return {
    ok: logMatches && hashMatches,
    logMatches,
    hashMatches,
    ordersReplayed: replayed.halves.reduce((n, half) => n + half.entries.length, 0),
    expectedHash: duel.hash,
    replayedHash: replayed.hash,
  };
}
