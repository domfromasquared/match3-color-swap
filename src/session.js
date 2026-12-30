// One play-through: a campaign stage, a duel or a solo run. Owns the board and decides when it ends.
import { Board, SPELLS } from './core/board.js';
import { Rival, pickMove } from './core/ai.js';
import { goalList, starsFor } from './core/levels.js';

const CARGO = { 'timed-score': { max: 1 }, 'score-race': { max: 1 }, 'timed-cargo': { max: 3, big: 1 } };

export class Session {
  /** cfg: { kind:'stage'|'duel'|'solo'|'online', realm, level?, objective?, rival?, seed? } */
  constructor(cfg, { stage, audio, hud, net }) {
    Object.assign(this, { cfg, stage, audio, hud, net });
    const l = cfg.level && !cfg.level.duel ? cfg.level : null;
    const seed = cfg.seed ?? (Math.random() * 2 ** 32) >>> 0;
    this.o = cfg.objective;
    this.opts = l ? { seed, palette: l.palette, ice: l.iceMap, cargo: l.cargo } : { seed, cargo: CARGO[this.o.type] };
    this.board = new Board(this.opts);
    this.goals = l ? goalList(l.goals)
      : this.o.type === 'score-race' ? goalList({ score: this.o.targetScore })
      : this.o.type === 'timed-cargo' ? goalList({ cargo: this.o.targetCargo }) : [];
    this.moves = l?.moves ?? null;
    this.left = !l && this.o.type === 'timed-score' ? this.o.durationSec : null;
    this.shown = { score: 0, stats: structuredClone(this.board.stats), charge: 0 };
    this.live = false; this.busy = true; this.over = false; this.paused = false;
    this.elapsed = 0; this.idle = 0; this.frostQ = 0; this.sendT = 0;
    this.vs = cfg.kind === 'duel' || cfg.kind === 'online';
    this.canHint = !this.vs;
    this.spells = ['ember', 'tempest', ...(this.vs ? ['frost'] : []), 'prism'];
    if (cfg.kind === 'duel') {
      this.rival = new Rival({
        skill: cfg.rival.skill, boardOpts: this.opts,
        onAttack: (n) => this.frosted(n),
        onUpdate: (r) => this.hud.rival(r.shown.score, r.shown.cargo, r.board.encode()),
      });
    }
  }

  async begin(startAt) {
    const s = this.stage;
    s.cancelled = false; s.scale = 1;
    this.hud.build(this);
    if (this.rival) this.hud.rival(0, 0, this.rival.board.encode());
    if (this.cfg.kind === 'online') this.hud.rival(0, 0, this.board.encode());
    await s.deal(this.board.snapshot(), !!this.opts.cargo?.max);
    if (this.over) return;
    if (this.vs || this.left != null) await this.hud.countdown(startAt ? () => startAt - this.net.now() : null);
    if (this.over) return;
    this.live = true; this.busy = false;
    this.drain();
  }

  // ---------- player actions ----------
  swap(a, b) {
    if (!this.live || this.over || this.paused) return;
    if (this.busy) { this.queued = { a, b }; return; }
    if (this.aim) this.setAim(null);
    this.quiet();
    this.audio.play('swap');
    const res = this.board.swap(a, b);
    if (res.ok && this.moves != null) { this.moves--; this.hud.moves(this.moves); }
    return this.run(res.steps);
  }
  spell(name) {
    if (!this.live || this.over || this.paused || !this.spells.includes(name)) return;
    if (this.aim === name) return this.setAim(null);
    if (this.shown.charge < SPELLS[name].cost || !this.board.canCast(name)) { this.audio.play('reject'); this.hud.nudge(name); return; }
    if (SPELLS[name].target) { this.audio.play('pick'); return this.setAim(name); }
    if (this.busy) { this.queued = { spell: name }; return; }
    this.quiet();
    const res = this.board.cast(name);
    if (!res.ok) return;
    if (res.attack) {
      this.audio.play('frost'); this.hud.banner('Frost sent', 'frost');
      if (this.rival) this.rival.freeze(res.attack); else this.net?.send({ type: 'attack' });
      this.hud.hitRival();
    } else this.hud.banner('Tempest', 'big');
    return this.run(res.steps);
  }
  castAt(p) {
    const name = this.aim;
    if (this.busy) return;
    const res = this.board.cast(name, p);
    if (!res.ok) { this.audio.play('reject'); return; }
    this.setAim(null); this.quiet();
    return this.run(res.steps);
  }
  setAim(name) { this.aim = name; this.hud.aim(name); }

  quiet() { this.idle = 0; this.stage.hint(null); }
  hint() {
    if (this.busy || !this.live || !this.canHint) return;
    const m = pickMove(this.board, 1);
    if (m) { this.stage.hint(m); this.audio.play('ready'); this.idle = -4; }
  }

  // ---------- playback ----------
  async run(steps) {
    this.busy = true;
    await this.stage.play(steps);
    if (this.stage.cancelled || this.gone) return;
    this.busy = false;
    this.report();
    this.drain();
  }
  drain() {
    if (this.over || this.gone || this.busy) return;
    if (this.check()) return;
    if (this.frostQ) {
      const n = this.frostQ; this.frostQ = 0;
      this.audio.play('frost'); this.hud.banner(`${this.hud.rivalName} froze your board`, 'frost');
      this.run(this.board.freeze(n).steps); return;
    }
    const q = this.queued; this.queued = null;
    if (q?.spell) this.spell(q.spell);
    else if (q && this.board.canSwap(q.a, q.b)) this.swap(q.a, q.b);
  }
  frosted(n) { if (this.over) return; this.frostQ = Math.min(8, this.frostQ + n); this.drain(); }

  /** Called for every step as it starts, so the HUD moves with the show rather than ahead of it. */
  sync(s) {
    if (s.score != null) this.shown.score = s.score;
    if (s.stats) this.shown.stats = s.stats;
    if (s.charge != null) this.shown.charge = s.charge;
    this.hud.sync(this);
  }

  get met() { return this.goals.length > 0 && this.goals.every((g) => g.get(this.board) >= g.need); }

  check() {
    if (this.cfg.kind === 'online') return this.over;
    if (this.cfg.kind === 'stage') {
      if (this.met) { this.finale(); return true; }
      if (this.moves <= 0) { this.end({ win: false, why: 'Out of moves' }); return true; }
      return false;
    }
    if (this.met) { this.end({ win: true, why: 'Target reached' }); return true; }
    if (this.left != null && this.left <= 0) { this.bell(); return true; }
    return false;
  }
  bell() {
    if (!this.rival) return this.end({ win: true, why: 'Time' });
    const a = this.board.score, b = this.rival.board.score;
    this.end({ win: a > b, tie: a === b, why: 'Time', rivalScore: b });
  }
  async finale() {
    this.over = true; this.live = false; this.setAim(null);
    const total = this.cfg.level.moves, left = this.moves, stars = starsFor(left, total);
    this.stage.hint(null);
    if (left > 0) {
      this.hud.banner('Stage clear', 'big');
      await this.stage.wait(0.6);
      if (this.gone) return;
      this.busy = true;
      await this.stage.play(this.board.finale(left).steps);
      if (this.gone) return;
    }
    await this.stage.wait(0.35);
    if (!this.gone) this.onEnd?.({ win: true, stars, score: this.board.score, left, best: this.board.stats.bestCombo });
  }
  async end(r) {
    if (this.over) return;
    this.over = true; this.live = false; this.setAim(null); this.stage.hint(null);
    const cargo = this.o?.type === 'timed-cargo';
    if (this.rival) this.hud.rival(this.rival.board.score, this.rival.board.stats.cargo, this.rival.board.encode());
    await this.stage.wait(0.7);
    if (!this.gone) this.onEnd?.({ score: this.board.score, cargo: cargo ? this.board.stats.cargo : null, rivalCargo: cargo ? this.rival?.board.stats.cargo : null, rivalScore: this.rival?.board.score, elapsed: this.elapsed, best: this.board.stats.bestCombo, ...r });
  }

  report(type = 'score') {
    if (this.cfg.kind !== 'online' || !this.live) return;
    this.net.send({ type, round: this.cfg.round, score: this.board.score, cargo: this.board.stats.cargo, board: this.board.encode() });
  }

  update(dt) {
    if (!this.live || this.paused || this.over) return;
    this.elapsed += dt;
    if (this.cfg.kind === 'online') {
      if (this.left != null) {
        this.left = Math.max(0, (this.cfg.endAt - this.net.now()) / 1000);
        if (this.left <= 0) { this.report('final'); this.live = false; this.setAim(null); this.hud.banner('Time', 'big'); }
      }
    } else if (this.left != null) {
      this.left = Math.max(0, this.left - dt);
      if (this.left <= 0) { this.hud.time(0); this.hud.banner('Time', 'big'); if (!this.busy) this.check(); else this.live = false; return; }
    }
    if (this.left != null) this.hud.time(this.left);
    if (this.rival) {
      this.rival.update(dt);
      const g = this.goals[0];
      if (g && g.get(this.rival.board) >= g.need && !this.met) { this.end({ win: false, why: 'Your rival got there first' }); return; }
    }
    if (this.canHint && !this.busy) {
      this.idle += dt;
      if (this.idle > (this.cfg.level?.n === 1 && this.elapsed < 20 ? 1.2 : 8)) { const m = pickMove(this.board, 1); if (m) this.stage.hint(m); this.idle = -6; }
    }
  }
  destroy() { this.gone = this.over = true; this.live = false; this.stage.cancelled = true; this.stage.hint(null); this.stage.select(null); }
}
