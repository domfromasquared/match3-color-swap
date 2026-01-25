// server/server.js
// Serves the static game files and hosts a WebSocket server for 1v1 rooms.

import http from "http";
import path from "path";
import express from "express";
import { WebSocketServer } from "ws";

const PORT = process.env.PORT || 3000;

// Serve static files from repo root
const app = express();
const rootDir = path.resolve(process.cwd()); // repo root (Render runs from root)
app.use(express.static(rootDir, { extensions: ["html"] }));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

// -------------------- In-memory room state --------------------
// MVP uses memory. Good for early version. If you later want persistence, add Redis.
const rooms = new Map(); // code -> room object
const socketToPlayer = new Map(); // ws -> { playerId, code }

const CODE_LEN = 6;
const START_COUNTDOWN_MS = 3000;
const MIN_DUR = 30;
const MAX_DUR = 180;

function now() { return Date.now(); }

function randomCode(len = CODE_LEN) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < len; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

function normalizeCode(s) {
  return String(s || "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
}

function sanitizeName(s) {
  const raw = String(s || "").trim().slice(0, 16);
  const cleaned = raw.replace(/[^\w\s.-]/g, "").trim();
  return cleaned || "Player";
}

function clampInt(n, min, max, fallback) {
  const x = Number(n);
  if (!Number.isFinite(x)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(x)));
}

function newRoom(code, hostPlayerId, hostName, durationSec) {
  const t = now();
  return {
    code,
    createdAt: t,
    updatedAt: t,
    players: [
      {
        id: hostPlayerId,
        name: hostName,
        joinedAt: t,
        lastSeenAt: t,
        ready: false,
        score: 0,
        finalScore: null,
      }
    ],
    round: {
      index: 1,
      state: "lobby",          // lobby | running | finished
      durationSec,
      startAt: null,
      endAt: null,
    },
    history: [],
    timers: { finishTimeout: null },
  };
}

function getRoom(code) {
  return rooms.get(code) || null;
}

function setUpdated(room) {
  room.updatedAt = now();
}

function broadcastRoom(room) {
  const payload = JSON.stringify({ type: "state", room: safeRoom(room), serverNow: now() });
  for (const client of wss.clients) {
    if (client.readyState !== 1) continue;
    const info = socketToPlayer.get(client);
    if (info?.code === room.code) client.send(payload);
  }
}

function send(ws, obj) {
  if (ws.readyState === 1) ws.send(JSON.stringify(obj));
}

function safeRoom(room) {
  // Strip timers before sending to clients
  const { timers, ...rest } = room;
  return rest;
}

function leaveRoom(ws) {
  const info = socketToPlayer.get(ws);
  if (!info) return;

  const { code, playerId } = info;
  socketToPlayer.delete(ws);

  const room = getRoom(code);
  if (!room) return;

  room.players = room.players.filter(p => p.id !== playerId);
  setUpdated(room);

  // If room empty, clean it up
  if (room.players.length === 0) {
    if (room.timers?.finishTimeout) clearTimeout(room.timers.finishTimeout);
    rooms.delete(code);
    return;
  }

  // If someone leaves mid-round, end round and mark finished
  if (room.round.state === "running") {
    room.round.state = "finished";
    setUpdated(room);
  }

  broadcastRoom(room);
}

function maybeStartRound(room) {
  if (room.round.state !== "lobby") return;
  if (room.players.length !== 2) return;
  if (!room.players.every(p => p.ready)) return;

  const t = now();
  const startAt = t + START_COUNTDOWN_MS;
  const endAt = startAt + room.round.durationSec * 1000;

  // reset per-round values
  for (const p of room.players) {
    p.score = 0;
    p.finalScore = null;
  }

  room.round.state = "running";
  room.round.startAt = startAt;
  room.round.endAt = endAt;
  setUpdated(room);

  // schedule finish
  if (room.timers?.finishTimeout) clearTimeout(room.timers.finishTimeout);
  room.timers.finishTimeout = setTimeout(() => {
    const r = getRoom(room.code);
    if (!r) return;
    if (r.round.state !== "running") return;
    r.round.state = "finished";
    setUpdated(r);
    broadcastRoom(r);
  }, Math.max(0, endAt - now() + 20));

  broadcastRoom(room);
}

function finalizeIfBoth(room) {
  if (room.players.length !== 2) return;

  const [a, b] = room.players;
  if (a.finalScore == null || b.finalScore == null) return;
  if (!room.round.startAt || !room.round.endAt) return;

  let winnerId = "tie";
  if (a.finalScore > b.finalScore) winnerId = a.id;
  if (b.finalScore > a.finalScore) winnerId = b.id;

  room.history.push({
    round: room.round.index,
    startAt: room.round.startAt,
    endAt: room.round.endAt,
    scores: { [a.id]: a.finalScore, [b.id]: b.finalScore },
    winnerId,
  });

  // reset readiness for next lobby
  for (const p of room.players) p.ready = false;

  setUpdated(room);
}

// -------------------- WebSocket handling --------------------
wss.on("connection", (ws) => {
  send(ws, { type: "hello", serverNow: now() });

  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(String(raw || "")); }
    catch { return send(ws, { type: "error", error: "Bad JSON" }); }

    const type = msg?.type;

    // Common fields
    const playerId = String(msg?.playerId || "").trim();
    const playerName = sanitizeName(msg?.playerName);

    if (!playerId) return send(ws, { type: "error", error: "Missing playerId" });

    if (type === "create") {
      const durationSec = clampInt(msg?.durationSec, MIN_DUR, MAX_DUR, 90);

      // unique code
      let code = "";
      for (let i = 0; i < 20; i++) {
        const c = randomCode(CODE_LEN);
        if (!rooms.has(c)) { code = c; break; }
      }
      if (!code) return send(ws, { type: "error", error: "Could not create room. Try again." });

      const room = newRoom(code, playerId, playerName, durationSec);
      rooms.set(code, room);
      socketToPlayer.set(ws, { code, playerId });

      send(ws, { type: "created", room: safeRoom(room), serverNow: now() });
      broadcastRoom(room);
      return;
    }

    if (type === "join") {
      const code = normalizeCode(msg?.code);
      if (!code) return send(ws, { type: "error", error: "Missing code" });

      const room = getRoom(code);
      if (!room) return send(ws, { type: "error", error: "Room not found" });

      // If already in room, update name
      const existing = room.players.find(p => p.id === playerId);
      if (existing) {
        existing.name = playerName;
        existing.lastSeenAt = now();
        setUpdated(room);
        socketToPlayer.set(ws, { code, playerId });
        send(ws, { type: "joined", room: safeRoom(room), serverNow: now() });
        broadcastRoom(room);
        return;
      }

      if (room.players.length >= 2) return send(ws, { type: "error", error: "Room is full" });

      room.players.push({
        id: playerId,
        name: playerName,
        joinedAt: now(),
        lastSeenAt: now(),
        ready: false,
        score: 0,
        finalScore: null,
      });

      setUpdated(room);
      socketToPlayer.set(ws, { code, playerId });

      send(ws, { type: "joined", room: safeRoom(room), serverNow: now() });
      broadcastRoom(room);
      return;
    }

    // Remaining actions require room membership
    const info = socketToPlayer.get(ws);
    const code = normalizeCode(msg?.code || info?.code);
    if (!code) return send(ws, { type: "error", error: "No room code" });

    const room = getRoom(code);
    if (!room) return send(ws, { type: "error", error: "Room not found" });

    // Ensure ws is associated with this room
    socketToPlayer.set(ws, { code, playerId });

    const me = room.players.find(p => p.id === playerId);
    if (!me) return send(ws, { type: "error", error: "You are not in this room" });

    me.lastSeenAt = now();

    if (type === "ready") {
      me.ready = !!msg?.ready;
      setUpdated(room);
      maybeStartRound(room);
      broadcastRoom(room);
      return;
    }

    if (type === "score") {
      // only while running and before endAt
      if (room.round.state !== "running") return;
      if (room.round.endAt && now() >= room.round.endAt) {
        room.round.state = "finished";
        setUpdated(room);
        broadcastRoom(room);
        return;
      }
      const sc = Number(msg?.score);
      if (!Number.isFinite(sc) || sc < 0) return;
      me.score = Math.floor(sc);
      setUpdated(room);
      broadcastRoom(room);
      return;
    }

    if (type === "final") {
      const sc = Number(msg?.finalScore);
      if (!Number.isFinite(sc) || sc < 0) return;

      // if time is over, mark finished
      if (room.round.state === "running" && room.round.endAt && now() >= room.round.endAt) {
        room.round.state = "finished";
      }
      if (room.round.state !== "finished") return send(ws, { type: "error", error: "Round not finished yet" });

      me.finalScore = Math.floor(sc);
      me.score = me.finalScore;
      setUpdated(room);
      finalizeIfBoth(room);
      broadcastRoom(room);
      return;
    }

    if (type === "rematch") {
      if (room.round.state === "running") return send(ws, { type: "error", error: "Round is still running" });

      room.round.index += 1;
      room.round.state = "lobby";
      room.round.startAt = null;
      room.round.endAt = null;

      for (const p of room.players) {
        p.ready = false;
        p.score = 0;
        p.finalScore = null;
        p.lastSeenAt = now();
      }

      setUpdated(room);
      broadcastRoom(room);
      return;
    }

    if (type === "ping") {
      return send(ws, { type: "pong", serverNow: now() });
    }

    send(ws, { type: "error", error: "Unknown message type" });
  });

  ws.on("close", () => leaveRoom(ws));
  ws.on("error", () => leaveRoom(ws));
});

server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
