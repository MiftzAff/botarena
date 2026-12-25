// BotArena screens: Arena live duel, Replay from seed (with hash
// verification), the 140-duel League season, round-robin Leaderboard,
// Version comparison, and the Developer page (bot interface + JSON
// export/import). Every screen is driven by the pure duel engine.

import { playDuel, verifyDuelReplay, START_CAPACITY } from './duel-engine.js';
import { runLeagueSeason, verifyLeagueSeason, EXPLAIN_CATEGORIES } from './league.js';
import { BUILTIN_BOTS, findBuiltinBot } from './builtin-bots.js';
import { runRoundRobinLeaderboard } from './leaderboard.js';
import { compareBotVersions } from './version-compare.js';
import {
  BOT_INTERFACE_EXAMPLE,
  defineBot,
  downloadDuelLog,
  exportDuelLogJson,
  importDuelLogJson,
} from './bot-interface.js';

const app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
if (shot) document.body.classList.add('shot');

const state = {
  screen: 'arena',
  arena: { botA: 'zufall-fix', botB: 'taktik-v2', seed: '42', step: 9, playing: false, timer: null },
  replay: { botA: 'zufall-fix', botB: 'taktik-v2', seed: '42', step: 0, imported: null, notice: '' },
  leaderboard: { baseSeed: '42' },
  league: { baseSeed: '42', notice: '' },
  compare: { versionX: 'taktik-v1', versionY: 'taktik-v2', seeds: '42, 7, 2026' },
  developer: { notice: '', customResult: '' },
};

// Deterministic screenshot poses (?shot=arena|replay|leaderboard|compare).
if (shot === 'replay') { state.screen = 'replay'; state.replay.step = 0; }
if (shot === 'leaderboard') state.screen = 'leaderboard';
if (shot === 'league') state.screen = 'league';
if (shot === 'compare') state.screen = 'compare';
if (shot === 'developer') state.screen = 'developer';

const esc = (value) => String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const flatEntries = (duel) => duel.halves.flatMap((half) => half.entries);
const botOptions = (selected) =>
  BUILTIN_BOTS.map((bot) => `<option value="${bot.id}" ${bot.id === selected ? 'selected' : ''}>${esc(bot.name)}</option>`).join('');

function seedHashHtml(duel) {
  return `<div class="seed-hash"><div class="sh-label">Seed · duel-log hash</div>
    <div class="sh-value"><b>${esc(duel.seed)}</b> · <em>#${esc(duel.hash)}</em></div></div>`;
}

function botCardHtml(entry, seat) {
  const side = entry.seats[seat];
  const bot = findBuiltinBot(side.botId);
  const capacity = entry.capacityAfter[seat];
  const isWinner = entry.winnerSeat === seat;
  const bidHtml = side.passed
    ? '<div class="bid-value pass">PASS</div>'
    : `<div class="bid-value">${side.bid}</div>`;
  const chip = side.valid
    ? '<span class="valid-chip ok">valid bid</span>'
    : `<span class="valid-chip no">${esc(side.reason)}</span>`;
  return `<section class="panel bot-card seat-${seat.toLowerCase()} ${isWinner ? 'is-winner' : ''}">
    <div class="seat-row"><span class="seat-tag">SEAT ${seat}${seat === 'A' ? '' : ''}</span>
      ${seat === 'A' ? '<span class="priority-badge">tie priority: Seat A</span>' : '<span class="muted" style="font-size:11.5px">loses equal bids</span>'}</div>
    <div class="bot-name">${esc(side.botName)}</div>
    <div class="bot-tagline">${esc(bot.tagline)}</div>
    <div class="bid-row"><div><div class="bid-label">Sealed bid</div>${bidHtml}</div>${chip}</div>
    <div class="meter-row"><span>Capacity left</span><b>${capacity} / ${START_CAPACITY} units</b></div>
    <div class="capacity-bar"><div class="capacity-fill" style="width:${(capacity / START_CAPACITY) * 100}%"></div></div>
    <div class="score-row">
      <div class="score-box"><div class="k">Score · half ${entry.half}</div><div class="v">${entry.scoreAfter[seat]}</div></div>
      <div class="score-box"><div class="k">This order</div><div class="v ${isWinner ? 'profit-up' : ''}">${isWinner ? `+${entry.profit}` : '0'}</div></div>
    </div></section>`;
}

function orderCardHtml(entry) {
  const winner = entry.winnerSeat
    ? `<div class="winner-banner ${entry.winnerSeat.toLowerCase()}">${esc(entry.seats[entry.winnerSeat].botName)} wins · +${entry.profit} points</div>`
    : '<div class="winner-banner none">No valid bid — order goes to nobody</div>';
  return `<section class="panel order-card">
    <div class="order-kicker">Half ${entry.half} of 2 · seats ${entry.half === 1 ? 'as chosen' : 'swapped'}</div>
    <div class="order-title">Order ${entry.orderIndex} / 30</div>
    <div class="size-boxes" aria-label="order size ${entry.size}">${'<span>▦</span>'.repeat(entry.size)}</div>
    <div class="order-facts">
      <div><div class="k">Size</div><div class="v">${entry.size}u</div></div>
      <div><div class="k">Ceiling</div><div class="v">${entry.ceiling}</div></div>
      <div><div class="k">Cost 3×${entry.size}</div><div class="v">${entry.cost}</div></div>
    </div>${winner}<p class="why">${esc(entry.why)}</p></section>`;
}

function orderStripHtml(duel, currentStep) {
  const halfStrip = (halfIndex) => duel.halves[halfIndex].entries.map((entry, i) => {
    const step = halfIndex * 30 + i;
    const cls = entry.winnerSeat === 'A' ? 'win-a' : entry.winnerSeat === 'B' ? 'win-b' : 'nobody';
    return `<div class="chip ${cls} ${step > currentStep ? 'future' : ''} ${step === currentStep ? 'current' : ''}" title="Half ${halfIndex + 1} order ${entry.orderIndex}">${entry.orderIndex}</div>`;
  }).join('');
  const [a, b] = duel.bots;
  return `<div class="strip-wrap">
    <div class="strip-head"><span>HALF 1 — Seat A: ${esc(a.name)} · Seat B: ${esc(b.name)}</span><span>chip = order winner</span></div>
    <div class="order-strip">${halfStrip(0)}</div>
    <div class="strip-head" style="margin-top:7px"><span>HALF 2 — seats swapped: Seat A: ${esc(b.name)} · Seat B: ${esc(a.name)} (same 30 orders, capacity reset to 24)</span><span>tie → Seat A</span></div>
    <div class="order-strip">${halfStrip(1)}</div></div>`;
}

function totalsHtml(duel, step) {
  const entries = flatEntries(duel);
  const upto = entries.slice(0, step + 1);
  const running = { [duel.bots[0].id]: 0, [duel.bots[1].id]: 0 };
  for (const entry of upto) if (entry.winnerBotId) running[entry.winnerBotId] += entry.profit;
  const finished = step >= entries.length - 1;
  const verdict = !finished
    ? 'duel in progress…'
    : duel.winnerBotId
      ? `${duel.bots.find((bot) => bot.id === duel.winnerBotId).name} wins the duel`
      : 'draw — equal totals';
  return `<div class="panel totals">
    <div><div class="t-name" style="color:var(--teal)">${esc(duel.bots[0].name)}</div><div class="t-score">${running[duel.bots[0].id]}</div><div class="t-sub">final ${duel.totals[duel.bots[0].id]}</div></div>
    <div style="text-align:center"><div class="muted" style="font-size:11px;letter-spacing:.13em;font-weight:850">TOTAL · BOTH HALVES</div><div style="font-weight:900">${esc(verdict)}</div></div>
    <div style="text-align:right"><div class="t-name" style="color:var(--amber)">${esc(duel.bots[1].name)}</div><div class="t-score">${running[duel.bots[1].id]}</div><div class="t-sub">final ${duel.totals[duel.bots[1].id]}</div></div>
  </div>`;
}

function logRowsHtml(duel, step, count) {
  const entries = flatEntries(duel);
  const start = Math.max(0, Math.min(step - Math.floor(count / 2), entries.length - count));
  const rows = entries.slice(start, start + count).map((entry, i) => {
    const index = start + i;
    const winner = entry.winnerSeat
      ? `<span class="win-${entry.winnerSeat.toLowerCase()}-text">${esc(entry.seats[entry.winnerSeat].botName)} +${entry.profit}</span>`
      : '<span class="muted">nobody</span>';
    const bid = (seat) => (entry.seats[seat].passed ? 'pass' : entry.seats[seat].bid);
    return `<tr class="${index === step ? 'current-row' : ''}"><td>H${entry.half} #${entry.orderIndex}</td><td>${entry.size}u · ceil ${entry.ceiling} · cost ${entry.cost}</td>
      <td>${esc(entry.seats.A.botName)}: ${bid('A')}</td><td>${esc(entry.seats.B.botName)}: ${bid('B')}</td><td>${winner}</td>
      <td>cap ${entry.capacityAfter.A}/${entry.capacityAfter.B}</td><td>${entry.scoreAfter.A}–${entry.scoreAfter.B}</td></tr>`;
  }).join('');
  return `<div class="panel" style="padding-top:8px"><table><thead><tr><th>Order</th><th>Size · ceiling · cost</th><th>Seat A bid</th><th>Seat B bid</th><th>Winner</th><th>Capacity A/B</th><th>Half score</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function transportHtml(kind, step, total, playing) {
  return `<div class="transport">
    <button class="btn" data-action="${kind}-restart" title="Back to order 1">⏮</button>
    <button class="btn" data-action="${kind}-back" ${step <= 0 ? 'disabled' : ''} title="Step back">◀</button>
    <button class="btn primary" data-action="${kind}-play" title="Play or pause">${playing ? '⏸ Pause' : '▶ Play'}</button>
    <button class="btn" data-action="${kind}-forward" ${step >= total - 1 ? 'disabled' : ''} title="Step forward">▶|</button>
    <span class="step-label">step ${step + 1} / ${total}</span></div>`;
}

/* ---------------- Arena ---------------- */
function renderArena() {
  const s = state.arena;
  const duel = playDuel(findBuiltinBot(s.botA), findBuiltinBot(s.botB), s.seed);
  const entries = flatEntries(duel);
  s.step = Math.max(0, Math.min(s.step, entries.length - 1));
  const entry = entries[s.step];
  app.innerHTML = `
    <div class="controls">
      <label>Bot A <select id="arena-bot-a">${botOptions(s.botA)}</select></label>
      <span class="muted" style="font-weight:900">vs</span>
      <label>Bot B <select id="arena-bot-b">${botOptions(s.botB)}</select></label>
      <label>Seed <input class="seed-input" id="arena-seed" type="text" value="${esc(s.seed)}"></label>
      <button class="btn amber" data-action="arena-new">New duel</button>
      ${transportHtml('arena', s.step, entries.length, s.playing)}
      ${seedHashHtml(duel)}
    </div>
    <div class="duel-grid">${botCardHtml(entry, 'A')}${orderCardHtml(entry)}${botCardHtml(entry, 'B')}</div>
    ${orderStripHtml(duel, s.step)}
    <div class="bottom-grid">${totalsHtml(duel, s.step)}${logRowsHtml(duel, s.step, 3)}</div>`;
  document.getElementById('arena-bot-a').onchange = (e) => { s.botA = e.target.value; s.step = 0; render(); };
  document.getElementById('arena-bot-b').onchange = (e) => { s.botB = e.target.value; s.step = 0; render(); };
  document.getElementById('arena-seed').onchange = (e) => { s.seed = e.target.value || '42'; s.step = 0; render(); };
}

/* ---------------- Replay ---------------- */
function renderReplay() {
  const s = state.replay;
  const duel = s.imported ?? playDuel(findBuiltinBot(s.botA), findBuiltinBot(s.botB), s.seed);
  const entries = flatEntries(duel);
  s.step = Math.max(0, Math.min(s.step, entries.length - 1));
  const entry = entries[s.step];
  const winnerName = duel.winnerBotId ? duel.bots.find((bot) => bot.id === duel.winnerBotId).name : null;
  app.innerHTML = `
    <div class="big-seed-hash">
      <div><div class="k">Replay · seed</div><div class="v seed">${esc(duel.seed)}</div></div>
      <div><div class="k">Duel-log hash</div><div class="v hash">#${esc(duel.hash)}</div></div>
      <div class="result-pill">${winnerName ? `${esc(winnerName)} won ${duel.totals[duel.bots[0].id]}–${duel.totals[duel.bots[1].id]}` : `Draw ${duel.totals[duel.bots[0].id]}–${duel.totals[duel.bots[1].id]}`}</div>
    </div>
    <div class="controls">
      <label>Bot A <select id="replay-bot-a">${botOptions(s.botA)}</select></label>
      <label>Bot B <select id="replay-bot-b">${botOptions(s.botB)}</select></label>
      <label>Seed <input class="seed-input" id="replay-seed" type="text" value="${esc(s.seed)}"></label>
      <button class="btn amber" data-action="replay-open">Open replay</button>
      ${transportHtml('replay', s.step, entries.length, false)}
      <input type="range" id="replay-slider" min="0" max="${entries.length - 1}" value="${s.step}" aria-label="Replay step">
      <button class="btn primary" data-action="replay-verify">Verify replay hash</button>
      <button class="btn" data-action="export-log">Export log JSON</button>
      <label class="btn" style="text-transform:none;letter-spacing:0">Import log JSON<input id="replay-import" type="file" accept="application/json" hidden></label>
    </div>
    ${s.notice ? `<div class="notice ${s.notice.startsWith('Imported') || s.notice.startsWith('Verified') ? 'ok' : 'err'}" style="margin-bottom:11px">${esc(s.notice)}</div>` : ''}
    <div class="duel-grid">${botCardHtml(entry, 'A')}${orderCardHtml(entry)}${botCardHtml(entry, 'B')}</div>
    <div style="margin-top:11px">${logRowsHtml(duel, s.step, 5)}</div>
    <p class="muted" style="margin:8px 2px 0;font-size:13px">Same seed + same bots always rebuild this exact log — compare the hash above with the arena's. Step through every order to see why it was won or lost.</p>`;
  document.getElementById('replay-bot-a').onchange = (e) => { s.botA = e.target.value; s.imported = null; s.step = 0; render(); };
  document.getElementById('replay-bot-b').onchange = (e) => { s.botB = e.target.value; s.imported = null; s.step = 0; render(); };
  document.getElementById('replay-seed').onchange = (e) => { s.seed = e.target.value || '42'; s.imported = null; s.step = 0; render(); };
  document.getElementById('replay-slider').oninput = (e) => { s.step = Number(e.target.value); render(); };
  document.getElementById('replay-import').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const { duel: imported, hashMatches } = importDuelLogJson(await file.text());
      s.imported = imported; s.step = 0;
      s.notice = hashMatches ? `Imported duel log seed ${imported.seed}: hash #${imported.hash} verified.` : 'Imported log, but its stored hash does not match the log contents.';
    } catch (error) { s.notice = error.message; }
    render();
  };
}


/* ---------------- League season ---------------- */
function renderLeague() {
  const s = state.league;
  const season = runLeagueSeason(BUILTIN_BOTS, s.baseSeed);
  const formDots = (form) => `<span class="form-dots">${form.map((r) =>
    `<span class="form-dot ${r.toLowerCase()}" title="${r}">${r}</span>`).join('')}</span>`;
  const rows = season.rows.map((row) => `<tr>
    <td class="rank">${row.rank}</td>
    <td style="font-family:inherit;font-weight:850">${esc(row.name)}${row.rank === 1 ? ' 👑' : ''}</td>
    <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
    <td class="pts">${row.leaguePoints}</td>
    <td>${row.elo}</td>
    <td class="${row.scoreDiff >= 0 ? 'pos' : 'neg'}">${row.scoreDiff >= 0 ? '+' : ''}${row.scoreDiff}</td>
    <td>${row.averageScore.toFixed(1)}</td>
    <td>${formDots(row.form)}</td>
    <td>${esc(row.streak)}</td></tr>`).join('');
  const explainRows = EXPLAIN_CATEGORIES.map((cat) => {
    const n = season.explained[cat.id];
    const pct = (100 * n / season.explainedOrders).toFixed(1);
    return `<div class="explain-bar"><span>${esc(cat.label)}</span><b>${n.toLocaleString('en-US')} · ${pct}%</b>
      <div class="explain-track"><div class="explain-fill" style="width:${pct}%"></div></div></div>`;
  }).join('');
  const lastRound = season.fixtures.filter((f) => f.round === season.rounds);
  const resultRows = lastRound.map((f) => {
    const a = findBuiltinBot(f.firstId).name;
    const b = findBuiltinBot(f.secondId).name;
    const winner = f.winnerBotId ? findBuiltinBot(f.winnerBotId).name : 'draw';
    return `<tr><td style="font-family:inherit">${esc(a)} vs ${esc(b)}</td>
      <td>${f.scoreFirst}–${f.scoreSecond}</td>
      <td style="font-family:inherit">${esc(winner)}</td>
      <td class="muted">#${esc(f.duel.hash)}</td></tr>`;
  }).join('');
  const upset = season.biggestUpset;
  app.innerHTML = `
    <div class="controls">
      <div><h2 class="screen-title">League — one season, ${season.duelCount} duels</h2>
      <p class="screen-sub">${season.botCount} bots · ${season.rounds}-round round-robin · 3 pts per win, 1 per draw · Elo from 1500 (K=24) · seat order alternates by round.</p></div>
      <label style="margin-left:auto">Season seed <input class="seed-input" id="league-seed" type="text" value="${esc(s.baseSeed)}"></label>
      <button class="btn amber" data-action="league-rerun">Run season</button>
      <button class="btn primary" data-action="league-verify">Verify season hash</button>
    </div>
    ${s.notice ? `<div class="notice ${s.notice.startsWith('Verified') ? 'ok' : 'err'}" style="margin-bottom:11px">${esc(s.notice)}</div>` : ''}
    <div class="stat-strip">
      <div class="panel stat-card"><div class="k">Duels</div><div class="v">${season.duelCount}</div><div class="sub">28 pairs × ${season.rounds} rounds, every duel replayable from its seed</div></div>
      <div class="panel stat-card"><div class="k">Explained orders</div><div class="v">${season.explainedOrders.toLocaleString('en-US')}</div><div class="sub">${season.ordersPerDuel} sealed-bid orders per duel, each with a plain-language why</div></div>
      <div class="panel stat-card"><div class="k">Season hash</div><div class="v hash">#${esc(season.seasonHash)}</div><div class="sub">one hash chained over all ${season.duelCount} duel-log hashes, in fixture order</div></div>
      <div class="panel stat-card"><div class="k">Champion</div><div class="v" style="color:var(--teal)">${esc(season.champion.name)}</div><div class="sub">${season.champion.leaguePoints} pts · Elo ${season.champion.elo} · ${season.champion.wins}W ${season.champion.draws}D ${season.champion.losses}L</div></div>
    </div>
    <div class="panel champion-banner"><span class="trophy">🏆</span>
      <div><div class="who">${esc(season.champion.name)} wins the season</div>
      <div class="muted">${season.champion.leaguePoints} league points, Elo ${season.champion.elo} (peak ${season.champion.eloPeak}), ${season.champion.ordersWon} orders won — ahead of ${esc(season.runnerUp.name)} on ${season.runnerUp.leaguePoints} pts.
      ${upset ? `Biggest upset: ${esc(findBuiltinBot(upset.winnerBotId).name)} beat a bot rated ${Math.round(upset.eloGap)} Elo higher, ${Math.max(upset.scoreFirst, upset.scoreSecond)}–${Math.min(upset.scoreFirst, upset.scoreSecond)}.` : ''}
      Closest duel finished ${season.closestDuel.scoreFirst}–${season.closestDuel.scoreSecond}; highest-scoring duel combined for ${season.highestScoring.combined} points.</div></div>
    </div>
    <div class="leader-grid">
      <div class="panel"><h3 style="margin:0 0 6px">Standings</h3>
        <table class="leader-table"><thead><tr><th>#</th><th>Bot</th><th>P</th><th>W</th><th>D</th><th>L</th><th>Pts</th><th>Elo</th><th>Diff</th><th>Avg</th><th>Form</th><th>Streak</th></tr></thead><tbody>${rows}</tbody></table>
        <p class="muted" style="font-size:13px;margin:10px 2px 0">Ties break on score difference, then average score. Form reads oldest → newest. Change the season seed and the whole table — and the season hash — replays differently; verify re-runs all ${season.duelCount} duels and compares.</p></div>
      <div style="display:grid;gap:12px">
        <div class="panel"><h3 style="margin:0 0 4px">Why ${season.explainedOrders.toLocaleString('en-US')} orders ended as they did</h3>${explainRows}</div>
        <div class="panel"><h3 style="margin:0 0 6px">Final round results (round ${season.rounds})</h3>
          <table><thead><tr><th>Fixture</th><th>Score</th><th>Winner</th><th>Duel hash</th></tr></thead><tbody>${resultRows}</tbody></table></div>
      </div>
    </div>`;
  document.getElementById('league-seed').onchange = (e) => { s.baseSeed = e.target.value || '42'; s.notice = ''; render(); };
}

/* ---------------- Leaderboard ---------------- */
function renderLeaderboard() {
  const s = state.leaderboard;
  const board = runRoundRobinLeaderboard(BUILTIN_BOTS, s.baseSeed);
  const rows = board.rows.map((row) => `<tr>
    <td class="rank">${row.rank}</td><td style="font-family:inherit;font-weight:850">${esc(row.name)}</td>
    <td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
    <td class="pts">${row.leaguePoints}</td><td>${row.averageScore.toFixed(1)}</td></tr>`).join('');
  app.innerHTML = `
    <div class="controls">
      <div><h2 class="screen-title">Leaderboard — round-robin</h2>
      <p class="screen-sub">Every pair duels in <b>both seat orders</b> (${board.matches.length} duels) · 3 league points per win, 1 per draw · average score per duel.</p></div>
      <label style="margin-left:auto">Base seed <input class="seed-input" id="leader-seed" type="text" value="${esc(s.baseSeed)}"></label>
      <button class="btn amber" data-action="leader-rerun">Re-run round-robin</button>
    </div>
    <div class="leader-grid">
      <div class="panel"><table class="leader-table"><thead><tr><th>#</th><th>Bot</th><th>W</th><th>D</th><th>L</th><th>League pts</th><th>Avg score</th></tr></thead><tbody>${rows}</tbody></table>
      <p class="muted" style="font-size:13px;margin:10px 2px 0">Pair seeds derive from the base seed, so this table replays exactly. Click a bot pair in the Arena with its pair seed to watch any match.</p></div>
      <div class="bot-list">${BUILTIN_BOTS.map((bot) => `<div class="bot-mini"><b>${esc(bot.name)}</b> <span class="muted">— ${esc(bot.tagline)}</span><p>${esc(bot.description)}</p></div>`).join('')}</div>
    </div>`;
  document.getElementById('leader-seed').onchange = (e) => { s.baseSeed = e.target.value || '42'; render(); };
}

/* ---------------- Version comparison ---------------- */
function renderCompare() {
  const s = state.compare;
  const seeds = s.seeds.split(',').map((seed) => seed.trim()).filter(Boolean);
  const opponents = BUILTIN_BOTS.filter((bot) => bot.id !== s.versionX && bot.id !== s.versionY).slice(0, 3);
  const result = compareBotVersions(findBuiltinBot(s.versionX), findBuiltinBot(s.versionY), opponents, seeds);
  const matchupRows = result.matchups.map((row) => `<tr>
    <td style="font-family:inherit;font-weight:800">${esc(row.opponentName)}</td>
    <td>${row.scoreX} <span class="muted">(${row.winsX}W ${row.drawsX}D ${row.lossesX}L)</span></td>
    <td>${row.scoreY} <span class="muted">(${row.winsY}W ${row.drawsY}D ${row.lossesY}L)</span></td>
    <td class="${row.diff >= 0 ? 'pos' : 'neg'}">${row.diff >= 0 ? '+' : ''}${row.diff}</td></tr>`).join('');
  const changed = [...result.changedOrders]
    .sort((a, b) => Math.abs(b.profitY - b.profitX) - Math.abs(a.profitY - a.profitX))
    .slice(0, 4)
    .map((order) => `<tr><td>${esc(order.opponentName)} · seed ${esc(order.seed)}</td><td>H${order.half} #${order.orderIndex} (${order.size}u, ceil ${order.ceiling})</td>
      <td>bid ${order.bidX ?? 'pass'} → ${order.bidY ?? 'pass'}</td>
      <td>profit ${order.profitX} → ${order.profitY}</td>
      <td class="${order.profitY - order.profitX >= 0 ? 'pos' : 'neg'}">${order.profitY - order.profitX >= 0 ? '+' : ''}${order.profitY - order.profitX}${order.winnerChanged ? ' · winner flipped' : ''}</td></tr>`).join('');
  app.innerHTML = `
    <div class="controls">
      <div><h2 class="screen-title">Version comparison</h2>
      <p class="screen-sub">Version X and Y face the <b>same three opponents</b> on the <b>same seeds</b> — only the bot changed.</p></div>
      <label style="margin-left:auto">Version X <select id="compare-x">${botOptions(s.versionX)}</select></label>
      <label>Version Y <select id="compare-y">${botOptions(s.versionY)}</select></label>
      <label>Seeds <input class="seed-input" id="compare-seeds" type="text" style="width:130px" value="${esc(s.seeds)}"></label>
    </div>
    <div class="panel compare-summary">
      <div><div class="muted" style="font-size:11px;letter-spacing:.13em;font-weight:850">TOTAL · ${esc(result.versionX.name)} (X)</div><div style="font-size:34px;font-weight:900;font-family:var(--mono)">${result.totalX}</div></div>
      <div><div class="muted" style="font-size:11px;letter-spacing:.13em;font-weight:850">TOTAL · ${esc(result.versionY.name)} (Y)</div><div style="font-size:34px;font-weight:900;font-family:var(--mono)">${result.totalY}</div></div>
      <div><div class="muted" style="font-size:11px;letter-spacing:.13em;font-weight:850">DIFFERENCE Y − X</div><div class="diff-big">${result.totalDiff >= 0 ? '+' : ''}${result.totalDiff}</div></div>
      <p class="muted" style="max-width:430px;margin:0">${esc(result.versionY.name)} ${result.totalDiff >= 0 ? 'outscores' : 'trails'} ${esc(result.versionX.name)} over ${opponents.length} opponents × ${seeds.length} seeds. ${result.changedOrders.length} orders changed bid, winner or profit.</p>
    </div>
    <div class="leader-grid" style="margin-top:11px">
      <div class="panel"><h3 style="margin:0 0 6px">Same opponents, same seeds</h3>
        <table><thead><tr><th>Opponent</th><th>${esc(result.versionX.name)} score</th><th>${esc(result.versionY.name)} score</th><th>Diff</th></tr></thead><tbody>${matchupRows}</tbody></table></div>
      <div class="panel"><h3 style="margin:0 0 6px">Orders where the result changed (biggest first)</h3>
        <table class="changed-list"><tbody>${changed}</tbody></table></div>
    </div>
    <div class="panel dev-strip">
      <div><h3 style="margin:0 0 6px">Developer interface</h3><pre style="font-size:12px">${esc(BOT_INTERFACE_EXAMPLE.split('\n').slice(0, 5).join('\n'))}</pre></div>
      <div><p class="muted" style="margin:0 0 10px;line-height:1.45">A bot is a JavaScript function: visible state in, whole-number bid or <code>null</code> (pass) out. Full duel logs export and import as JSON.</p>
      <button class="btn" data-action="goto-developer">Open developer page</button>
      <button class="btn" data-action="export-log">Export duel log JSON</button></div>
    </div>`;
  document.getElementById('compare-x').onchange = (e) => { s.versionX = e.target.value; render(); };
  document.getElementById('compare-y').onchange = (e) => { s.versionY = e.target.value; render(); };
  document.getElementById('compare-seeds').onchange = (e) => { s.seeds = e.target.value || '42'; render(); };
}

/* ---------------- Developer ---------------- */
function renderDeveloper() {
  const s = state.developer;
  const duel = playDuel(findBuiltinBot(state.arena.botA), findBuiltinBot(state.arena.botB), state.arena.seed);
  app.innerHTML = `
    <div class="controls"><div><h2 class="screen-title">Developer page</h2>
    <p class="screen-sub">Write a bot as one JavaScript function, test it against Sprint, and export or import a full duel log as JSON.</p></div></div>
    <div class="dev-grid">
      <div class="panel"><h3 style="margin-top:0">Bot interface — <code>game/js/bot-interface.js</code></h3>
        <pre>${esc(BOT_INTERFACE_EXAMPLE)}</pre>
        <table style="margin-top:10px"><thead><tr><th>Visible state field</th><th>Meaning</th></tr></thead><tbody>
          <tr><td>order.size / order.ceiling</td><td style="font-family:inherit">capacity units needed (1–5) and price ceiling (8–28)</td></tr>
          <tr><td>cost</td><td style="font-family:inherit">3 × size; a valid bid is a whole number with cost &lt; bid ≤ ceiling</td></tr>
          <tr><td>capacityLeft / ordersLeft</td><td style="font-family:inherit">your remaining capacity (starts 24 each half) and orders after this one</td></tr>
          <tr><td>seat / half / seed</td><td style="font-family:inherit">Seat A wins equal bids; half 2 swaps seats on the same orders</td></tr>
          <tr><td>return value</td><td style="font-family:inherit">whole-number bid, or <code>null</code> to pass</td></tr>
        </tbody></table>
        <p class="muted" style="line-height:1.5">Add a bot: copy the example into <code>game/js/builtin-bots.js</code>, wrap it with <code>defineBot({ id, name, tagline, description, bid })</code>, and add it to <code>BUILTIN_BOTS</code> — it then appears in the Arena, Replay, Leaderboard and Compare.</p>
      </div>
      <div style="display:grid;gap:12px">
        <div class="panel"><h3 style="margin-top:0">Try your bot vs Sprint (seed 42)</h3>
          <textarea id="custom-bot" spellcheck="false">function myBot(state) {
  if (state.capacityLeft &lt; state.order.size) return null;
  if (state.order.ceiling &lt;= state.cost) return null;
  return Math.min(state.order.ceiling, state.cost + 3);
}</textarea>
          <div style="margin-top:9px;display:flex;gap:8px;align-items:center"><button class="btn primary" data-action="try-custom-bot">Run my bot</button>
          <span class="muted" style="font-size:13px">Runs locally in your browser only.</span></div>
          ${s.customResult ? `<div class="notice ok" style="margin-top:10px">${esc(s.customResult)}</div>` : ''}
        </div>
        <div class="panel"><h3 style="margin-top:0">Duel log JSON — export / import</h3>
          <p class="muted" style="margin-top:0;line-height:1.45">Current arena duel: seed <b>${esc(duel.seed)}</b>, hash <b>#${esc(duel.hash)}</b>. Export downloads the full log; import re-hashes it and opens it in Replay.</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-action="export-log">Export log JSON</button>
          <button class="btn" data-action="copy-log">Copy log JSON</button></div>
          <textarea id="import-log" placeholder="Paste an exported botarena-duel-log/v1 JSON here…" style="margin-top:10px"></textarea>
          <button class="btn amber" data-action="import-log" style="margin-top:9px">Import &amp; open in Replay</button>
          ${s.notice ? `<div class="notice ${s.notice.startsWith('Imported') || s.notice.startsWith('Copied') ? 'ok' : 'err'}" style="margin-top:10px">${esc(s.notice)}</div>` : ''}
        </div>
      </div>
    </div>`;
}

function render() {
  document.querySelectorAll('.tab').forEach((tab) => tab.classList.toggle('is-active', tab.dataset.screen === state.screen));
  ({ arena: renderArena, replay: renderReplay, league: renderLeague, leaderboard: renderLeaderboard, compare: renderCompare, developer: renderDeveloper })[state.screen]();
}

function stopPlaying() {
  if (state.arena.timer) clearInterval(state.arena.timer);
  state.arena.timer = null;
  state.arena.playing = false;
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.onclick = () => { stopPlaying(); state.screen = tab.dataset.screen; render(); };
});

app.addEventListener('click', async (event) => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (!action) return;
  const arena = state.arena;
  const replay = state.replay;
  if (action === 'arena-new') { stopPlaying(); arena.step = 0; }
  if (action === 'arena-restart') { stopPlaying(); arena.step = 0; }
  if (action === 'arena-back') { stopPlaying(); arena.step = Math.max(0, arena.step - 1); }
  if (action === 'arena-forward') { stopPlaying(); arena.step = Math.min(59, arena.step + 1); }
  if (action === 'arena-play') {
    if (arena.playing) stopPlaying();
    else {
      if (arena.step >= 59) arena.step = 0;
      arena.playing = true;
      arena.timer = setInterval(() => {
        arena.step += 1;
        if (arena.step >= 59) stopPlaying();
        render();
      }, 900);
    }
  }
  if (action === 'replay-open') { replay.imported = null; replay.step = 0; replay.notice = ''; }
  if (action === 'replay-restart') replay.step = 0;
  if (action === 'replay-back') replay.step = Math.max(0, replay.step - 1);
  if (action === 'replay-forward') replay.step = Math.min(59, replay.step + 1);
  if (action === 'replay-play') replay.step = replay.step >= 59 ? 0 : Math.min(59, replay.step + 1);
  if (action === 'leader-rerun') { /* deterministic: re-render recomputes the same table */ }
  if (action === 'league-rerun') { state.league.notice = ''; }
  if (action === 'league-verify') {
    const season = runLeagueSeason(BUILTIN_BOTS, state.league.baseSeed);
    const check = verifyLeagueSeason(season, BUILTIN_BOTS);
    state.league.notice = check.ok
      ? `Verified: re-ran ${check.duelsReplayed} duels (${check.explainedOrders.toLocaleString('en-US')} explained orders) from season seed ${state.league.baseSeed} — standings and season hash #${check.seasonHash} reproduce exactly, champion ${check.champion}.`
      : 'Verification failed: the replayed season does not match.';
  }
  if (action === 'replay-verify') {
    const duel = replay.imported ?? playDuel(findBuiltinBot(replay.botA), findBuiltinBot(replay.botB), replay.seed);
    const botA = findBuiltinBot(duel.bots[0].id);
    const botB = findBuiltinBot(duel.bots[1].id);
    const check = verifyDuelReplay(duel, botA, botB);
    replay.notice = check.ok
      ? `Verified: replayed ${check.ordersReplayed} orders from seed ${duel.seed} — canonical log and hash #${check.replayedHash} match exactly.`
      : `Verification failed: replay hash #${check.replayedHash} does not match the log hash #${check.expectedHash} (log ${check.logMatches ? 'matches' : 'differs'}).`;
  }
  if (action === 'goto-developer') state.screen = 'developer';
  if (action === 'export-log') {
    const duel = state.screen === 'replay' && replay.imported
      ? replay.imported
      : playDuel(findBuiltinBot(arena.botA), findBuiltinBot(arena.botB), arena.seed);
    downloadDuelLog(duel);
    return;
  }
  if (action === 'copy-log') {
    const duel = playDuel(findBuiltinBot(arena.botA), findBuiltinBot(arena.botB), arena.seed);
    await navigator.clipboard.writeText(exportDuelLogJson(duel));
    state.developer.notice = `Copied duel log seed ${duel.seed} (#${duel.hash}) to the clipboard.`;
  }
  if (action === 'import-log') {
    try {
      const { duel, hashMatches } = importDuelLogJson(document.getElementById('import-log').value);
      replay.imported = duel; replay.step = 0;
      replay.notice = hashMatches ? `Imported duel log seed ${duel.seed}: hash #${duel.hash} verified.` : 'Imported log, but its stored hash does not match the log contents.';
      state.screen = 'replay';
    } catch (error) { state.developer.notice = error.message; }
  }
  if (action === 'try-custom-bot') {
    try {
      const source = document.getElementById('custom-bot').value;
      const factory = new Function(`${source}; return myBot;`);
      const custom = defineBot({ id: 'my-bot', name: 'My Bot', tagline: 'your function', description: '', bid: factory() });
      const duel = playDuel(custom, findBuiltinBot('sprint'), '42');
      state.developer.customResult = `My Bot ${duel.totals['my-bot']} – ${duel.totals.sprint} Sprint on seed 42 (hash #${duel.hash}). ${duel.winnerBotId === 'my-bot' ? 'Your bot wins!' : duel.winnerBotId ? 'Sprint wins — try bidding for margin once Sprint runs out of capacity.' : 'A draw.'}`;
    } catch (error) {
      state.developer.customResult = `Your bot did not run: ${error.message}`;
    }
  }
  render();
});

render();
