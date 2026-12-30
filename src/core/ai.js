// The computer rival plays a real board under the same rules as the player.
import { Board } from './board.js';

export const SKILL = {
  1: { think: [2.6, 4.0], best: 0.15, spells: 0.15 },
  2: { think: [2.0, 3.2], best: 0.4, spells: 0.35 },
  3: { think: [1.5, 2.4], best: 0.65, spells: 0.6 },
  4: { think: [1.0, 1.8], best: 0.85, spells: 0.85 },
  5: { think: [0.6, 1.2], best: 1, spells: 1 },
};

export function pickMove(board, best = 1, rnd = Math.random) {
  const moves = board.moves(true);
  if (!moves.length) return null;
  moves.sort((a, b) => b.value - a.value);
  return rnd() < best ? moves[0] : moves[Math.floor(rnd() * moves.length)];
}

export function stepsDuration(steps) {
  let t = 0;
  for (const s of steps) {
    if (s.t === 'swap') t += 0.18;
    else if (s.t === 'clear') t += 0.34 + Math.max(0, ...s.cells.map((c) => c.d));
    else if (s.t === 'fall') t += 0.12 + fallTime(s.ticks);
    else t += 0.45;
  }
  return t;
}
export const fallTime = (tick) => 0.088 * Math.pow(tick, 0.8);

export class Rival {
  constructor({ skill = 3, boardOpts, onAttack, onUpdate }) {
    this.cfg = SKILL[skill];
    this.board = new Board(boardOpts);
    this.onAttack = onAttack;
    this.onUpdate = onUpdate;
    this.wait = 1.2;
    this.shown = { score: 0, cargo: 0 };
  }

  update(dt) {
    this.wait -= dt;
    if (this.wait > 0) return;
    // What the player sees lags one move behind, exactly as if the rival's cascade were playing out.
    this.shown = { score: this.board.score, cargo: this.board.stats.cargo };
    this.onUpdate?.(this);
    const { think, best, spells } = this.cfg;
    let res = null;
    if (Math.random() < spells * 0.6) {
      if (this.board.canCast('tempest') && Math.random() < 0.45) res = this.board.cast('tempest');
      else if (this.board.canCast('frost')) { res = this.board.cast('frost'); if (res.ok) this.onAttack?.(res.attack); }
    }
    if (!res) {
      const m = pickMove(this.board, best);
      if (m) res = this.board.swap(m.a, m.b);
    }
    this.wait = think[0] + Math.random() * (think[1] - think[0]) + (res ? stepsDuration(res.steps) : 0.5);
  }

  freeze(n) { this.board.freeze(n); this.onUpdate?.(this); this.wait += 0.6; }
}
