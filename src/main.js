import { Stage } from './render/stage.js';
import { ELEMENT, gemIcon } from './render/gems.js';
import { Audio } from './audio.js';
import { Hud, $, esc, num, clock, ICON, SPELL_INFO, goalIcon, goalText } from './hud.js';
import { Session } from './session.js';
import { Net } from './net.js';
import { save } from './save.js';
import { LEVELS, REALMS } from './core/levels.js';

const ui = $('#ui'), sheet = $('#sheet'), body = document.body;
const stage = new Stage($('#gl')), audio = new Audio(), hud = new Hud(ui, $('#fly'), stage), net = new Net();
let session = null, screen = 'boot', mapRealm = 0;
const say = (t) => { $('#say').textContent = t; };
const buzz = (ms) => { if (save.get().settings.vibrate) navigator.vibrate?.(ms); };

const RIVALS = [
  { skill: 1, name: 'Ashka', note: 'Slow and careless' },
  { skill: 2, name: 'Meridian', note: 'Patient' },
  { skill: 3, name: 'Thistle', note: 'Sharp' },
  { skill: 4, name: 'Volt Regent', note: 'Fast' },
  { skill: 5, name: 'Nyx Umbra', note: 'Never misses' },
];
const MODES = {
  'timed-score': { name: 'High score', duel: 'Highest score when time runs out', solo: 'Score all you can before time runs out' },
  'score-race': { name: 'Score race', duel: 'First to reach the target score', solo: 'Reach the target score as fast as you can' },
  'timed-cargo': { name: 'Cargo run', duel: 'First to deliver the cargo', solo: 'Deliver the cargo as fast as you can' },
};
const pick = { objective: 'timed-score', durationSec: 90, targetScore: 5000, targetCargo: 5, rival: 2 };
const objective = () => ({ type: pick.objective, durationSec: pick.durationSec, targetScore: pick.targetScore, targetCargo: pick.targetCargo });

// ---------- screens ----------
function setRealm(i) { if (stage.realm !== i) stage.setRealm(i); audio.setRealm(i); body.style.setProperty('--acc', REALMS[i].accent); }

function go(name, html) {
  if (session) { session.destroy(); session = null; stage.clear(); stage.waits = []; }
  closeSheet(); $('#fly').replaceChildren();
  screen = name; body.dataset.screen = name; body.classList.remove('aiming');
  stage.scale = 1; audio.heat = 0;
  stage.board.visible = false; stage.hero.visible = name === 'title';
  if (html != null) ui.innerHTML = html;
  layout();
}
const back = (to = 'title') => `<button class="tool back" data-go="${to}" aria-label="Back">${ICON.left}</button>`;

function title() {
  if (!net.room) net.leave(true); // backing out while still connecting
  const n = save.unlocked(), d = save.get();
  go('title', `<section class="title">
    <div class="lead">
      <h1><span>Color</span> <span>Swap</span> <span>Duel</span></h1>
      <nav>
        <button class="btn main" data-stage="${n}">${d.stars[1] ? `Continue <small>Stage ${n}</small>` : 'Play'}</button>
        <button class="btn" data-go="map">Realms <small>${save.total()} of 90 stars</small></button>
        <button class="btn" data-go="duel">Duel a rival</button>
        <button class="btn" data-go="online">Play a friend</button>
        <button class="btn" data-go="solo">Solo run</button>
      </nav>
      <p class="sig">Dom. Wuz. Here.</p>
    </div>
    <div id="hero" aria-hidden="true"></div>
    <div class="tools"><button class="tool" data-do="help" aria-label="How to play">?</button><button class="tool" data-do="settings" aria-label="Settings">${ICON.gear}</button></div>
  </section>`);
  setRealm(LEVELS[n - 1].realm);
}

function map(realm = mapRealm) {
  mapRealm = realm;
  const R = REALMS[realm], open = save.unlocked(), st = save.get().stars;
  const xs = [10, 27, 43, 58, 74, 90], ys = [66, 34, 62, 30, 60, 32];
  const line = xs.map((x, i) => `${i ? 'L' : 'M'}${x} ${ys[i]}`).join('');
  const lv = LEVELS.filter((l) => l.realm === realm);
  go('map', `<section class="map">${back()}
    <header><p>${realm + 1} of 5</p><h2>${R.name}</h2></header>
    <button class="tool prev" data-realm="${realm - 1}" ${realm ? '' : 'disabled'} aria-label="Previous realm">${ICON.left}</button>
    <button class="tool next" data-realm="${realm + 1}" ${realm < 4 ? '' : 'disabled'} aria-label="Next realm">${ICON.right}</button>
    <div class="trail"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d="${line}" vector-effect="non-scaling-stroke"/></svg>
      ${lv.map((l, i) => {
        const lock = l.n > open, s = st[l.n] || 0;
        return `<button class="node ${l.duel ? 'boss' : ''} ${l.n === open ? 'now' : ''}" style="left:${xs[i]}%;top:${ys[i]}%" data-stage="${l.n}" ${lock ? 'disabled' : ''} aria-label="Stage ${l.n}${l.duel ? `, duel with ${R.rival}` : ''}${lock ? ', locked' : `, ${s} stars`}">
          <b>${lock ? ICON.lock : l.duel ? ICON.swords : l.n}</b><span class="stars">${[1, 2, 3].map((k) => `<i class="${k <= s ? 'on' : ''}">${ICON.star}</i>`).join('')}</span></button>`;
      }).join('')}
    </div>
    <p class="foot">${ICON.star}<b>${save.total()}</b> of 90</p>
  </section>`);
  setRealm(realm);
}

const seg = (name, opts, cur) => `<div class="seg" role="radiogroup" aria-label="${name}">${opts.map(([v, t]) => `<button role="radio" aria-checked="${String(v) === String(cur)}" data-set="${name}" data-v="${v}">${t}</button>`).join('')}</div>`;
function rules(kind) {
  const m = MODES[pick.objective];
  const extra = pick.objective === 'timed-score' ? ['durationSec', 'Round length', [[60, '1:00'], [90, '1:30'], [120, '2:00'], [180, '3:00']]]
    : pick.objective === 'score-race' ? ['targetScore', 'Target score', [[3000, '3,000'], [5000, '5,000'], [10000, '10,000'], [20000, '20,000']]]
    : ['targetCargo', 'Cargo to deliver', [[3, '3'], [5, '5'], [8, '8'], [12, '12']]];
  return `<h3>How to win</h3>${seg('objective', Object.entries(MODES).map(([k, v]) => [k, v.name]), pick.objective)}<p class="hintline">${m[kind]}</p>
    <h3>${extra[1]}</h3>${seg(extra[0], extra[2], pick[extra[0]])}`;
}
function duel() {
  go('setup', `<section class="setup">${back()}<h2>Duel a rival</h2>
    <h3>Rival</h3><div class="rivals" role="radiogroup" aria-label="Rival">${RIVALS.map((r, i) => `<button role="radio" aria-checked="${i === pick.rival}" data-set="rival" data-v="${i}" style="--acc:${REALMS[i].accent}">${gemIcon([5, 1, 2, 3, 0][i])}<b>${r.name}</b><small>${r.note}</small></button>`).join('')}</div>
    ${rules('duel')}
    <button class="btn main" data-do="startDuel">Start duel</button></section>`);
  setRealm(pick.rival);
}
function solo() {
  const b = save.get().best[`${pick.objective}:${pick.objective === 'timed-score' ? pick.durationSec : pick.objective === 'score-race' ? pick.targetScore : pick.targetCargo}`];
  go('setup', `<section class="setup">${back()}<h2>Solo run</h2>${rules('solo')}
    <p class="hintline">${b == null ? 'No best yet for this run.' : `Your best: <b>${pick.objective === 'timed-score' ? num(b) : clock(b)}</b>`}</p>
    <button class="btn main" data-do="startSolo">Start run</button></section>`);
}
function online(err = '') {
  net.wake();
  go('setup', `<section class="setup">${back()}<h2>Play a friend</h2>
    <p class="err" role="alert">${esc(err)}</p><p class="hintline" id="wait" role="status"></p>
    <label>Your name<input id="name" maxlength="16" autocomplete="nickname" value="${esc(save.name)}" placeholder="Player"></label>
    <div class="two"><form id="joinform"><h3>Have a code?</h3><div class="join"><input id="code" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="K7P3Q9" aria-label="Room code"><button class="btn" type="submit">Join room</button></div></form>
    <div>${rules('duel')}<button class="btn main" data-do="create">Create room</button></div></div></section>`);
}
function lobby() {
  const r = net.room, me = net.me, ri = net.rival, o = r.objective;
  if (screen !== 'lobby') go('lobby', '');
  const goal = o.type === 'timed-score' ? clock(o.durationSec) : o.type === 'score-race' ? num(o.targetScore) : `${o.targetCargo} cargo`;
  const seat = (p, you) => `<li class="${p?.ready ? 'ready' : ''}">${gemIcon(you ? 1 : 5)}<b>${p ? esc(p.name) : 'Waiting for a friend'}</b><small>${p ? (!p.online ? 'Reconnecting' : p.ready ? 'Ready' : 'Not ready') : 'Send them the code'}</small>${p?.wins ? `<em>${p.wins} won</em>` : ''}</li>`;
  ui.innerHTML = `<section class="setup lobby"><h2>Room</h2>
    <button class="code" data-do="copy" aria-label="Copy room code ${r.code}">${r.code}<small id="copied">Tap to copy</small></button>
    <p class="hintline">${MODES[o.type].name} · ${goal}</p><ul class="seats">${seat(me, true)}${seat(ri)}</ul>
    <div class="rowb"><button class="btn main" data-do="ready">${me?.ready ? 'Not ready' : 'Ready'}</button><button class="btn" data-do="leave">Leave room</button></div></section>`;
}

// ---------- sheets ----------
let sheetBack = null;
function openSheet(html, { dismiss = null, cls = '' } = {}) {
  if (sheet.hidden) sheetBack = document.activeElement;
  sheet.innerHTML = `<div class="card ${cls}" role="dialog" aria-modal="true">${html}</div>`;
  sheet.hidden = false; sheet.dismiss = dismiss;
  ($('.main', sheet) || $('button', sheet))?.focus({ preventScroll: true });
}
function closeSheet() { if (sheet.hidden) return; sheet.hidden = true; sheet.replaceChildren(); if (sheetBack?.isConnected) sheetBack.focus({ preventScroll: true }); }

function stageIntro(n) {
  const l = LEVELS[n - 1], R = REALMS[l.realm];
  setRealm(l.realm); mapRealm = l.realm;
  if (l.duel) {
    openSheet(`<p class="eyebrow">Stage ${n}</p><h2>${R.rival}</h2><p class="lede">${R.rivalTitle}. Score more than ${R.rival} before time runs out.</p>
      <ul class="brief"><li>${ICON.swords}<span>${clock(l.time)} on the clock</span></li><li>${ICON.frost}<span>Cast Frost to freeze your rival’s gems</span></li></ul>
      <button class="btn main" data-begin="${n}">Start duel</button>`, { dismiss: closeSheet });
  } else {
    openSheet(`<p class="eyebrow">Stage ${n}</p><h2>${R.name}</h2><ul class="brief">${Object.keys(l.goals).length ? new Session({ kind: 'stage', level: l, objective: {} }, {}).goals.map((g) => `<li>${goalIcon(g)}<span>${goalText(g)}</span></li>`).join('') : ''}</ul>
      <p class="lede">${l.moves} moves${l.tip ? `<br>${l.tip}` : ''}</p><button class="btn main" data-begin="${n}">Start</button>`, { dismiss: closeSheet });
  }
}
function settings() {
  const s = save.get().settings;
  const row = (id, t, c) => `<div class="set"><label for="${id}">${t}</label>${c}</div>`;
  openSheet(`<h2>Settings</h2>
    ${row('music', 'Music', `<input id="music" type="range" min="0" max="1" step="0.05" value="${s.music}">`)}
    ${row('sfx', 'Sound effects', `<input id="sfx" type="range" min="0" max="1" step="0.05" value="${s.sfx}">`)}
    ${row('quality', 'Graphics', `<select id="quality">${['auto', 'high', 'medium', 'low'].map((q) => `<option ${q === s.quality ? 'selected' : ''} value="${q}">${q[0].toUpperCase() + q.slice(1)}</option>`).join('')}</select>`)}
    ${row('motion', 'Screen shake and motion', `<input id="motion" type="checkbox" ${s.motion ? 'checked' : ''}>`)}
    ${navigator.vibrate ? row('vibrate', 'Vibration', `<input id="vibrate" type="checkbox" ${s.vibrate ? 'checked' : ''}>`) : ''}
    <button class="btn main" data-do="close">Done</button>`, { dismiss: () => (session ? pause() : closeSheet()) });
}
function help() {
  const p = (icon, t, d) => `<li>${icon}<span><b>${t}</b>${d}</span></li>`;
  openSheet(`<h2>How to play</h2><div class="scroll"><p class="lede">Drag a gem onto its neighbour, or tap one and then the other. Three in a row break. Every chain reaction multiplies your points.</p>
    <h3>Power gems</h3><ul class="guide">
      ${p(gemIcon(1), 'Beam', 'Line up four. Clears a row or a column.')}${p(gemIcon(5), 'Nova', 'Make an L or a T. Blasts the gems around it.')}${p('<img src="assets/sprites/specials/color_bomb.png" alt="">', 'Prism', 'Line up five. Swap it with any gem to clear that element.')}${p(ICON.star, 'Fusion', 'Swap two power gems into each other.')}</ul>
    <h3>Spells</h3><p class="lede">Breaking gems fills the charge bar.</p><ul class="guide">${Object.entries(SPELL_INFO).map(([k, v]) => p(ICON[k], v.name, `${v.does}.${k === 'frost' ? ' Duels only.' : ''}`)).join('')}</ul>
    <h3>Obstacles</h3><ul class="guide">${p(ICON.ice, 'Ice', 'Frozen gems can’t move. Match them, or blast them, to break the ice.')}${p('<img src="assets/sprites/cargo/cargo.png" alt="">', 'Cargo', 'Can’t be swapped. Clear what’s underneath to drop it off the board.')}</ul>
    <h3>Keyboard</h3><p class="lede">Arrow keys move, Enter picks up a gem, then an arrow swaps it. 1 to 4 cast spells, H shows a move, Escape pauses, M mutes.</p></div>
    <button class="btn main" data-do="close">Done</button>`, { dismiss: () => (session ? pause() : closeSheet()), cls: 'wide' });
}
function pause() {
  if (!session || session.over) return;
  const on = session.cfg.kind === 'online';
  if (!on) { session.paused = true; stage.scale = 0; }
  openSheet(`<h2>${on ? 'Menu' : 'Paused'}</h2>${on ? '<p class="lede">The round is still running.</p>' : ''}<div class="stack"><button class="btn main" data-do="resume">Resume</button>${on ? '' : '<button class="btn" data-do="restart">Restart</button>'}<button class="btn" data-do="settings">Settings</button><button class="btn" data-do="help">How to play</button><button class="btn" data-do="quit">${on ? 'Leave room' : 'Quit'}</button></div>`, { dismiss: resume });
}
function resume() { closeSheet(); if (session) { session.paused = false; stage.scale = 1; } }

// ---------- play ----------
function play(cfg, startAt) {
  go('play', null);
  stage.waits = [];
  stage.board.visible = true;
  setRealm(cfg.realm);
  session = new Session(cfg, { stage, audio, hud, net });
  const s = session;
  s.onEnd = (r) => { if (session === s) result(r); };
  s.begin(startAt);
  layout();
}
const begin = (n) => {
  const l = LEVELS[n - 1], R = REALMS[l.realm];
  if (l.duel) play({ kind: 'duel', stageN: n, realm: l.realm, objective: { type: 'timed-score', durationSec: l.time }, rival: { name: R.rival, skill: l.duel } });
  else play({ kind: 'stage', stageN: n, level: l, realm: l.realm, title: `Stage ${n}` });
};

function result(r) {
  const c = session.cfg, n = c.stageN;
  let stars = r.stars ?? 0, best = '';
  if (n && c.kind === 'duel' && r.win) stars = r.score >= r.rivalScore * 1.6 ? 3 : r.score >= r.rivalScore * 1.25 ? 2 : 1;
  if (n && r.win) save.put((d) => { d.stars[n] = Math.max(d.stars[n] || 0, stars); });
  if (c.kind === 'solo') {
    const o = c.objective, k = `${o.type}:${o.type === 'timed-score' ? o.durationSec : o.type === 'score-race' ? o.targetScore : o.targetCargo}`;
    const v = o.type === 'timed-score' ? r.score : Math.round(r.elapsed), old = save.get().best[k];
    if (old == null || (o.type === 'timed-score' ? v > old : v < old)) { save.put((d) => { d.best[k] = v; }); best = old == null ? 'First time on the board' : 'New best'; }
    else best = `Your best: ${o.type === 'timed-score' ? num(old) : clock(old)}`;
  }
  const headline = c.kind === 'stage' ? (r.win ? `Stage ${n} clear` : r.why) : c.kind === 'solo' ? (r.why === 'Time' ? 'Time’s up' : 'Run complete') : r.tie ? 'Dead heat' : r.win ? 'You win' : `${c.rival.name} wins`;
  const cargo = r.cargo != null;
  openSheet(`<h2 class="${r.win ? 'won' : ''}">${esc(headline)}</h2>
    ${n && r.win ? `<div class="bigstars">${[1, 2, 3].map((k) => `<i class="${k <= stars ? 'on' : ''}" style="--d:${0.25 + k * 0.28}s">${ICON.star}</i>`).join('')}</div>` : ''}
    ${session.vs ? `<dl class="versus"><div class="${r.win ? 'up' : ''}"><dt>You</dt><dd>${cargo ? r.cargo : num(r.score)}</dd></div><div class="${!r.win && !r.tie ? 'up' : ''}"><dt>${esc(c.rival.name)}</dt><dd>${cargo ? r.rivalCargo ?? 0 : num(r.rivalScore ?? 0)}</dd></div></dl>`
      : `<p class="total" id="total">${num(r.score)}</p>`}
    <p class="lede">${[r.best > 1 ? `Longest chain ×${r.best}` : '', c.kind === 'solo' && c.objective.type !== 'timed-score' ? `Finished in ${clock(r.elapsed)}` : '', best, r.note || (c.kind === 'stage' && !r.win ? missing() : '')].filter(Boolean).map(esc).join('<br>')}</p>
    <div class="stack">${c.kind === 'online' ? `<button class="btn main" data-do="rematch">Play again</button><button class="btn" data-do="leave">Leave room</button>`
      : n && r.win ? `${n < 30 ? `<button class="btn main" data-stage="${n + 1}">Next stage</button>` : '<button class="btn main" data-go="title">Finish</button>'}<button class="btn" data-do="restart">Play again</button><button class="btn" data-go="map">Realms</button>`
      : `<button class="btn main" data-do="restart">Try again</button><button class="btn" data-go="${n ? 'map' : c.kind === 'duel' ? 'duel' : 'solo'}">${n ? 'Realms' : 'Change setup'}</button>`}</div>`, { cls: r.win ? 'win' : '' });
  audio.play(r.win ? 'win' : 'lose');
  if (n && r.win) for (let k = 0; k < stars; k++) setTimeout(() => audio.play('star', { i: k }), 530 + k * 280);
  if (r.win) { buzz([20, 40, 60]); for (let i = 0; i < 5; i++) stage.after(i * 0.2, () => stage.fx.gold((Math.random() - 0.5) * 8, -4, true)); }
  const t = $('#total');
  if (t) { const t0 = performance.now(); (function up() { if (!t.isConnected) return; const k = Math.min(1, (performance.now() - t0) / 900); t.textContent = num(r.score * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(up); })(); }
}
const missing = () => session.goals.filter((g) => g.get(session.board) < g.need).map((g) => (g.kind === 'gem' ? `${g.need - g.get(session.board)} ${ELEMENT[g.color].name} to go` : g.kind === 'score' ? `${num(g.need - g.get(session.board))} points to go` : g.kind === 'ice' ? `${g.need - g.get(session.board)} ice to go` : `${g.need - g.get(session.board)} cargo to go`)).join(', ');

// ---------- wiring ----------
stage.on('step', (s) => {
  if (!session) return;
  session.sync(s);
  if (s.t === 'clear') {
    hud.points(s); hud.cheer(s);
    if (s.combo > 2) buzz(12);
    if (s.fx.some((f) => f.type === 'cataclysm')) buzz([40, 30, 90]);
  }
  if (s.t === 'cargo') { hud.points(s); hud.banner('Cargo delivered', 'gold'); audio.play('cargo'); buzz(30); }
  if (s.t === 'shuffle') hud.banner('No moves left. Shuffling');
});
stage.on('charge', (c) => session?.sync({ charge: c }));
stage.on('pop', (p, i, s) => audio.play('pop', { c: p.c, i, combo: s.combo }));
stage.on('boom', (f) => audio.play({ row: 'beam', col: 'beam', nova: 'nova', bignova: 'nova', prism: 'prism', bolt: 'bolt', cataclysm: 'cataclysm' }[f.type], { c: f.c }));
stage.on('forge', (m) => audio.play('forge', m));
stage.on('morph', (i) => audio.play('morph', { i }));
stage.on('ice', (p) => audio.play('ice', p));
stage.on('land', (g) => audio.play('land', { c: g.c }));
stage.on('reject', () => { audio.play('reject'); buzz(15); });
hud.onTick = (goNow) => audio.play('tick', { go: goNow });
hud.onReady = () => audio.play('ready');

net.on('room', (room, type) => {
  const rd = room.round;
  if (rd.state === 'running') {
    if (session?.cfg.kind === 'online' && session.cfg.round === rd.index) { if (type === 'joined') session.report(); return; }
    const o = room.objective;
    play({ kind: 'online', realm: rd.index % 5, objective: o, seed: rd.seed, round: rd.index, endAt: rd.endAt, rival: { name: net.rival?.name || 'Your rival' } }, rd.startAt);
    return;
  }
  const s = session;
  if (rd.state === 'finished' && s?.cfg.kind === 'online' && s.cfg.round === rd.index) {
    if (s.over) return;
    s.over = true; s.live = false; s.setAim(null);
    const me = net.me, ri = net.rival, cargo = room.objective.type === 'timed-cargo';
    const r = { win: rd.winner === net.id, tie: rd.winner == null, score: me.score, rivalScore: ri?.score ?? hud.rs, cargo: cargo ? me.cargo : null, rivalCargo: cargo ? ri?.cargo ?? hud.rc : null, best: s.board.stats.bestCombo, note: rd.reason === 'left' ? `${s.cfg.rival.name} left the room` : '' };
    stage.wait(0.6).then(() => { if (session === s) result(r); });
    return;
  }
  if (!s) lobby();
});
net.on('rival', (m) => hud.rival(m.score, m.cargo, m.board));
net.on('attack', (m) => session?.frosted(m.n));
net.on('drop', () => { if (screen === 'play') hud.banner('Reconnecting'); else if (screen === 'lobby') { const h = $('.hintline', ui); if (h) h.textContent = 'Connection lost. Reconnecting…'; } });
net.on('waking', () => { const w = $('#wait', ui); if (w) w.textContent = 'Waking the game server. This can take up to a minute.'; });
net.on('error', (msg, fatal) => { if (fatal) online(msg); else say(msg); });

const ACT = {
  settings, help, pause, resume, close: () => sheet.dismiss?.(),
  hint: () => session?.hint(),
  restart: () => { const c = session.cfg; c.stageN ? begin(c.stageN) : play({ ...c, seed: undefined }); },
  quit: () => { const c = session.cfg; if (c.kind === 'online') { net.leave(); title(); } else if (c.stageN) map(c.realm); else title(); },
  startDuel: () => play({ kind: 'duel', realm: pick.rival, objective: objective(), rival: RIVALS[pick.rival] }),
  startSolo: () => play({ kind: 'solo', realm: Math.floor(Math.random() * 5), objective: objective(), title: MODES[pick.objective].name }),
  create: () => { keepName(); net.create(save.name || 'Player', objective()); },
  ready: () => net.send({ type: 'ready', ready: !net.me?.ready }),
  leave: () => { net.leave(); title(); },
  rematch: () => { net.send({ type: 'ready', ready: true }); go('lobby', ''); lobby(); },
  copy: async () => { try { await navigator.clipboard.writeText(net.room.code); $('#copied').textContent = 'Copied'; } catch { $('#copied').textContent = 'Select and copy it by hand'; } },
};
const keepName = () => { const i = $('#name'); if (i) save.name = i.value.trim().slice(0, 16); };
const SCREENS = { title, map: () => map(), duel, solo, online: () => online() };

document.addEventListener('click', (e) => {
  audio.unlock();
  if (e.target === sheet) { sheet.dismiss?.(); return; }
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const d = b.dataset;
  if (!d.spell) audio.play('ui');
  if (d.go) SCREENS[d.go]();
  else if (d.stage) { if (session) { go('map', null); map(LEVELS[d.stage - 1].realm); } stageIntro(+d.stage); }
  else if (d.begin) begin(+d.begin);
  else if (d.realm) map(+d.realm);
  else if (d.spell) session?.spell(d.spell);
  else if (d.set) { keepName(); pick[d.set] = d.set === 'objective' ? d.v : +d.v; const h = $('h2', ui).textContent; (h === 'Duel a rival' ? duel : h === 'Solo run' ? solo : online)(); $(`[data-set="${d.set}"][data-v="${d.v}"]`)?.focus(); }
  else if (d.do) ACT[d.do]?.();
});
document.addEventListener('submit', (e) => {
  e.preventDefault(); keepName();
  const code = $('#code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) { $('.err').textContent = 'Type the six-letter code your friend sent you.'; return; }
  net.join(save.name || 'Player', code);
});
sheet.addEventListener('input', (e) => {
  const { id, type, value, checked } = e.target;
  save.put((d) => { d.settings[id] = type === 'checkbox' ? checked : type === 'range' ? +value : value; });
  apply();
});
function apply() {
  const s = save.get().settings;
  audio.setVolume({ music: s.music, sfx: s.sfx });
  stage.motion = s.motion ? 1 : 0.15; body.classList.toggle('calm', !s.motion);
  stage.fixedQuality = s.quality !== 'auto';
  stage.setQuality(s.quality === 'auto' ? stage.autoQ || 'high' : s.quality);
  layout();
}
stage.on('slowFrames', () => { const next = { high: 'medium', medium: 'low' }[stage.quality]; if (next) { stage.autoQ = next; stage.setQuality(next); layout(); } });

// ---------- pointer ----------
const drag = { on: false };
$('#gl').addEventListener('pointerdown', down);
ui.addEventListener('pointerdown', (e) => { if (!e.target.closest('button,input,select')) down(e); });
function down(e) {
  audio.unlock();
  if (!session || !session.live || session.paused || !sheet.hidden) return;
  const p = stage.pick(e.clientX, e.clientY);
  if (!p.in) { stage.select(null); if (session.aim) session.setAim(null); return; }
  e.preventDefault();
  if (session.aim) { session.castAt({ r: p.r, c: p.c }); return; }
  const sel = stage.sel;
  if (sel && Math.abs(sel.r - p.r) + Math.abs(sel.c - p.c) === 1) { stage.select(null); session.swap({ r: sel.r, c: sel.c }, { r: p.r, c: p.c }); return; }
  Object.assign(drag, { on: true, id: e.pointerId, x: p.x, y: p.y, a: { r: p.r, c: p.c }, again: sel && sel.r === p.r && sel.c === p.c });
  stage.select(p); audio.play('pick'); session.quiet();
}
addEventListener('pointermove', (e) => {
  stage.parT.set((e.clientX / stage.w) * 2 - 1, -((e.clientY / stage.h) * 2 - 1));
  if (!session?.live) return;
  if (session.aim) { const q = stage.pick(e.clientX, e.clientY); stage.select(q.in ? q : null, session.aim === 'ember' ? 0xff7040 : 0xffffff); return; }
  if (!drag.on || e.pointerId !== drag.id) return;
  const p = stage.pick(e.clientX, e.clientY), dx = p.x - drag.x, dy = p.y - drag.y, h = Math.abs(dx) > Math.abs(dy), d = h ? dx : dy, m = Math.min(1, Math.abs(d));
  const b = { r: drag.a.r + (h ? 0 : Math.sign(d)), c: drag.a.c + (h ? Math.sign(d) : 0) };
  if (session.busy) { if (m > 0.4) { drag.on = false; stage.select(null); session.swap(drag.a, b); } return; }
  const can = session.board.canSwap(drag.a, b);
  if (m > 0.42) { drag.on = false; stage.select(null); if (!can) stage.drag(null); session.swap(drag.a, b); stage.gems.forEach((g) => { g.held = false; }); return; }
  const k = can ? m * 0.95 : Math.min(0.09, m * 0.3);
  stage.drag(drag.a, can ? b : null, h ? Math.sign(d) * k : 0, h ? 0 : -Math.sign(d) * k);
});
const up = () => { if (!drag.on) return; drag.on = false; stage.drag(null); if (drag.again) stage.select(null); };
addEventListener('pointerup', up); addEventListener('pointercancel', up);

// ---------- keyboard ----------
const cur = { r: 4, c: 4, held: false };
addEventListener('keydown', (e) => {
  audio.unlock();
  if (e.target.matches('input,select') && e.key !== 'Escape') return;
  const k = e.key;
  if (k === 'm' || k === 'M') { const s = save.get().settings, off = s.music + s.sfx > 0; save.put((d) => { d.settings.music = off ? 0 : 0.6; d.settings.sfx = off ? 0 : 0.8; }); apply(); say(off ? 'Sound off' : 'Sound on'); return; }
  if (k === 'Escape') {
    if (!sheet.hidden) sheet.dismiss?.(); else if (session?.aim) session.setAim(null); else if (session) pause(); else if (screen !== 'title' && screen !== 'lobby') title();
    return;
  }
  if (!sheet.hidden) {
    if (k === 'Tab') { const f = [...sheet.querySelectorAll('button,input,select')]; const i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f.at(e.shiftKey ? -1 : 0).focus(); } }
    return;
  }
  if (!session?.live) return;
  if (k === 'h' || k === 'H') return session.hint();
  if (/^[1-4]$/.test(k) && session.spells[k - 1]) return session.spell(session.spells[k - 1]);
  const dir = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
  const describe = () => { const x = session.board.get(cur); say(x ? `${ELEMENT[x.color].name}${session.board.ice[cur.r][cur.c] ? ', frozen' : ''}, row ${cur.r + 1}, column ${cur.c + 1}` : 'Empty'); };
  if (dir) {
    e.preventDefault();
    const n = { r: cur.r + dir[0], c: cur.c + dir[1] };
    if (n.r < 0 || n.c < 0 || n.r > 7 || n.c > 7) return;
    if (cur.held) { cur.held = false; stage.drag(null); stage.select(null); session.swap({ r: cur.r, c: cur.c }, n); return; }
    Object.assign(cur, n); stage.select(cur, session.aim ? 0xff7040 : 0xffe9a8); audio.play('pick'); describe();
  } else if ((k === 'Enter' || k === ' ') && !e.target.closest('button')) {
    e.preventDefault();
    if (session.aim) return session.castAt({ r: cur.r, c: cur.c });
    cur.held = !cur.held; stage.select(cur, cur.held ? 0xffffff : 0xffe9a8); stage.drag(cur.held ? cur : null, null, 0, 0);
  }
});

// ---------- layout and loop ----------
function layout() {
  if (!stage.ppu && !stage.comp) return;
  const w = innerWidth, h = innerHeight, cap = { high: 2, medium: 1.25, low: 1 }[stage.quality];
  stage.resize(w, h, Math.min(devicePixelRatio || 1, cap));
  const slot = $('#slot'), hero = $('#hero');
  if (slot) stage.fit(stage.board, slot.getBoundingClientRect(), 9.3);
  if (hero) stage.fit(stage.hero, hero.getBoundingClientRect(), 7.8);
}
addEventListener('resize', layout);
document.addEventListener('visibilitychange', () => { if (document.hidden && session && !session.over && session.live && session.cfg.kind !== 'online' && sheet.hidden) pause(); });

let prev = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - prev) / 1000 || 0); prev = now;
  if (session && stage.scale) {
    session.update(dt); hud.frame(dt);
    const urgent = session.left != null && session.left < 15 && session.live;
    audio.heat += ((session.live ? 0.35 + (session.vs ? 0.2 : 0) + (urgent ? 0.4 : 0) + Math.min(0.3, (session.board.combo || 0) * 0.04) : 0.1) - audio.heat) * 0.02;
    stage.fu.uDanger.value += ((urgent && session.left < 10 ? 1 : 0) - stage.fu.uDanger.value) * 0.05;
  } else stage.fu.uDanger.value *= 0.95;
  stage.update(dt);
  requestAnimationFrame(frame);
}

try {
  await stage.load((k) => { $('#bootbar').style.transform = `scaleX(${k})`; });
  await document.fonts.load('900 40px Grenze').catch(() => {});
  apply(); title();
  $('#boot').classList.add('gone'); setTimeout(() => $('#boot').remove(), 700);
  requestAnimationFrame(frame);
} catch (err) {
  console.error(err);
  $('#bootmsg').textContent = /webgl/i.test(String(err)) ? 'This browser can’t start 3D graphics. Turn on hardware acceleration, or try another browser.' : 'The game couldn’t load. Reload the page to try again.';
}
// For automated playtests only.
if (new URLSearchParams(location.search).has('test')) window.__game = { stage, audio, net, save, get session() { return session; }, begin, play, map, title, result };
