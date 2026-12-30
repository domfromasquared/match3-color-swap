// Serves the game and hosts 1v1 rooms over WebSocket. Rooms live in memory.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';

const PORT = process.env.PORT || 3000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const app = express();
app.disable('x-powered-by');
for (const dir of ['assets', 'src', 'vendor']) app.use(`/${dir}`, express.static(path.join(root, dir)));
for (const [url, file] of [['/', 'index.html'], ['/index.html', 'index.html'], ['/style.css', 'style.css']]) {
  app.get(url, (_, res) => res.sendFile(path.join(root, file)));
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });

const rooms = new Map(); // code -> room
const seat = new Map(); // socket -> { code, id }

const COUNTDOWN = 3500;
const GRACE = 10000; // how long a dropped player may take to come back
const RACE_LIMIT = 600; // seconds; races have no visible clock but must end eventually
const OBJECTIVES = ['timed-score', 'score-race', 'timed-cargo'];

const int = (n, lo, hi, or) => (Number.isFinite(+n) ? Math.max(lo, Math.min(hi, Math.floor(+n))) : or);
const cleanCode = (s) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
const cleanName = (s) => String(s ?? '').replace(/[^\p{L}\p{N}\s._-]/gu, '').trim().slice(0, 16) || 'Player';
const newCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const send = (ws, obj) => { if (ws?.readyState === 1) ws.send(JSON.stringify(obj)); };
const fail = (ws, error, fatal = false) => send(ws, { type: 'error', error, fatal });

function cleanObjective(o) {
  return {
    type: OBJECTIVES.includes(o?.type) ? o.type : 'timed-score',
    durationSec: int(o?.durationSec, 30, 180, 90),
    targetScore: int(o?.targetScore, 500, 100000, 5000),
    targetCargo: int(o?.targetCargo, 1, 30, 5),
  };
}
const player = (id, name, ws) => ({ id, name, ws, ready: false, online: true, score: 0, cargo: 0, final: false, wins: 0, drop: null });

const view = (room) => ({
  code: room.code, objective: room.objective, round: room.round,
  players: room.players.map(({ ws, drop, ...p }) => p),
});
const tell = (room) => { for (const p of room.players) send(p.ws, { type: 'state', room: view(room), serverNow: Date.now() }); };

function finish(room, reason, winnerId) {
  if (room.round.state !== 'running') return;
  clearTimeout(room.timer);
  const [a, b] = room.players;
  const by = room.objective.type === 'timed-cargo' ? (p) => p.cargo * 1e7 + p.score : (p) => p.score;
  const winner = winnerId ?? (!b ? a.id : by(a) === by(b) ? null : by(a) > by(b) ? a.id : b.id);
  room.round = { ...room.round, state: 'finished', winner, reason };
  for (const p of room.players) { p.ready = false; if (p.id === winner) p.wins++; }
  tell(room);
}

function start(room) {
  if (room.round.state === 'running' || room.players.length !== 2 || !room.players.every((p) => p.ready && p.online)) return;
  const startAt = Date.now() + COUNTDOWN;
  const timed = room.objective.type === 'timed-score';
  const endAt = startAt + (timed ? room.objective.durationSec : RACE_LIMIT) * 1000;
  for (const p of room.players) Object.assign(p, { score: 0, cargo: 0, final: false });
  room.round = { index: room.round.index + 1, state: 'running', startAt, endAt, seed: Math.floor(Math.random() * 2 ** 32), winner: null, reason: null };
  clearTimeout(room.timer);
  // Clients report their final score at the bell; allow a moment for both to arrive.
  room.timer = setTimeout(() => finish(room, 'time'), endAt - Date.now() + 2500);
  tell(room);
}

function remove(room, id) {
  const p = room.players.find((q) => q.id === id);
  if (!p) return;
  clearTimeout(p.drop);
  if (p.ws) seat.delete(p.ws);
  room.players = room.players.filter((q) => q !== p);
  if (!room.players.length) { clearTimeout(room.timer); rooms.delete(room.code); return; }
  if (room.round.state === 'running') finish(room, 'left', room.players[0].id);
  else tell(room);
}

function sit(ws, room, id, name) {
  const old = seat.get(ws);
  if (old && old.code !== room.code) { const r = rooms.get(old.code); if (r) remove(r, old.id); }
  let p = room.players.find((q) => q.id === id);
  if (p) {
    clearTimeout(p.drop);
    if (p.ws && p.ws !== ws) seat.delete(p.ws);
    Object.assign(p, { ws, name, online: true });
  } else {
    if (room.players.length >= 2) return fail(ws, 'That room is full.', true);
    p = player(id, name, ws);
    room.players.push(p);
  }
  seat.set(ws, { code: room.code, id });
  send(ws, { type: 'joined', room: view(room), serverNow: Date.now() });
  tell(room);
}

wss.on('connection', (ws) => {
  ws.alive = true;
  let budget = 60;
  const refill = setInterval(() => { budget = Math.min(60, budget + 30); }, 1000);
  ws.on('pong', () => { ws.alive = true; });
  send(ws, { type: 'hello', serverNow: Date.now() });

  ws.on('message', (raw) => {
    if (--budget < 0) return;
    let m;
    try { m = JSON.parse(String(raw)); } catch { return fail(ws, 'Bad message.'); }
    if (!m || typeof m !== 'object') return fail(ws, 'Bad message.');

    if (m.type === 'create' || m.type === 'join') {
      const id = String(m.playerId ?? '').slice(0, 64), name = cleanName(m.playerName);
      if (!id) return fail(ws, 'Missing player id.');
      if (m.type === 'join') {
        const room = rooms.get(cleanCode(m.code));
        return room ? sit(ws, room, id, name) : fail(ws, 'No room with that code.', true);
      }
      let code; do code = newCode(); while (rooms.has(code));
      const room = { code, objective: cleanObjective(m.objective), players: [], round: { index: 0, state: 'lobby' }, timer: null };
      rooms.set(code, room);
      return sit(ws, room, id, name);
    }

    const s = seat.get(ws), room = s && rooms.get(s.code);
    if (!room) return fail(ws, 'You are not in a room.', true);
    const me = room.players.find((p) => p.id === s.id), other = room.players.find((p) => p.id !== s.id);
    const live = room.round.state === 'running' && Date.now() >= room.round.startAt;

    if (m.type === 'leave') return remove(room, me.id);
    if (m.type === 'ready') { me.ready = !!m.ready; tell(room); return start(room); }
    if (m.type === 'score' || m.type === 'final') {
      if (!live || me.final || m.round !== room.round.index) return;
      me.score = int(m.score, 0, 1e7, me.score);
      me.cargo = int(m.cargo, 0, 999, me.cargo);
      const board = typeof m.board === 'string' && /^[0-5A-Fpc-]{64}$/.test(m.board) ? m.board : null;
      send(other?.ws, { type: 'rival', score: me.score, cargo: me.cargo, board });
      const o = room.objective;
      if (o.type === 'score-race' && me.score >= o.targetScore) return finish(room, 'target', me.id);
      if (o.type === 'timed-cargo' && me.cargo >= o.targetCargo) return finish(room, 'target', me.id);
      if (m.type === 'final' && Date.now() >= room.round.endAt - 400) {
        me.final = true;
        if (room.players.every((p) => p.final)) finish(room, 'time');
      }
      return;
    }
    if (m.type === 'attack') {
      if (!live || Date.now() - (me.lastAttack || 0) < 2500) return;
      me.lastAttack = Date.now();
      return send(other?.ws, { type: 'attack', n: 5 });
    }
  });

  ws.on('close', () => {
    clearInterval(refill);
    const s = seat.get(ws), room = s && rooms.get(s.code);
    seat.delete(ws);
    const p = room?.players.find((q) => q.id === s.id);
    if (!p || p.ws !== ws) return;
    p.online = false; p.ws = null; p.ready = false;
    p.drop = setTimeout(() => remove(room, p.id), GRACE);
    tell(room);
  });
  ws.on('error', () => ws.close());
});

setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) ws.terminate(); else { ws.alive = false; ws.ping(); } } }, 20000).unref();

server.listen(PORT, () => console.log(`Color Swap Duel is running at http://localhost:${PORT}`));
