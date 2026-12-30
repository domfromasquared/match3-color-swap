import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import WebSocket from 'ws';

const PORT = 41000 + Math.floor(Math.random() * 2000);
const proc = spawn(process.execPath, ['server/server.js'], { env: { ...process.env, PORT }, stdio: 'pipe' });
await once(proc.stdout, 'data');
test.after(() => proc.kill());

const client = async (id) => {
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`), log = [];
  ws.on('message', (d) => log.push(JSON.parse(d)));
  await once(ws, 'open');
  const until = async (f) => { for (let i = 0; i < 300; i++) { const m = log.findLast(f); if (m) return m; await new Promise((r) => setTimeout(r, 20)); } throw new Error('timed out'); };
  return { ws, log, id, until, send: (o) => ws.send(JSON.stringify({ playerId: id, playerName: id, ...o })), state: (f) => until((m) => m.room && f(m.room)).then((m) => m.room) };
};
const pair = async (objective) => {
  const a = await client(`a${Math.random()}`), b = await client(`b${Math.random()}`);
  a.send({ type: 'create', objective });
  const { code } = await a.state(() => true);
  b.send({ type: 'join', code: code.toLowerCase() });
  await a.state((r) => r.players.length === 2);
  a.send({ type: 'ready', ready: true }); b.send({ type: 'ready', ready: true });
  const room = await a.state((r) => r.round.state === 'running');
  return { a, b, room };
};
const startOf = (room) => new Promise((r) => setTimeout(r, room.round.startAt - Date.now() + 60));

test('only game files are served', async () => {
  const get = async (p) => (await fetch(`http://localhost:${PORT}${p}`)).status;
  assert.equal(await get('/'), 200);
  assert.equal(await get('/src/main.js'), 200);
  assert.equal(await get('/server/server.js'), 404);
  assert.equal(await get('/package.json'), 404);
});

test('a race uses the creator’s goal, relays the board and attacks, and ends at the target', async () => {
  const { a, b, room } = await pair({ type: 'score-race', targetScore: 3000 });
  assert.equal(room.objective.targetScore, 3000);
  const seen = await b.state((r) => r.round.state === 'running');
  assert.equal(seen.round.seed, room.round.seed);
  await startOf(room);
  a.send({ type: 'score', round: 1, score: 900, cargo: 0, board: '0'.repeat(64) });
  assert.equal((await b.until((m) => m.type === 'rival')).board.length, 64);
  a.send({ type: 'attack' }); a.send({ type: 'attack' });
  await b.until((m) => m.type === 'attack');
  a.send({ type: 'score', round: 1, score: 3100, cargo: 0 });
  const end = await b.state((r) => r.round.state === 'finished');
  assert.equal(end.round.winner, a.id);
  assert.equal(b.log.filter((m) => m.type === 'attack').length, 1, 'attacks are rate limited');
  // both ask for another round: exactly one new round, no double count
  a.send({ type: 'ready', ready: true }); b.send({ type: 'ready', ready: true });
  assert.equal((await a.state((r) => r.round.state === 'running' && r.round.index > 1)).round.index, 2);
  a.ws.close(); b.ws.close();
});

test('leaving mid-round gives the other player the win', async () => {
  const { a, b, room } = await pair({ type: 'timed-score', durationSec: 60 });
  await startOf(room);
  b.send({ type: 'leave' });
  const end = await a.state((r) => r.round.state === 'finished');
  assert.deepEqual([end.round.winner, end.round.reason], [a.id, 'left']);
  a.ws.close(); b.ws.close();
});

test('a dropped player can come back to the same round', async () => {
  const { a, b, room } = await pair({ type: 'timed-score', durationSec: 60 });
  b.ws.close();
  await a.state((r) => r.players.some((p) => !p.online));
  const again = await client(b.id);
  again.send({ type: 'join', code: room.code });
  const r = await again.state(() => true);
  assert.equal(r.round.state, 'running');
  assert.equal(r.players.length, 2);
  a.ws.close(); again.ws.close();
});

test('bad input is refused', async () => {
  const c = await client('c');
  c.ws.send('nonsense'); c.send({ type: 'join', code: 'NOPE99' });
  await c.until((m) => m.error === 'No room with that code.');
  c.ws.close();
});
