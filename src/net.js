// Online rooms. Keeps the socket alive, re-joins after a drop, and hands events to the game.
// Vercel and GitHub Pages only serve files, so copies hosted there use the Render server.
const REMOTE = /(\.vercel\.app|\.github\.io)$/.test(location.hostname) ? 'match3-color-swap.onrender.com' : null;
const HOST = REMOTE ?? location.host;
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const WAKE_MS = 75000; // a sleeping free server can take about a minute to answer

export class Net {
  constructor() {
    let id = localStorage.getItem('cs_playerId');
    if (!id) { id = crypto.randomUUID?.() ?? `p_${Math.random().toString(36).slice(2)}${Date.now()}`; localStorage.setItem('cs_playerId', id); }
    this.id = id; this.offset = 0; this.room = null; this.h = {};
  }
  on(name, fn) { this.h[name] = fn; }
  emit(name, ...a) { this.h[name]?.(...a); }
  now() { return Date.now() + this.offset; }
  get me() { return this.room?.players.find((p) => p.id === this.id); }
  get rival() { return this.room?.players.find((p) => p.id !== this.id); }

  /** Nudge a sleeping server while the player is still typing their name. */
  wake() { if (REMOTE) fetch(`https://${REMOTE}/`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {}); }

  open(first, since = Date.now()) {
    this.closed = false;
    clearTimeout(this.retry); clearTimeout(this.slow);
    const old = this.ws; this.ws = null; old?.close();
    if (!this.code) this.slow = setTimeout(() => this.emit('waking'), Math.max(0, since + 1200 - Date.now()));
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${HOST}/ws`));
    let opened = false;
    ws.onopen = () => { if (this.ws !== ws) return; opened = true; clearTimeout(this.slow); this.send(first); };
    ws.onmessage = (e) => {
      if (this.ws !== ws) return;
      const m = JSON.parse(e.data);
      if (m.serverNow) this.offset = m.serverNow - Date.now();
      if (m.type === 'joined' || m.type === 'state') { this.room = m.room; this.code = m.room.code; this.emit('room', m.room, m.type); }
      else if (m.type === 'error') { if (m.fatal) this.leave(true); this.emit('error', m.error, m.fatal); }
      else this.emit(m.type, m);
    };
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      if (!opened && !this.code) {
        if (!LOCAL && Date.now() - since < WAKE_MS) { this.retry = setTimeout(() => this.open(first, since), 2000); return; }
        this.closed = true; clearTimeout(this.slow);
        this.emit('error', LOCAL ? 'Online play needs the game server. Start it with “npm start”.' : 'The game server didn’t answer. Try again in a minute.', true); return;
      }
      this.emit('drop');
      this.retry = setTimeout(() => this.open({ type: 'join', code: this.code, playerId: this.id, playerName: this.name }), 900);
    };
  }
  create(name, objective) { this.name = name; this.code = null; this.open({ type: 'create', playerId: this.id, playerName: name, objective }); }
  join(name, code) { this.name = name; this.code = null; this.open({ type: 'join', code, playerId: this.id, playerName: name }); }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  leave(quiet) { this.closed = true; clearTimeout(this.retry); clearTimeout(this.slow); if (!quiet) this.send({ type: 'leave' }); this.ws?.close(); this.room = null; this.code = null; }
}
