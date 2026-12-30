// Online rooms. Keeps the socket alive, re-joins after a drop, and hands events to the game.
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

  open(first) {
    this.closed = false;
    clearTimeout(this.retry);
    const ws = (this.ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`));
    let opened = false;
    ws.onopen = () => { opened = true; this.send(first); };
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.serverNow) this.offset = m.serverNow - Date.now();
      if (m.type === 'joined' || m.type === 'state') { this.room = m.room; this.code = m.room.code; this.emit('room', m.room, m.type); }
      else if (m.type === 'error') { if (m.fatal) this.leave(true); this.emit('error', m.error, m.fatal); }
      else this.emit(m.type, m);
    };
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      if (!opened && !this.code) { this.closed = true; this.emit('error', 'Online play needs the game server. Start it with “npm start”.', true); return; }
      this.emit('drop');
      this.retry = setTimeout(() => this.open({ type: 'join', code: this.code, playerId: this.id, playerName: this.name }), 900);
    };
  }
  create(name, objective) { this.name = name; this.code = null; this.open({ type: 'create', playerId: this.id, playerName: name, objective }); }
  join(name, code) { this.name = name; this.code = null; this.open({ type: 'join', code, playerId: this.id, playerName: name }); }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  leave(quiet) { this.closed = true; clearTimeout(this.retry); if (!quiet) this.send({ type: 'leave' }); this.ws?.close(); this.room = null; this.code = null; }
}
