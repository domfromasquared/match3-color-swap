// Pure game rules. No DOM, no timers, no rendering.
// Every action resolves completely and returns a list of steps for the renderer to play back,
// so the same code runs the player's board, the AI's board, the tests and the difficulty simulator.
import { makeRng } from './rng.js';

export const N = 8;
export const SP = { NONE: '', H: 'h', V: 'v', NOVA: 'n', PRISM: 'p', CARGO: 'c', BIG: 'C', PART: 'x' };
export const ELEMENTS = ['arcane', 'water', 'nature', 'lightning', 'earth', 'fire'];

const POINTS = 10;
const COMBO_STEP = 0.5;
const CARGO_POINTS = 250;
const MAKE_POINTS = { h: 40, v: 40, n: 60, p: 100 };
const CHARGE_MAX = 100;
export const SPELLS = {
  ember: { cost: 35, target: true },
  tempest: { cost: 55, target: false },
  frost: { cost: 45, target: false },
  prism: { cost: 90, target: true },
};

const inb = (r, c) => r >= 0 && r < N && c >= 0 && c < N;
const key = (r, c) => r * N + c;
const isCargo = (x) => x && (x.sp === 'c' || x.sp === 'C' || x.sp === 'x');
const isBig = (x) => x && (x.sp === 'C' || x.sp === 'x');
const isLine = (x) => x.sp === 'h' || x.sp === 'v';
const isPower = (x) => x && (isLine(x) || x.sp === 'n' || x.sp === 'p');
const matchable = (x) => x && !isCargo(x) && x.sp !== 'p';

export class Board {
  /**
   * @param {object} o
   * @param {number} [o.seed]
   * @param {number[]} [o.palette] which elements are in play (default: all six)
   * @param {string[]} [o.ice] 8 strings of 8 chars: '.', '1' or '2'
   * @param {{max:number,total?:number,big?:number}} [o.cargo] max on board, total to spawn, big ones to start with
   */
  constructor(o = {}) {
    this.seed = o.seed ?? (Math.random() * 2 ** 32) >>> 0;
    this.rng = makeRng(this.seed);
    // One stream per column: two players with the same seed get the same gems falling in each column.
    this.col = Array.from({ length: N }, (_, c) => makeRng(this.seed + 7919 * (c + 1)));
    this.fx = makeRng(this.seed ^ 0x5bd1e995);
    this.palette = o.palette ?? [0, 1, 2, 3, 4, 5];
    this.cargoCfg = { max: 0, total: Infinity, big: 0, ...(o.cargo || {}) };
    this.cargoSpawned = 0;
    this.uid = 1;
    this.score = 0;
    this.charge = 0;
    this.stats = { cleared: Array(6).fill(0), ice: 0, cargo: 0, made: 0, bestCombo: 1, swaps: 0 };
    this.ice = Array.from({ length: N }, (_, r) => Array.from({ length: N }, (_, c) => +(o.ice?.[r]?.[c] ?? 0) || 0));
    this.deal();
  }

  cell(color, sp = '') { return { id: this.uid++, color, sp }; }
  get(p) { return inb(p.r, p.c) ? this.g[p.r][p.c] : null; }

  deal() {
    for (let tries = 0; tries < 400; tries++) {
      this.g = Array.from({ length: N }, () => Array(N).fill(null));
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        let k;
        do k = this.rng.pick(this.palette);
        while ((c > 1 && this.g[r][c - 1].color === k && this.g[r][c - 2].color === k) ||
               (r > 1 && this.g[r - 1][c].color === k && this.g[r - 2][c].color === k));
        this.g[r][c] = this.cell(k);
      }
      this.cargoSpawned = 0;
      const cfg = this.cargoCfg;
      for (let i = 0; i < (cfg.big || 0); i++) this.placeBig();
      const free = this.rng.shuffle([...Array(N).keys()]).filter((c) => !isCargo(this.g[0][c]) && !this.ice[0][c]);
      while (this.cargoCount() < cfg.max && this.cargoSpawned < cfg.total && free.length) {
        this.g[0][free.pop()] = this.cell(0, SP.CARGO);
        this.cargoSpawned++;
      }
      if (this.groups().length === 0 && this.moves().length >= 3) return;
    }
  }

  cargoCount() {
    let n = 0;
    for (const row of this.g) for (const x of row) if (x && (x.sp === 'c' || x.sp === 'C')) n++;
    return n;
  }

  placeBig() {
    const spots = [];
    for (let c = 0; c < N - 1; c++) {
      if ([[0, c], [0, c + 1], [1, c], [1, c + 1]].every(([r, k]) => this.g[r][k] && !isCargo(this.g[r][k]) && !this.ice[r][k])) spots.push(c);
    }
    if (!spots.length) return null;
    const c = this.rng.pick(spots);
    const gone = [this.g[0][c], this.g[0][c + 1], this.g[1][c], this.g[1][c + 1]].map((x) => x.id);
    const a = this.cell(0, SP.BIG);
    this.g[0][c] = a;
    this.g[0][c + 1] = this.cell(0, SP.PART);
    this.g[1][c] = this.cell(0, SP.PART);
    this.g[1][c + 1] = this.cell(0, SP.PART);
    this.cargoSpawned++;
    return { id: a.id, r: 0, c, gone };
  }

  // ---------- matching ----------
  runs() {
    const out = [];
    const scan = (at, dir) => {
      for (let i = 0; i < N; i++) {
        let s = 0;
        for (let j = 1; j <= N; j++) {
          const p = this.g[at(i, s).r][at(i, s).c];
          const q = j < N ? this.g[at(i, j).r][at(i, j).c] : null;
          if (!(matchable(p) && matchable(q) && p.color === q.color)) {
            if (j - s >= 3 && matchable(p)) {
              out.push({ dir, color: p.color, cells: Array.from({ length: j - s }, (_, k) => at(i, s + k)) });
            }
            s = j;
          }
        }
      }
    };
    scan((i, j) => ({ r: i, c: j }), 'h');
    scan((i, j) => ({ r: j, c: i }), 'v');
    return out;
  }

  /** Runs that share a cell become one group, and each group can forge one power gem. */
  groups() {
    const groups = [];
    for (const run of this.runs()) {
      const ks = run.cells.map((p) => key(p.r, p.c));
      const hit = groups.filter((g) => ks.some((k) => g.keys.has(k)));
      const g = { color: run.color, runs: [run], keys: new Set(ks) };
      for (const h of hit) {
        h.keys.forEach((k) => g.keys.add(k));
        g.runs.push(...h.runs);
        groups.splice(groups.indexOf(h), 1);
      }
      groups.push(g);
    }
    return groups;
  }

  forge(g, a, b) {
    const longest = g.runs.reduce((m, r) => (r.cells.length > m.cells.length ? r : m));
    const dirs = new Set(g.runs.map((r) => r.dir));
    let sp = '';
    if (longest.cells.length >= 5) sp = 'p';
    else if (dirs.size === 2) sp = 'n';
    else if (longest.cells.length === 4) sp = longest.dir;
    if (!sp) return null;
    const open = (k) => !this.ice[Math.floor(k / N)][k % N];
    const seen = {};
    g.runs.forEach((r) => r.cells.forEach((p) => { const k = key(p.r, p.c); seen[k] = (seen[k] || 0) + 1; }));
    const cross = Object.keys(seen).map(Number).filter((k) => seen[k] > 1);
    const mid = longest.cells[Math.floor(longest.cells.length / 2)];
    const order = [b && key(b.r, b.c), a && key(a.r, a.c), ...cross, key(mid.r, mid.c), ...g.keys];
    const k = order.find((x) => x != null && g.keys.has(x) && open(x));
    return k == null ? null : { r: Math.floor(k / N), c: k % N, sp, color: g.color };
  }

  canSwap(a, b) {
    if (!inb(a.r, a.c) || !inb(b.r, b.c) || Math.abs(a.r - b.r) + Math.abs(a.c - b.c) !== 1) return false;
    const A = this.get(a), B = this.get(b);
    return !!A && !!B && !isCargo(A) && !isCargo(B) && !this.ice[a.r][a.c] && !this.ice[b.r][b.c];
  }

  flip(a, b) {
    const t = this.g[a.r][a.c];
    this.g[a.r][a.c] = this.g[b.r][b.c];
    this.g[b.r][b.c] = t;
  }

  lineThrough(p) {
    const x = this.get(p);
    if (!matchable(x)) return false;
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      let n = 1;
      for (const s of [1, -1]) {
        for (let i = 1; i < 3; i++) {
          const q = this.get({ r: p.r + dr * i * s, c: p.c + dc * i * s });
          if (!matchable(q) || q.color !== x.color) break;
          n++;
        }
      }
      if (n >= 3) return true;
    }
    return false;
  }

  /** Every legal swap. With rate=true each gets a rough value, used by hints and the AI. */
  moves(rate = false) {
    const out = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) for (const b of [{ r, c: c + 1 }, { r: r + 1, c }]) {
      const a = { r, c };
      if (!this.canSwap(a, b)) continue;
      const A = this.get(a), B = this.get(b);
      const combo = (isPower(A) && isPower(B)) || A.sp === 'p' || B.sp === 'p';
      if (combo) {
        out.push({ a, b, value: rate ? (A.sp === 'p' && B.sp === 'p' ? 70 : isPower(A) && isPower(B) ? 34 : 15) : 0 });
        continue;
      }
      this.flip(a, b);
      if (this.lineThrough(a) || this.lineThrough(b)) {
        let value = 0;
        if (rate) {
          for (const g of this.groups()) {
            value += g.keys.size;
            const f = this.forge(g, a, b);
            if (f) value += { h: 6, v: 6, n: 9, p: 16 }[f.sp];
            for (const k of g.keys) {
              const x = this.g[Math.floor(k / N)][k % N];
              if (isPower(x)) value += 8;
              if (this.ice[Math.floor(k / N)][k % N]) value += 3;
              for (let rr = 0; rr < Math.floor(k / N); rr++) if (isCargo(this.g[rr][k % N])) value += 2.5;
            }
          }
          value += r * 0.12;
        }
        out.push({ a, b, value });
      }
      this.flip(a, b);
    }
    return out;
  }

  // ---------- actions ----------
  swap(a, b) {
    if (!this.canSwap(a, b)) return { ok: false, steps: [{ t: 'deny', a, b, frozen: !!(this.ice[a.r]?.[a.c] || this.ice[b.r]?.[b.c]) }] };
    const A = this.get(a), B = this.get(b);
    const head = { t: 'swap', a, b, ida: A.id, idb: B.id, ok: true };
    this.flip(a, b);
    const fusion = this.fusion(a, b, A, B);
    if (!fusion && !this.lineThrough(a) && !this.lineThrough(b)) {
      this.flip(a, b);
      return { ok: false, steps: [{ ...head, ok: false }] };
    }
    this.stats.swaps++;
    const steps = [head];
    this.combo = 0;
    if (fusion) {
      if (fusion.morph) steps.push(fusion.morph);
      steps.push(this.detonate(fusion.seeds, [], fusion.fx, fusion.name));
      this.settle(steps);
    }
    this.cascade(steps, a, b);
    return { ok: true, steps };
  }

  /** Power gem swapped with power gem (or a prism with anything). After flip, A sits at b and B at a. */
  fusion(a, b, A, B) {
    const p = A.sp === 'p' || B.sp === 'p';
    if (!p && !(isPower(A) && isPower(B))) return null;
    const seeds = new Map(), fx = [];
    const add = (r, c, d = 0, quiet = false) => { if (inb(r, c)) { const k = key(r, c); if (!seeds.has(k) || seeds.get(k).d > d) seeds.set(k, { d, quiet }); } };
    const at = b;
    const dist = (r, c) => Math.hypot(r - at.r, c - at.c);
    if (A.sp === 'p' && B.sp === 'p') {
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) add(r, c, dist(r, c) * 0.07, true);
      fx.push({ type: 'cataclysm', r: at.r, c: at.c, d: 0 });
      A.sp = B.sp = '';
      return { seeds, fx, name: 'Cataclysm' };
    }
    if (p) {
      const prism = A.sp === 'p' ? A : B, other = prism === A ? B : A;
      const pos = prism === A ? b : a;
      const targets = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const x = this.g[r][c];
        if (matchable(x) && x.color === other.color) targets.push({ r, c, x });
      }
      const sp = other.sp;
      prism.sp = '';
      add(pos.r, pos.c, 0, true);
      targets.forEach((t, i) => add(t.r, t.c, 0.12 + i * 0.035));
      fx.push({ type: 'prism', r: pos.r, c: pos.c, d: 0, color: other.color, to: targets.map((t, i) => ({ r: t.r, c: t.c, d: 0.05 + i * 0.035 })) });
      let morph = null;
      if (sp) {
        const cells = targets.map((t) => {
          t.x.sp = sp === 'n' ? 'n' : this.fx() < 0.5 ? 'h' : 'v';
          return { id: t.x.id, r: t.r, c: t.c, sp: t.x.sp, color: t.x.color };
        });
        morph = { t: 'morph', from: pos, cells };
        fx.length = 0;
      }
      return { seeds, fx, morph, name: sp === 'n' ? 'Supernova' : sp ? 'Meteor Storm' : null };
    }
    const kinds = (isLine(A) ? 1 : 0) + (isLine(B) ? 1 : 0);
    const row = (r, d = 0) => { if (r >= 0 && r < N) { fx.push({ type: 'row', r, c: at.c, d, color: A.color }); for (let c = 0; c < N; c++) add(r, c, d + Math.abs(c - at.c) * 0.03); } };
    const col = (c, d = 0) => { if (c >= 0 && c < N) { fx.push({ type: 'col', r: at.r, c, d, color: B.color }); for (let r = 0; r < N; r++) add(r, c, d + Math.abs(r - at.r) * 0.03); } };
    const same = A.sp === B.sp, dir = A.sp;
    A.sp = B.sp = '';
    let name;
    if (kinds === 2) {
      if (!same) { row(at.r); col(at.c); name = 'Crossfire'; }
      else for (const i of [0, -1, 1]) { dir === 'h' ? row(at.r + i, Math.abs(i) * 0.08) : col(at.c + i, Math.abs(i) * 0.08); name = 'Triple Beam'; }
    } else if (kinds === 1) {
      for (const i of [0, -1, 1]) { row(at.r + i, Math.abs(i) * 0.08); col(at.c + i, Math.abs(i) * 0.08); }
      name = 'Star Breaker';
    } else {
      fx.push({ type: 'bignova', r: at.r, c: at.c, d: 0, color: A.color });
      for (let r = at.r - 2; r <= at.r + 2; r++) for (let c = at.c - 2; c <= at.c + 2; c++) add(r, c, dist(r, c) * 0.06);
      name = 'Twin Nova';
    }
    add(a.r, a.c); add(b.r, b.c);
    return { seeds, fx, name };
  }

  /** Clears the seed cells, chain-firing any power gem caught in the blast. */
  detonate(seeds, made = [], fx = [], name = null) {
    this.combo++;
    const mult = 1 + (this.combo - 1) * COMBO_STEP;
    this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
    const best = new Map(), queue = [];
    const hit = (r, c, d, quiet) => {
      if (!inb(r, c) || !this.g[r][c] || isCargo(this.g[r][c])) return;
      const k = key(r, c);
      if (best.has(k)) return;
      best.set(k, d);
      queue.push({ r, c, d, quiet });
    };
    [...seeds].sort((x, y) => x[1].d - y[1].d).forEach(([k, s]) => hit(Math.floor(k / N), k % N, s.d, s.quiet));
    while (queue.length) {
      queue.sort((x, y) => x.d - y.d);
      const { r, c, d, quiet } = queue.shift();
      const x = this.g[r][c];
      if (this.ice[r][c] > 1 || quiet || !x.sp) continue;
      const sp = x.sp;
      x.sp = '';
      if (sp === 'h') { fx.push({ type: 'row', r, c, d, color: x.color }); for (let i = 0; i < N; i++) hit(r, i, d + Math.abs(i - c) * 0.03); }
      if (sp === 'v') { fx.push({ type: 'col', r, c, d, color: x.color }); for (let i = 0; i < N; i++) hit(i, c, d + Math.abs(i - r) * 0.03); }
      if (sp === 'n') { fx.push({ type: 'nova', r, c, d, color: x.color }); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) hit(r + i, c + j, d + 0.05 * Math.hypot(i, j)); }
      if (sp === 'p') {
        const n = Array(6).fill(0);
        for (const row of this.g) for (const y of row) if (matchable(y)) n[y.color]++;
        const color = n.indexOf(Math.max(...n)), to = [];
        for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (matchable(this.g[i][j]) && this.g[i][j].color === color) to.push({ r: i, c: j, d: d + 0.05 + to.length * 0.03 });
        fx.push({ type: 'prism', r, c, d, color, to });
        to.forEach((t) => hit(t.r, t.c, t.d + 0.06));
      }
    }
    const cells = [], ice = [];
    let points = 0;
    for (const [k, d] of best) {
      const r = Math.floor(k / N), c = k % N, x = this.g[r][c];
      if (this.ice[r][c]) {
        this.ice[r][c]--;
        this.stats.ice++;
        points += 20;
        ice.push({ r, c, left: this.ice[r][c], d });
        if (this.ice[r][c] > 0) continue;
      }
      cells.push({ id: x.id, r, c, color: x.color, d });
      this.stats.cleared[x.color]++;
      points += POINTS;
      this.g[r][c] = null;
    }
    const forged = made.map((m) => {
      const x = this.cell(m.color, m.sp);
      this.g[m.r][m.c] = x;
      this.stats.made++;
      points += MAKE_POINTS[m.sp];
      return { id: x.id, ...m };
    });
    points = Math.round(points * mult);
    this.score += points;
    const gain = cells.length * 1.1 + (this.combo - 1) * 2;
    this.charge = Math.min(CHARGE_MAX, this.charge + gain);
    return { t: 'clear', cells, ice, fx, made: forged, points, combo: this.combo, mult, name, score: this.score, charge: this.charge, stats: structuredClone(this.stats) };
  }

  cascade(steps, a = null, b = null) {
    for (let i = 0; i < 60; i++) {
      const groups = this.groups();
      if (!groups.length) break;
      const seeds = new Map(), made = [];
      for (const g of groups) {
        const f = this.forge(g, i === 0 ? a : null, i === 0 ? b : null);
        if (f) { f.from = [...g.keys].map((k) => ({ r: Math.floor(k / N), c: k % N })); made.push(f); }
        g.keys.forEach((k) => seeds.set(k, { d: 0 }));
      }
      // Ice that only cracks keeps its gem, so nothing may be forged on top of it (forge() already avoids ice).
      steps.push(this.detonate(seeds, made));
      this.settle(steps);
    }
    if (!this.moves().length) steps.push(this.reshuffle());
  }

  settle(steps) {
    for (let i = 0; i < 12; i++) {
      const fall = this.gravity();
      if (fall) steps.push(fall);
      const drop = this.deliver();
      if (drop) { steps.push(drop); continue; }
      break;
    }
  }

  deliver() {
    const items = [];
    for (let c = 0; c < N; c++) {
      const x = this.g[N - 1][c];
      if (x?.sp === 'c') { items.push({ id: x.id, r: N - 1, c, big: false }); this.g[N - 1][c] = null; this.ice[N - 1][c] = 0; }
      const y = this.g[N - 2][c];
      if (y?.sp === 'C') {
        items.push({ id: y.id, r: N - 2, c, big: true });
        for (const [r, k] of [[N - 2, c], [N - 2, c + 1], [N - 1, c], [N - 1, c + 1]]) this.g[r][k] = null;
      }
    }
    if (!items.length) return null;
    const mult = 1 + (Math.max(1, this.combo) - 1) * COMBO_STEP;
    let points = 0;
    for (const i of items) { points += CARGO_POINTS * (i.big ? 2 : 1); this.stats.cargo += i.big ? 2 : 1; }
    points = Math.round(points * mult);
    this.score += points;
    this.charge = Math.min(CHARGE_MAX, this.charge + 12 * items.length);
    return { t: 'cargo', items, points, score: this.score, charge: this.charge, stats: structuredClone(this.stats) };
  }

  gravity() {
    const paths = new Map();
    const log = (x, tick, r, c, r0, c0) => {
      if (!paths.has(x.id)) paths.set(x.id, { id: x.id, color: x.color, sp: x.sp, born: r0 < 0, r0, c0, pts: [] });
      paths.get(x.id).pts.push([tick, r, c]);
    };
    const free = (r, c) => { const x = this.g[r][c]; return x && !this.ice[r][c] && !isBig(x); };
    const cfg = this.cargoCfg;
    let tick = 0;
    for (; tick < 200; tick++) {
      let moved = false;
      for (let r = N - 3; r >= 0; r--) for (let c = 0; c < N - 1; c++) {
        if (this.g[r][c]?.sp !== 'C' || this.g[r + 2][c] || this.g[r + 2][c + 1]) continue;
        for (const [i, j] of [[r + 1, c], [r + 1, c + 1], [r, c], [r, c + 1]]) { this.g[i + 1][j] = this.g[i][j]; this.g[i][j] = null; }
        log(this.g[r + 1][c], tick + 1, r + 1, c, r, c);
        moved = true;
      }
      for (let r = N - 2; r >= 0; r--) for (let c = 0; c < N; c++) {
        if (free(r, c) && !this.g[r + 1][c]) {
          const x = this.g[r][c];
          this.g[r + 1][c] = x; this.g[r][c] = null;
          log(x, tick + 1, r + 1, c, r, c);
          moved = true;
        }
      }
      for (let c = 0; c < N; c++) if (!this.g[0][c]) {
        let sp = '';
        if (cfg.max && this.cargoSpawned < cfg.total && this.cargoCount() < cfg.max && this.fx() < 0.1) { sp = 'c'; this.cargoSpawned++; }
        const x = this.cell(this.col[c].pick(this.palette), sp);
        this.g[0][c] = x;
        log(x, tick + 1, 0, c, -1, c);
        moved = true;
      }
      if (!moved) {
        // Pockets sheltered under ice or big cargo fill diagonally from a neighbouring column.
        for (let r = 1; r < N; r++) for (let c = 0; c < N; c++) {
          if (this.g[r][c]) continue;
          const from = [c - 1, c + 1].filter((k) => k >= 0 && k < N && free(r - 1, k) && this.g[r - 1][k].sp !== 'c');
          if (!from.length) continue;
          const k = from.length > 1 ? from[(r + c + tick) % 2] : from[0];
          const x = this.g[r - 1][k];
          this.g[r][c] = x; this.g[r - 1][k] = null;
          log(x, tick + 1, r, c, r - 1, k);
          moved = true;
        }
      }
      if (!moved) break;
    }
    return paths.size ? { t: 'fall', ticks: tick, moves: [...paths.values()] } : null;
  }

  reshuffle() {
    const spots = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (this.g[r][c] && !isCargo(this.g[r][c]) && !this.ice[r][c]) spots.push([r, c]);
    const pool = spots.map(([r, c]) => this.g[r][c]);
    let good = false;
    for (let t = 0; t < 500 && !good; t++) {
      this.rng.shuffle(pool);
      if (t > 250) pool.forEach((x) => { if (!x.sp) x.color = this.rng.pick(this.palette); });
      spots.forEach(([r, c], i) => { this.g[r][c] = pool[i]; });
      good = !this.groups().length && this.moves().length > 0;
    }
    if (!good) {
      // Boxed in completely: melt the ice so play can always go on.
      this.ice = this.ice.map((row) => row.map(() => 0));
      for (let t = 0; t < 500 && !good; t++) {
        for (const row of this.g) for (const x of row) if (x && !isCargo(x) && !x.sp) x.color = this.rng.pick(this.palette);
        good = !this.groups().length && this.moves().length > 0;
      }
    }
    return { t: 'shuffle', snap: this.snapshot() };
  }

  // ---------- spells ----------
  canCast(name) { return this.charge >= SPELLS[name].cost; }

  cast(name, at) {
    const spell = SPELLS[name];
    if (!spell || !this.canCast(name)) return { ok: false, steps: [] };
    const steps = [];
    this.combo = 0;
    if (spell.target) {
      const x = at && this.get(at);
      if (!x || isCargo(x)) return { ok: false, steps };
      if (name === 'prism' && (this.ice[at.r][at.c] || x.sp === 'p')) return { ok: false, steps };
    }
    this.charge -= spell.cost;
    if (name === 'prism') {
      const x = this.get(at);
      x.sp = 'p';
      steps.push({ t: 'morph', from: at, cells: [{ id: x.id, r: at.r, c: at.c, sp: 'p', color: x.color }], charge: this.charge });
      return { ok: true, steps };
    }
    if (name === 'frost') return { ok: true, attack: 5, steps: [{ t: 'charge', charge: this.charge }] };
    const seeds = new Map(), fx = [];
    if (name === 'ember') {
      fx.push({ type: 'nova', r: at.r, c: at.c, d: 0, color: 5 });
      for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) if (inb(at.r + i, at.c + j)) seeds.set(key(at.r + i, at.c + j), { d: 0.05 * Math.hypot(i, j) });
    }
    if (name === 'tempest') {
      const spots = [];
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (this.g[r][c] && !isCargo(this.g[r][c])) spots.push([r, c]);
      this.fx.shuffle(spots).slice(0, 12).forEach(([r, c], i) => {
        fx.push({ type: 'bolt', r, c, d: i * 0.05, color: 3 });
        seeds.set(key(r, c), { d: i * 0.05 + 0.04 });
      });
    }
    const before = this.charge;
    const step = this.detonate(seeds, [], fx);
    this.charge = step.charge = before; // a spell never pays for itself
    steps.push(step);
    this.settle(steps);
    this.cascade(steps);
    return { ok: true, steps };
  }

  /** Incoming frost from a rival. */
  freeze(n) {
    const spots = [];
    for (let r = 1; r < N; r++) for (let c = 0; c < N; c++) if (this.g[r][c] && !isCargo(this.g[r][c]) && !this.ice[r][c]) spots.push({ r, c });
    const cells = this.fx.shuffle(spots).slice(0, n);
    cells.forEach((p) => { this.ice[p.r][p.c] = 1; });
    const steps = [{ t: 'frost', cells }];
    if (!this.moves().length) steps.push(this.reshuffle());
    return { ok: true, steps };
  }

  /** Leftover moves turn into power gems and all go off together. */
  finale(n) {
    const spots = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (matchable(this.g[r][c]) && !this.ice[r][c]) spots.push([r, c]);
    this.combo = 0;
    const cells = this.fx.shuffle(spots).slice(0, Math.min(n, 14)).map(([r, c]) => {
      const x = this.g[r][c];
      if (!x.sp) x.sp = this.fx() < 0.2 ? 'n' : this.fx() < 0.5 ? 'h' : 'v';
      return { id: x.id, r, c, sp: x.sp, color: x.color };
    });
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (isPower(this.g[r][c]) && !cells.some((k) => k.r === r && k.c === c)) cells.push({ id: this.g[r][c].id, r, c, sp: this.g[r][c].sp, color: this.g[r][c].color });
    if (!cells.length) return { ok: true, steps: [] };
    const steps = [{ t: 'morph', from: null, cells }];
    steps.push(this.detonate(new Map(cells.map((p, i) => [key(p.r, p.c), { d: i * 0.12 }])), [], [], 'Finale'));
    this.settle(steps);
    this.cascade(steps);
    return { ok: true, steps };
  }

  snapshot() {
    const out = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = this.g[r][c];
      if (x) out.push({ id: x.id, r, c, color: x.color, sp: x.sp, ice: this.ice[r][c] });
    }
    return out;
  }

  /** 64 characters, for the opponent's mini board: 0-5 elements, p prism, c cargo, '-' empty; upper-case letters a-f = frozen. */
  encode() {
    let s = '';
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const x = this.g[r][c];
      s += !x ? '-' : isCargo(x) ? 'c' : x.sp === 'p' ? 'p' : this.ice[r][c] ? 'ABCDEF'[x.color] : String(x.color);
    }
    return s;
  }
}
