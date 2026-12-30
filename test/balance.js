// Plays every campaign stage many times with a mid-skill bot. Run: npm run balance
import { Board } from '../src/core/board.js';
import { LEVELS, goalList, starsFor } from '../src/core/levels.js';
import { pickMove } from '../src/core/ai.js';
const RUNS = +process.argv[2] || 120;
const value = (b, l, goals, m) => {
  let v = m.value;
  b.flip(m.a, m.b);
  for (const g of b.groups()) for (const q of goals) if (q.kind === 'gem' && q.color === g.color && q.get(b) < q.need) v += g.keys.size;
  b.flip(m.a, m.b);
  return v;
};
for (const l of LEVELS) {
  if (l.duel) continue;
  let win = 0, stars = 0;
  for (let s = 0; s < RUNS; s++) {
    const b = new Board({ seed: s * 31 + l.n, palette: l.palette, ice: l.iceMap, cargo: l.cargo });
    const goals = goalList(l.goals);
    for (let left = l.moves; left > 0; left--) {
      const ms = b.moves(true).map((m) => ({ ...m, value: value(b, l, goals, m) })).sort((x, y) => y.value - x.value);
      const m = Math.random() < 0.8 ? ms[0] : pickMove(b, 0);
      if (b.canCast('tempest')) b.cast('tempest');
      b.swap(m.a, m.b);
      if (goals.every((g) => g.get(b) >= g.need)) { win++; stars += starsFor(left - 1, l.moves); break; }
    }
  }
  console.log(String(l.n).padStart(2), `${Math.round((win / RUNS) * 100)}%`.padStart(5), 'stars', (stars / Math.max(1, win)).toFixed(2), JSON.stringify(l.goals));
}
