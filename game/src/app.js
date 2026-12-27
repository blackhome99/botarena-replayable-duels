// BotArena UI: Arena (live duel), Replay, Leaderboard, Version compare and
// Developer screens — every screen is driven by the real duel engine.
import { runDuel, runLeaderboard, compareBotVersions, DUEL_RULES } from "./duel-engine.js";
import { REFERENCE_BOTS } from "./reference-bots.js";
import {
  BOT_INTERFACE_EXAMPLE, makeCustomBot, exportDuelLogJson, importDuelLogJson,
} from "./bot-interface.js";

const $ = (id) => document.getElementById(id);
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));

const bots = [...REFERENCE_BOTS];
const botById = (id) => bots.find((bot) => bot.id === id) ?? bots[0];

const arena = { log: null, step: 0, playing: false, timer: null };
const replay = { log: null, step: 0 };

// --- Selects -------------------------------------------------------------------

function fillBotSelect(select, selectedId) {
  select.innerHTML = bots.map((bot) =>
    `<option value="${esc(bot.id)}" ${bot.id === selectedId ? "selected" : ""}>${esc(bot.name)}</option>`).join("");
}

function refreshSelects() {
  fillBotSelect($("arena-bot-a"), $("arena-bot-a").value || "taktik");
  fillBotSelect($("arena-bot-b"), $("arena-bot-b").value || "marge");
  fillBotSelect($("replay-bot-a"), $("replay-bot-a").value || "taktik");
  fillBotSelect($("replay-bot-b"), $("replay-bot-b").value || "marge");
  fillBotSelect($("compare-x"), $("compare-x").value || "taktik");
  fillBotSelect($("compare-y"), $("compare-y").value || "taktik-v2");
}

// --- Duel stage rendering --------------------------------------------------------

function heroHtml(log) {
  const winnerText = log.winner === "draw"
    ? `Draw ${log.totalA} – ${log.totalB}`
    : `${esc(log.winner === "A" ? log.botA.name : log.botB.name)} wins ${Math.max(log.totalA, log.totalB)} – ${Math.min(log.totalA, log.totalB)}`;
  return `
  <div class="duel-hero card">
    <div class="hero-stat"><div class="label">Seed</div><div class="value seed">${esc(log.seed)}</div></div>
    <div class="hero-stat"><div class="label">Duel log hash</div><div class="value hash">${esc(log.hash)}</div></div>
    <div class="hero-versus">
      <div class="matchup">${esc(log.botA.name)} vs ${esc(log.botB.name)}</div>
      <div class="sub">Final: ${winnerText} · Seat 1 wins ties · seats swap for leg 2</div>
    </div>
  </div>`;
}

function botCardHtml(log, event, side) {
  const isA = side === "A";
  const bot = isA ? log.botA : log.botB;
  const bid = isA ? event.bidA : event.bidB;
  const valid = isA ? event.validA : event.validB;
  const note = isA ? event.noteA : event.noteB;
  const capacity = isA ? event.capacityA : event.capacityB;
  const score = isA ? event.scoreA : event.scoreB;
  const seat = (event.seatPriorityBot === side) ? 1 : 2;
  const won = event.winner === side;
  const tagline = botById(bot.id)?.tagline ?? "";
  const bidHtml = bid === null
    ? `<span class="bid-value pass">PASS</span>`
    : `<span class="bid-value">${bid}</span>`;
  const noteHtml = won
    ? `<span class="profit">+${event.profit} profit</span> · bid ${bid} − cost ${event.cost}`
    : valid ? `valid bid, beaten` : esc(note);
  return `
  <div class="bot-card card ${isA ? "side-a" : "side-b"} ${won ? "is-winner" : ""}">
    <span class="seat-tag ${seat === 1 ? "priority" : ""}">Seat ${seat}${seat === 1 ? " · tie priority" : ""}</span>
    <div class="bot-name">${esc(bot.name)}</div>
    <div class="bot-tagline">${esc(tagline)}</div>
    <div class="bid-line"><span class="bid-label">Bid</span>${bidHtml}</div>
    <div class="bid-note">${noteHtml}</div>
    <div class="meter">
      <div class="meter-label"><span>Capacity left</span><span>${capacity} / ${DUEL_RULES.startingCapacity}</span></div>
      <div class="track"><div class="fill" style="width:${(capacity / DUEL_RULES.startingCapacity) * 100}%"></div></div>
    </div>
    <div class="score-line"><span class="label">Score</span><span class="score">${score}</span></div>
  </div>`;
}

function orderCardHtml(event) {
  const units = Array.from({ length: DUEL_RULES.maxOrderSize }, (_, i) =>
    `<span class="unit ${i < event.size ? "full" : ""}"></span>`).join("");
  return `
  <div class="order-card card">
    <div class="order-kicker">Leg ${event.leg} of 2 ${event.leg === 2 ? "· seats swapped" : ""}</div>
    <div class="order-title">Order ${event.orderIndex + 1} of 30</div>
    <div class="order-facts">
      <div class="fact"><div class="fact-value">${event.size}</div><div class="fact-label">Units needed</div></div>
      <div class="fact"><div class="fact-value">${event.ceiling}</div><div class="fact-label">Price ceiling</div></div>
      <div class="fact"><div class="fact-value">${event.cost}</div><div class="fact-label">Cost · 3/unit</div></div>
    </div>
    <div class="units" aria-hidden="true">${units}</div>
    <p class="muted" style="margin:12px 0 0">Lowest valid bid above cost wins.<br>Winner earns bid − cost and spends ${event.size} capacity.</p>
  </div>`;
}

function progressDotsHtml(log, step, mode) {
  const dots = log.events.map((event) => {
    const cls = event.winner === "A" ? "win-a" : event.winner === "B" ? "win-b" : "win-none";
    const current = event.step === step ? "current" : "";
    const legBreak = event.step === 30 ? "leg-break" : "";
    return `<button class="dot ${cls} ${current} ${legBreak}" data-jump="${mode}:${event.step}"
      title="Leg ${event.leg} order ${event.orderIndex + 1}"></button>`;
  }).join("");
  return `<div class="progress-dots">${dots}</div>
  <div class="legend">
    <span><span class="swatch" style="background:var(--cyan)"></span>${esc(log.botA.name)} won</span>
    <span><span class="swatch" style="background:var(--amber)"></span>${esc(log.botB.name)} won</span>
    <span><span class="swatch" style="background:#39406b"></span>nobody</span>
    <span>Leg 1 (orders 1–30) then leg 2, same orders, seats swapped</span>
  </div>`;
}

function eventRowsHtml(log, from, to, currentStep) {
  return log.events.slice(from, to).map((e) => `
    <tr class="${e.step === currentStep ? "current-row" : ""}">
      <td>L${e.leg} · #${e.orderIndex + 1}</td>
      <td>${e.size} units</td><td>ceil ${e.ceiling}</td><td>cost ${e.cost}</td>
      <td>${e.bidA ?? "pass"}</td><td>${e.bidB ?? "pass"}</td>
      <td>${e.winner ? esc(e.winner === "A" ? log.botA.name : log.botB.name) : "—"}</td>
      <td>${e.winner ? `+${e.profit}` : "0"}</td>
      <td>${e.scoreA} – ${e.scoreB}</td>
    </tr>`).join("");
}

function stageHtml(log, step, mode) {
  const event = log.events[step];
  const finished = step === log.events.length - 1;
  const finalNote = finished
    ? (log.winner === "draw"
        ? `Duel over: draw at ${log.totalA} – ${log.totalB}.`
        : `Duel over: ${esc(log.winner === "A" ? log.botA.name : log.botB.name)} wins ${log.totalA} – ${log.totalB}.`)
    : "";
  const tableFrom = mode === "replay"
    ? Math.max(0, Math.min(step - 4, log.events.length - 9))
    : Math.max(0, step - 5);
  const tableTo = mode === "replay" ? tableFrom + 9 : step + 1;
  return `
  ${heroHtml(log)}
  <div class="stage-grid">
    ${botCardHtml(log, event, "A")}
    ${orderCardHtml(event)}
    ${botCardHtml(log, event, "B")}
  </div>
  <div class="reason-banner ${event.winner ? "" : "nobody"}">
    <span class="why">${mode === "replay" ? "Why this order went this way" : "Result"} · leg ${event.leg}, order ${event.orderIndex + 1}</span>
    ${esc(event.reason)}${finalNote ? ` <strong>${finalNote}</strong>` : ""}
  </div>
  <div class="transport">
    <button data-action="${mode}:start" title="Back to first order">⏮</button>
    <button data-action="${mode}:back" title="Step back">◀</button>
    ${mode === "arena" ? `<button data-action="arena:play" class="primary">${arena.playing ? "⏸ Pause" : "▶ Play"}</button>` : ""}
    <button data-action="${mode}:forward" title="Step forward">▶</button>
    <button data-action="${mode}:end" title="Jump to final order">⏭</button>
    <input type="range" min="0" max="59" value="${step}" data-scrub="${mode}" aria-label="Scrub through the duel">
    <span class="step-label">Step ${step + 1} / 60 · score ${event.scoreA} – ${event.scoreB}</span>
  </div>
  ${progressDotsHtml(log, step, mode)}
  <div class="card" style="margin-top:14px">
    <table class="log-table">
      <thead><tr><th>Order</th><th>Size</th><th>Ceiling</th><th>Cost</th>
      <th>${esc(log.botA.name)} bid</th><th>${esc(log.botB.name)} bid</th><th>Winner</th><th>Profit</th><th>Score</th></tr></thead>
      <tbody>${eventRowsHtml(log, tableFrom, tableTo, step)}</tbody>
    </table>
  </div>`;
}

function renderArena() {
  $("arena-stage").innerHTML = stageHtml(arena.log, arena.step, "arena");
  $("footer-hash").textContent = `Current duel seed ${arena.log.seed} · log hash ${arena.log.hash}`;
}
function renderReplay() {
  $("replay-stage").innerHTML = stageHtml(replay.log, replay.step, "replay");
}

function stopPlaying() {
  arena.playing = false;
  if (arena.timer) clearInterval(arena.timer);
  arena.timer = null;
}
function togglePlaying() {
  if (arena.playing) { stopPlaying(); renderArena(); return; }
  if (arena.step >= 59) arena.step = 0;
  arena.playing = true;
  arena.timer = setInterval(() => {
    if (arena.step >= 59) { stopPlaying(); renderArena(); return; }
    arena.step++;
    renderArena();
  }, 900);
  renderArena();
}

function newArenaDuel(step = 0) {
  stopPlaying();
  arena.log = runDuel(botById($("arena-bot-a").value), botById($("arena-bot-b").value),
    $("arena-seed").value.trim() || "20261227");
  arena.step = Math.max(0, Math.min(59, step));
  renderArena();
}
function openReplay(step = 0) {
  replay.log = runDuel(botById($("replay-bot-a").value), botById($("replay-bot-b").value),
    $("replay-seed").value.trim() || "20261227");
  replay.step = Math.max(0, Math.min(59, step));
  renderReplay();
}

// --- Leaderboard -----------------------------------------------------------------

function renderLeaderboard() {
  const seed = $("league-seed").value.trim() || "20261227";
  const league = runLeaderboard(REFERENCE_BOTS, seed);
  const rows = league.rows.map((row, i) => `
    <tr class="${i === 0 ? "champion" : ""}">
      <td><span class="rank-badge">${i + 1}</span><strong>${esc(row.name)}</strong></td>
      <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
      <td class="big-points">${row.points}</td>
      <td>${row.averageScore.toFixed(1)}</td><td>${row.totalScore}</td>
    </tr>`).join("");
  const duels = league.duels.map((d) => `
    <tr><td>${esc(d.botA)} vs ${esc(d.botB)}</td><td>${d.totalA} – ${d.totalB}</td>
    <td>${d.winner === "draw" ? "draw" : esc(d.winner === "A" ? d.botA : d.botB)}</td>
    <td><code>${esc(d.hash)}</code></td></tr>`).join("");
  $("leaderboard-stage").innerHTML = `
  <div class="card">
    <h2 class="section-title">League table · seed ${esc(seed)}</h2>
    <p class="section-sub">Round-robin of all ${REFERENCE_BOTS.length} built-in bots — each pair duels in both seat orders
    (${league.duels.length} duels). Ranked by league points, then average score.</p>
    <table>
      <thead><tr><th>Bot</th><th>Played</th><th>W</th><th>D</th><th>L</th><th>Points</th><th>Avg score</th><th>Total score</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>
  <div class="card dev-strip">
    <div>
      <h2 class="section-title">Developer interface</h2>
      <p class="section-sub" style="margin:0">A bot is one <code>decideBid(state)</code> function returning a bid or <code>null</code>.<br>
      Full duel logs export/import as JSON on the Developer screen.</p>
    </div>
    <pre class="code">${esc(BOT_INTERFACE_EXAMPLE.split("\n").slice(0, 6).join("\n"))}</pre>
  </div>
  <div class="card" style="margin-top:14px">
    <h2 class="section-title">Every duel in the league</h2>
    <p class="section-sub">Open any of these in Replay with its pair seed to audit it order by order.</p>
    <table class="log-table">
      <thead><tr><th>Matchup (Seat 1 first)</th><th>Score</th><th>Winner</th><th>Log hash</th></tr></thead>
      <tbody>${duels}</tbody>
    </table>
  </div>
`;
}

// --- Version comparison ------------------------------------------------------------

function renderCompare() {
  const botX = botById($("compare-x").value);
  const botY = botById($("compare-y").value);
  const seeds = $("compare-seeds").value.split(",").map((s) => s.trim()).filter(Boolean);
  const opponents = REFERENCE_BOTS.filter((b) => b.id !== botX.id && b.id !== botY.id).slice(0, 3);
  const result = compareBotVersions(botX, botY, opponents, seeds.length ? seeds : ["20261227"]);
  const changed = result.changedOrders.filter((c) => c.winnerX !== c.winnerY || c.profitX !== c.profitY);
  const diff = result.totals.diff;
  const runs = result.runs.map((r) => `
    <tr><td>${esc(r.opponent)}</td><td>${esc(r.seed)}</td>
    <td>${r.scoreX} – ${r.opponentScoreX}</td><td>${r.scoreY} – ${r.opponentScoreY}</td>
    <td>${r.scoreY - r.scoreX >= 0 ? "+" : ""}${r.scoreY - r.scoreX}</td></tr>`).join("");
  const changedRows = changed.slice(0, 14).map((c) => `
    <tr><td>${esc(c.opponent)} · seed ${esc(c.seed)}</td><td>L${c.leg} #${c.orderIndex + 1}</td>
    <td>${c.size}u · ceil ${c.ceiling}</td>
    <td>${c.bidX ?? "pass"} → ${c.bidY ?? "pass"}</td><td>${c.opponentBid ?? "pass"}</td>
    <td>${c.profitX} → ${c.profitY}</td></tr>`).join("");
  const verdict = diff > 0
    ? `${esc(result.botY)} out-scores ${esc(result.botX)} by ${diff} on identical tasks — the change pays.`
    : diff < 0
      ? `${esc(result.botY)} scores ${-diff} less than ${esc(result.botX)} overall (${result.totals.winsY} vs ${result.totals.winsX} duel wins) — winning orders cheaper is not the same as scoring more. The changed orders below show exactly where it leaks.`
      : `Dead level on identical tasks — the change is neutral on these seeds.`;
  $("compare-stage").innerHTML = `
  <div class="reason-banner" style="margin:0 0 14px"><span class="why">Verdict</span>${verdict}</div>
  <div class="compare-summary">
    <div class="version-card card x">
      <div class="version-name">X · ${esc(result.botX)}</div>
      <div class="version-score">${result.totals.scoreX}</div>
      <div class="version-meta">total score · ${result.totals.winsX} duel wins, ${result.totals.drawsX} draws</div>
    </div>
    <div class="diff-badge card">
      <div><div class="diff-value" style="color:${diff >= 0 ? "var(--green)" : "var(--red)"}">${diff >= 0 ? "+" : ""}${diff}</div>
      <div class="diff-label">Y minus X<br>same opponents<br>same seeds</div></div>
    </div>
    <div class="version-card card y">
      <div class="version-name">Y · ${esc(result.botY)}</div>
      <div class="version-score">${result.totals.scoreY}</div>
      <div class="version-meta">total score · ${result.totals.winsY} duel wins, ${result.totals.drawsY} draws</div>
    </div>
  </div>
  <div class="card">
    <h2 class="section-title">Head-to-head runs</h2>
    <p class="section-sub">Both versions faced ${result.opponents.map(esc).join(", ")} on seeds ${result.seeds.map(esc).join(", ")} — identical order sequences, so every difference is the bot change.</p>
    <table>
      <thead><tr><th>Opponent</th><th>Seed</th><th>X score</th><th>Y score</th><th>Δ</th></tr></thead>
      <tbody>${runs}</tbody>
    </table>
  </div>
  <div class="card" style="margin-top:14px">
    <h2 class="section-title">Orders where the result changed (${changed.length})</h2>
    <p class="section-sub">Showing the first ${Math.min(14, changed.length)} — bid X → bid Y, opponent bid unchanged in the same seat, profit X → profit Y.</p>
    <table class="log-table">
      <thead><tr><th>Matchup</th><th>Order</th><th>Order facts</th><th>Bid X → Y</th><th>Opponent bid</th><th>Profit X → Y</th></tr></thead>
      <tbody>${changedRows || `<tr><td colspan="6">No order changed — the versions behaved identically on these seeds.</td></tr>`}</tbody>
    </table>
  </div>`;
}

// --- Screen switching + events -------------------------------------------------------

function showScreen(name) {
  document.querySelectorAll(".tab").forEach((tab) =>
    tab.classList.toggle("is-active", tab.dataset.screen === name));
  document.querySelectorAll(".screen").forEach((screen) =>
    screen.classList.toggle("is-active", screen.id === `screen-${name}`));
  if (name !== "arena") stopPlaying();
}

document.querySelectorAll(".tab").forEach((tab) =>
  tab.addEventListener("click", () => showScreen(tab.dataset.screen)));

document.addEventListener("click", (event) => {
  const jump = event.target.closest("[data-jump]");
  if (jump) {
    const [mode, step] = jump.dataset.jump.split(":");
    if (mode === "arena") { stopPlaying(); arena.step = Number(step); renderArena(); }
    else { replay.step = Number(step); renderReplay(); }
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const [mode, action] = button.dataset.action.split(":");
  const state = mode === "arena" ? arena : replay;
  if (action === "play") { togglePlaying(); return; }
  if (mode === "arena") stopPlaying();
  if (action === "start") state.step = 0;
  if (action === "back") state.step = Math.max(0, state.step - 1);
  if (action === "forward") state.step = Math.min(59, state.step + 1);
  if (action === "end") state.step = 59;
  if (mode === "arena") renderArena(); else renderReplay();
});

document.addEventListener("input", (event) => {
  const scrub = event.target.closest("[data-scrub]");
  if (!scrub) return;
  if (scrub.dataset.scrub === "arena") { stopPlaying(); arena.step = Number(scrub.value); renderArena(); }
  else { replay.step = Number(scrub.value); renderReplay(); }
});

$("arena-new").addEventListener("click", () => newArenaDuel(0));
$("replay-open").addEventListener("click", () => openReplay(0));
$("league-run").addEventListener("click", renderLeaderboard);
$("compare-run").addEventListener("click", renderCompare);

$("custom-add").addEventListener("click", () => {
  const bot = makeCustomBot({
    name: $("custom-name").value,
    margin: Number($("custom-margin").value) || 5,
    lateMargin: Number($("custom-late").value) || 2,
    minHeadroom: Number($("custom-headroom").value) || 4,
  });
  const existing = bots.findIndex((b) => b.id === bot.id);
  if (existing >= 0) bots[existing] = bot; else bots.push(bot);
  refreshSelects();
  $("arena-bot-a").value = bot.id;
  $("arena-bot-b").value = "taktik";
  $("custom-note").textContent = `${bot.name} added — now duelling Taktik in the Arena. It is also selectable on every other screen.`;
  newArenaDuel(0);
  showScreen("arena");
});

$("log-export").addEventListener("click", () => {
  $("log-json").value = exportDuelLogJson(arena.log);
  $("log-note").textContent = `Exported ${arena.log.botA.name} vs ${arena.log.botB.name}, seed ${arena.log.seed}, hash ${arena.log.hash}.`;
});
$("log-download").addEventListener("click", () => {
  const blob = new Blob([exportDuelLogJson(arena.log)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `botarena-duel-${arena.log.seed}-${arena.log.hash}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
});
$("log-import").addEventListener("click", () => {
  try {
    replay.log = importDuelLogJson($("log-json").value);
    replay.step = 0;
    renderReplay();
    $("log-note").textContent = `Imported and hash-verified: ${replay.log.botA.name} vs ${replay.log.botB.name}, seed ${replay.log.seed}. Opening Replay…`;
    showScreen("replay");
  } catch (error) {
    $("log-note").textContent = `Import refused: ${error.message}`;
  }
});

// --- Boot (screenshot deep-links: ?shot=arena|replay|leaderboard|compare&seed=&a=&b=&step=) ---

$("dev-example").textContent = BOT_INTERFACE_EXAMPLE;
refreshSelects();

const params = new URLSearchParams(location.search);
const shot = params.get("shot");
if (params.get("seed")) {
  $("arena-seed").value = params.get("seed");
  $("replay-seed").value = params.get("seed");
  $("league-seed").value = params.get("seed");
}
if (params.get("a")) { $("arena-bot-a").value = params.get("a"); $("replay-bot-a").value = params.get("a"); }
if (params.get("b")) { $("arena-bot-b").value = params.get("b"); $("replay-bot-b").value = params.get("b"); }
const startStep = Number(params.get("step") ?? 11);

newArenaDuel(shot === "arena" ? startStep : 11);
openReplay(shot === "replay" ? startStep : 1);
renderLeaderboard();
renderCompare();
if (shot && ["arena", "replay", "leaderboard", "compare", "developer"].includes(shot)) {
  showScreen(shot);
}
