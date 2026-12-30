import { SPELLS } from './core/board.js';
import { ELEMENT, gemIcon } from './render/gems.js';

export const $ = (s, el = document) => el.querySelector(s);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const num = (n) => Math.round(n).toLocaleString('en-US');
export const clock = (s) => { const n = Math.max(0, Math.ceil(s)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };

const path = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICON = {
  ember: path('M12 1.5c1 4 6 6 6 12a6 6 0 0 1-12 0c0-2.500 1-4 2.300-5.500.2 2 1 3 2 3.300C9.500 8 10 4 12 1.500z'),
  tempest: path('M14 1 4 14h6l-2 9L20 9h-7z'),
  frost: path('M11 1h2v4l3-2 1 1.700-4 2.500v3l2.600-1.500V4.500h2V7.600l3.400-2 1 1.700-3.400 2 2.600 1.500-1 1.700L15 9.900 12.900 12 15 14.100l5.200-2.600 1 1.700-2.600 1.500 3.400 2-1 1.700-3.400-2v3.100h-2v-4.200L13 13.800v3l4 2.500-1 1.700-3-2v4h-2v-4l-3 2-1-1.700 4-2.500v-3l-2.600 1.500v4.200h-2v-3.100l-3.400 2-1-1.700 3.400-2-2.600-1.500 1-1.700L9 14.100 11.100 12 9 9.900l-5.200 2.600-1-1.700 2.600-1.500-3.400-2 1-1.700 3.400 2V4.500h2v4.200L11 10.200v-3L7 4.700 8 3l3 2z'),
  prism: path('M12 1l9 6v10l-9 6-9-6V7zm0 3.200L6.800 7.700 12 11l5.200-3.300zM5 9.500v6.400l6 4V13.300zm14 0-6 3.800v6.600l6-4z'),
  pause: path('M6 4h4v16H6zM14 4h4v16h-4z'),
  hint: path('M12 2a7 7 0 0 0-4 12.700V18h8v-3.300A7 7 0 0 0 12 2zM9 20h6v2H9z'),
  gear: path('M10.300 2h3.400l.5 2.700 2 .8 2.200-1.600 2.400 2.400-1.600 2.200.8 2 2.700.5v3.400l-2.700.5-.8 2 1.600 2.200-2.400 2.400-2.200-1.600-2 .8-.5 2.700h-3.400l-.5-2.700-2-.8-2.200 1.600-2.400-2.400 1.600-2.200-.8-2L1.300 13.700v-3.400l2.700-.5.800-2-1.600-2.200 2.400-2.400 2.200 1.600 2-.8zM12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z'),
  star: path('M12 1.500l3.200 6.900 7.400.900-5.500 5.100 1.500 7.400L12 18.100l-6.600 3.700 1.500-7.400L1.400 9.300l7.400-.9z'),
  lock: path('M7 10V7a5 5 0 0 1 10 0v3h2v12H5V10zm2.500 0h5V7a2.500 2.500 0 0 0-5 0z'),
  left: path('M15.500 3 6.500 12l9 9 2-2-7-7 7-7z'), right: path('M8.500 3l9 9-9 9-2-2 7-7-7-7z'),
  swords: path('M2 2l5 1 8 8-3 3-8-8zM22 2l-5 1-4 4 3 3 4-4zM9 13l-3 3-2-1-1 2 4 4 2-1-1-2 3-3zM15 13l3 3 2-1 1 2-4 4-2-1 1-2-3-3z'),
  cargo: path('M3 3h18v18H3zm3 3v12h12V6zm6 1 1.500 3.500L17 12l-3.500 1.500L12 17l-1.500-3.500L7 12l3.500-1.500z'),
  ice: path('M4 4h16v16H4zm2 2v5l5-5zm12 0h-4l-8 8v4h4l8-8zm0 7-5 5h5z'),
};
export const SPELL_INFO = {
  ember: { name: 'Ember', does: 'Blast a 3×3 area you choose' },
  tempest: { name: 'Tempest', does: 'Strike 12 random gems' },
  frost: { name: 'Frost', does: 'Freeze 5 of your rival’s gems' },
  prism: { name: 'Prism', does: 'Turn a gem you choose into a Prism' },
};
export const goalIcon = (g) => (g.kind === 'gem' ? gemIcon(g.color) : g.kind === 'score' ? ICON.star : ICON[g.kind]);
export const goalText = (g) => (g.kind === 'gem' ? `Break ${g.need} ${ELEMENT[g.color].name} gems` : g.kind === 'score' ? `Score ${num(g.need)}` : g.kind === 'ice' ? `Break ${g.need} layers of ice` : `Deliver ${g.need} cargo`);
const CHEER = { 3: 'Brilliant', 4: 'Radiant', 5: 'Dazzling', 6: 'Blinding' };

export class Hud {
  constructor(root, fly, stage) { this.root = root; this.fly = fly; this.stage = stage; }

  build(s) {
    this.s = s;
    const vs = s.vs, timed = s.moves == null;
    this.rivalName = s.cfg.rival?.name ?? 'Your rival';
    this.root.innerHTML = `
      <section class="hud ${vs ? 'vs' : ''}" aria-label="Game">
        <div class="side a">
          <div class="who">${vs ? 'You' : esc(s.cfg.title)}</div>
          <div class="score" id="score">0</div>
          <ul class="goals">${s.goals.map((g, i) => `<li data-g="${i}">${goalIcon(g)}<span><b>0</b><small>/${num(g.need)}</small></span><i><u></u></i></li>`).join('')}</ul>
        </div>
        <div class="count ${timed ? 'time' : ''}"><b id="count">${timed ? (s.left != null ? clock(s.left) : '0:00') : s.moves}</b><span>${timed ? 'time' : 'moves'}</span></div>
        ${vs ? `<div class="side b"><div class="who">${esc(this.rivalName)}</div><div class="score" id="rscore">0</div><canvas id="mini" width="160" height="160" aria-label="Your rival’s board"></canvas></div>` : ''}
        ${vs ? '<div class="tug" aria-hidden="true"><i id="tug"></i></div>' : ''}
        <div id="slot"></div>
        <div class="spells" style="--n:${s.spells.length}">
          <div class="charge" role="meter" aria-label="Spell charge" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i id="charge"></i></div>
          ${s.spells.map((n, i) => `<button class="spell ${n}" data-spell="${n}" title="${SPELL_INFO[n].does} (${i + 1})" aria-label="${SPELL_INFO[n].name}: ${SPELL_INFO[n].does}. Costs ${SPELLS[n].cost} charge."><em>${ICON[n]}</em><span>${SPELL_INFO[n].name}</span></button>`).join('')}
        </div>
        <div class="tools">${s.canHint ? `<button class="tool" data-do="hint" aria-label="Show a move (H)">${ICON.hint}</button>` : ''}<button class="tool" data-do="pause" aria-label="Pause (Escape)">${ICON.pause}</button></div>
        <div class="aimtip" id="aimtip" hidden></div>
      </section>`;
    this.el = Object.fromEntries(['score', 'rscore', 'count', 'charge', 'tug', 'mini', 'aimtip'].map((k) => [k, $(`#${k}`, this.root)]));
    this.disp = { score: 0, rscore: 0 }; this.rs = 0; this.wasReady = {};
    this.lastSec = null;
    this.sync(s);
  }

  sync(s) {
    s.goals.forEach((g, i) => {
      const li = $(`[data-g="${i}"]`, this.root), v = Math.min(g.need, g.get(s.shown));
      const was = +(li.dataset.v ?? 0);
      $('b', li).textContent = num(v); $('u', li).style.transform = `scaleX(${v / g.need})`;
      if (v > was) { li.classList.remove('bump'); void li.offsetWidth; li.classList.add('bump'); }
      li.dataset.v = v; li.classList.toggle('done', v >= g.need);
    });
    const c = s.shown.charge;
    this.el.charge.style.transform = `scaleX(${c / 100})`;
    this.el.charge.parentNode.setAttribute('aria-valuenow', Math.round(c));
    for (const b of this.root.querySelectorAll('.spell')) {
      const n = b.dataset.spell, ok = c >= SPELLS[n].cost;
      b.style.setProperty('--f', Math.min(1, c / SPELLS[n].cost));
      if (ok && !this.wasReady[n]) this.onReady?.();
      this.wasReady[n] = ok; b.classList.toggle('ready', ok);
    }
  }
  frame(dt) {
    if (!this.s) return;
    const k = 1 - Math.exp(-9 * dt), d = this.disp;
    d.score += (this.s.shown.score - d.score) * k; if (this.s.shown.score - d.score < 1) d.score = this.s.shown.score;
    this.set(this.el.score, num(d.score));
    if (this.el.rscore) {
      d.rscore += (this.rs - d.rscore) * k; if (this.rs - d.rscore < 1) d.rscore = this.rs;
      this.set(this.el.rscore, num(d.rscore));
      const o = this.s.o, a = o.type === 'timed-cargo' ? this.s.shown.stats.cargo + 0.5 : d.score + 300, b = o.type === 'timed-cargo' ? (this.rc || 0) + 0.5 : d.rscore + 300;
      this.el.tug.style.transform = `scaleX(${(a / (a + b)).toFixed(3)})`;
    }
    if (this.s.moves == null && this.s.left == null && this.s.live) this.set(this.el.count, clock(this.s.elapsed - 0.999));
  }
  set(el, t) { if (el.textContent !== t) el.textContent = t; }

  rival(score, cargo, code) {
    if (!this.el?.mini) return;
    if (score != null) this.rs = score;
    this.rc = cargo ?? this.rc;
    if (!code) return;
    const x = this.el.mini.getContext('2d'), z = 20;
    x.clearRect(0, 0, 160, 160);
    [...code].forEach((ch, i) => {
      const cx = (i % 8) * z, cy = Math.floor(i / 8) * z, fz = 'ABCDEF'.indexOf(ch);
      x.fillStyle = ch === '-' ? '#0000' : ch === 'c' ? '#8c97a8' : ch === 'p' ? '#fff' : ELEMENT[fz >= 0 ? fz : +ch].css;
      x.beginPath(); x.roundRect(cx + 2, cy + 2, z - 4, z - 4, 5); x.fill();
      if (fz >= 0) { x.fillStyle = '#e4f6ffc0'; x.beginPath(); x.roundRect(cx + 1, cy + 1, z - 2, z - 2, 5); x.fill(); }
    });
  }
  hitRival() { const m = this.el.mini; m.classList.remove('hit'); void m.offsetWidth; m.classList.add('hit'); }
  moves(n) { this.set(this.el.count, String(n)); this.el.count.parentNode.classList.toggle('low', n <= 5); this.pulse(this.el.count); }
  time(t) {
    const s = Math.ceil(t);
    if (s === this.lastSec) return;
    this.lastSec = s; this.set(this.el.count, clock(t));
    this.el.count.parentNode.classList.toggle('low', s <= 10);
    if (s <= 10 && s > 0) { this.pulse(this.el.count); this.onTick?.(false); }
  }
  pulse(el) { el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse'); }
  nudge(n) { this.pulse($(`[data-spell="${n}"]`, this.root)); }
  aim(name) {
    this.root.querySelectorAll('.spell').forEach((b) => b.classList.toggle('aim', b.dataset.spell === name));
    this.el.aimtip.hidden = !name;
    this.stage.aimSize = name === 'ember' ? 2.9 : 1;
    if (!name) this.stage.select(null);
    if (name) this.el.aimtip.textContent = name === 'ember' ? 'Tap where to blast' : 'Tap a gem to turn into a Prism';
    document.body.classList.toggle('aiming', !!name);
  }

  // ---------- floating text ----------
  float(html, x, y, cls, life = 1000) {
    if (this.fly.childElementCount > 14) this.fly.firstChild.remove();
    const e = document.createElement('div');
    e.className = cls; e.innerHTML = html; e.style.left = `${x}px`; e.style.top = `${y}px`;
    this.fly.append(e); setTimeout(() => e.remove(), life);
  }
  points(step) {
    const at = step.cells?.length ? step.cells : step.items;
    if (!at?.length || !step.points) return;
    const r = at.reduce((a, c) => a + c.r, 0) / at.length, c = at.reduce((a, q) => a + q.c, 0) / at.length;
    const p = this.stage.screenOf(r, c), size = Math.min(1.9, 0.85 + step.points / 700);
    const col = step.items ? '#ffd166' : ELEMENT[step.cells[0].color].css;
    this.float(`<span style="--c:${col};--s:${size}">${num(step.points)}${step.combo > 1 ? `<small>×${step.mult}</small>` : ''}</span>`, p.x, p.y, 'pts');
  }
  banner(text, cls = '') {
    const p = this.stage.screenOf(3.5, 3.5);
    this.fly.querySelectorAll('.ban').forEach((b) => b.remove());
    this.float(`<span>${esc(text)}</span>`, p.x, p.y, `ban ${cls}`, 1300);
    $('#say').textContent = text;
  }
  cheer(step) { if (step.name) this.banner(step.name, 'big'); else if (step.combo >= 3) this.banner(CHEER[Math.min(6, step.combo)], step.combo >= 5 ? 'big' : ''); }

  async countdown(remaining) {
    const p = () => this.stage.screenOf(3.5, 3.5);
    if (!remaining) { const end = this.stage.time + 3; remaining = () => (end - this.stage.time) * 1000; }
    let last = null;
    for (;;) {
      const ms = remaining(), n = Math.ceil(ms / 1000);
      if (ms <= 0 || this.s.gone) break;
      if (n !== last && n <= 3) { last = n; const q = p(); this.float(`<span>${n}</span>`, q.x, q.y, 'cd', 950); this.onTick?.(false); }
      await this.stage.wait(0.03);
    }
    if (this.s.gone) return;
    const q = p(); this.float('<span>Go</span>', q.x, q.y, 'cd go', 800); this.onTick?.(true);
  }
}
