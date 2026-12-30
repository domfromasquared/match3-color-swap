import test from 'node:test';
import assert from 'node:assert/strict';
import { Board, N } from '../src/core/board.js';
import { pickMove } from '../src/core/ai.js';
import { makeRng } from '../src/core/rng.js';

/** Builds a board from 8 rows of digits; matches are avoided by the caller. */
const setup = (rows, sp = {}, ice) => {
  const b = new Board({ seed: 1, ice });
  b.g = rows.map((s, r) => [...s].map((k, c) => b.cell(+k, sp[`${r},${c}`] || '')));
  return b;
};
const quiet = ['01234501', '23450123', '45012345', '01234501', '23450123', '45012345', '01234501', '23450123'];
const put = (rows, r, c, v) => rows.map((s, i) => (i === r ? s.slice(0, c) + v + s.slice(c + v.length) : s));

test('a new board has no matches and has moves', () => {
  for (let s = 0; s < 200; s++) {
    const b = new Board({ seed: s });
    assert.equal(b.groups().length, 0);
    assert.ok(b.moves().length > 0);
  }
});

test('same seed gives the same board', () => {
  assert.equal(new Board({ seed: 9 }).encode(), new Board({ seed: 9 }).encode());
});

test('a swap that matches nothing is undone', () => {
  const b = setup(quiet), before = b.encode();
  const r = b.swap({ r: 0, c: 0 }, { r: 0, c: 1 });
  assert.equal(r.ok, false);
  assert.equal(b.encode(), before);
});

test('4 in a row forges a beam where the gem was dropped, 5 forges a prism', () => {
  let b = setup(put(put(quiet, 7, 0, '55055'), 6, 2, '5'));
  let r = b.swap({ r: 6, c: 2 }, { r: 7, c: 2 });
  assert.deepEqual(r.steps[1].made.map((m) => [m.r, m.c, m.sp]), [[7, 2, 'p']]);
  b = setup(put(put(quiet, 7, 0, '5505'), 6, 2, '5'));
  r = b.swap({ r: 6, c: 2 }, { r: 7, c: 2 });
  assert.deepEqual(r.steps[1].made.map((m) => [m.r, m.c, m.sp]), [[7, 2, 'h']]);
});

test('an L forges a nova', () => {
  let rows = put(quiet, 7, 3, '55');
  rows = put(rows, 7, 2, '0'); rows = put(rows, 6, 2, '5'); rows = put(rows, 5, 2, '5');
  rows = put(rows, 7, 1, '5'); rows = put(rows, 4, 2, '1');
  const b = setup(rows);
  // Row 7: _ 5 [0] 5 5, column 2 above: 5 5. Dropping a 5 in needs one from the side.
  b.flip({ r: 7, c: 1 }, { r: 7, c: 2 });
  const g = b.groups();
  assert.equal(g.length, 1);
  assert.equal(b.forge(g[0]).sp, 'n');
});

test('beams chain into each other', () => {
  const b = setup(quiet, { '3,3': 'h', '3,6': 'v' });
  b.combo = 0;
  const s = b.detonate(new Map([[3 * N + 3, { d: 0 }]]));
  assert.equal(s.cells.length, 15);
  assert.deepEqual(s.fx.map((f) => f.type), ['row', 'col']);
});

test('prism fused with prism clears everything', () => {
  const b = setup(quiet, { '4,4': 'p', '4,5': 'p' });
  const r = b.swap({ r: 4, c: 4 }, { r: 4, c: 5 });
  assert.equal(r.steps[1].cells.length, 64);
});

test('thick ice cracks first and keeps its gem', () => {
  const ice = Array(8).fill('........'); ice[7] = '2.......';
  const b = setup(put(put(quiet, 7, 0, '550'), 6, 2, '5'), {}, ice);
  const r = b.swap({ r: 6, c: 2 }, { r: 7, c: 2 });
  assert.ok(!r.steps[1].cells.some((x) => x.r === 7 && x.c === 0));
  assert.equal(b.ice[7][0], 1);
});

test('every collect goal uses an element that is in play', async () => {
  const { LEVELS } = await import('../src/core/levels.js');
  assert.equal(LEVELS.length, 30);
  for (const l of LEVELS) for (const k of Object.keys(l.goals?.collect || {})) assert.ok(l.palette.includes(+k), `stage ${l.n}`);
});

test('frozen gems and cargo cannot be swapped', () => {
  const ice = Array(8).fill('........'); ice[4] = '....1...';
  const b = setup(quiet, { '2,2': 'c' }, ice);
  assert.equal(b.canSwap({ r: 4, c: 4 }, { r: 4, c: 5 }), false);
  assert.equal(b.canSwap({ r: 2, c: 2 }, { r: 2, c: 3 }), false);
});

test('random play keeps every invariant', () => {
  for (let s = 0; s < 120; s++) {
    const rnd = makeRng(s);
    const ice = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => (rnd() < 0.2 ? '12'[rnd.int(2)] : '.')).join(''));
    const b = new Board({ seed: s, palette: [0, 1, 2, 3, 4, 5].slice(s % 2), ice, cargo: { max: 2, big: s % 3 === 0 ? 1 : 0 } });
    for (let i = 0; i < 40; i++) {
      const before = b.score;
      let r;
      if (b.charge >= 55 && rnd() < 0.4) r = b.cast('tempest');
      else if (rnd() < 0.05) r = b.freeze(5);
      else { const m = pickMove(b, 0.5, rnd); assert.ok(m, `seed ${s}: no move`); r = b.swap(m.a, m.b); }
      assert.ok(r.ok);
      assert.ok(b.score >= before);
      assert.equal(b.groups().length, 0, 'board must be settled');
      assert.ok(b.moves().length > 0, `seed ${s}: must always have a move`);
      const ids = new Set();
      let big = 0, part = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const q = b.g[y][x];
        if (!q) { assert.ok(b.ice[y][x] === 0); continue; }
        assert.ok(!ids.has(q.id)); ids.add(q.id);
        if (q.sp === 'C') { big++; for (const [i2, j2] of [[0, 1], [1, 0], [1, 1]]) assert.equal(b.g[y + i2][x + j2].sp, 'x'); }
        if (q.sp === 'x') part++;
      }
      assert.equal(part, big * 3);
    }
  }
});

// The renderer only knows what the steps tell it, so replaying them must land on the real board.
test('replaying the steps reproduces the board', () => {
  for (let s = 0; s < 80; s++) {
    const rnd = makeRng(s + 500);
    const ice = Array.from({ length: 8 }, () => Array.from({ length: 8 }, () => (rnd() < 0.15 ? '12'[rnd.int(2)] : '.')).join(''));
    const b = new Board({ seed: s, palette: [1, 2, 3, 4, 5], ice, cargo: { max: 2, big: s % 2 } });
    let view = new Map(b.snapshot().filter((x) => x.sp !== 'x').map((x) => [x.id, { ...x }]));
    for (let i = 0; i < 30; i++) {
      const m = pickMove(b, 0.7, rnd);
      for (const st of b.swap(m.a, m.b).steps) {
        if (st.t === 'swap') { Object.assign(view.get(st.ida), st.b); Object.assign(view.get(st.idb), st.a); }
        if (st.t === 'morph') st.cells.forEach((c) => { view.get(c.id).sp = c.sp; });
        if (st.t === 'clear') { st.cells.forEach((c) => assert.ok(view.delete(c.id))); st.made.forEach((c) => view.set(c.id, { ...c })); }
        if (st.t === 'cargo') st.items.forEach((c) => assert.ok(view.delete(c.id)));
        if (st.t === 'fall') st.moves.forEach((q) => {
          if (q.born) view.set(q.id, { id: q.id, color: q.color, sp: q.sp });
          const [, r, c] = q.pts.at(-1);
          Object.assign(view.get(q.id), { r, c });
        });
        if (st.t === 'shuffle') view = new Map(st.snap.filter((x) => x.sp !== 'x').map((x) => [x.id, { ...x }]));
      }
      const real = b.snapshot().filter((x) => x.sp !== 'x').map((x) => `${x.id}:${x.r},${x.c}:${x.color}${x.sp}`).sort();
      const seen = [...view.values()].map((x) => `${x.id}:${x.r},${x.c}:${x.color}${x.sp}`).sort();
      assert.deepEqual(seen, real);
    }
  }
});
