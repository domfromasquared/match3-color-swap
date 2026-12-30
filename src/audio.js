// All sound is synthesised: no audio files. Effects are tuned to the music's current scale,
// so cascades climb in key instead of clashing with the score.
const hz = (n) => 440 * 2 ** ((n - 69) / 12);
const REALM = [
  { root: 45, scale: [0, 2, 3, 5, 7, 8, 11], bpm: 100, chords: [0, 5, 3, 4], arp: 'triangle' },
  { root: 48, scale: [0, 2, 4, 6, 7, 9, 11], bpm: 84, chords: [0, 1, 4, 2], arp: 'sine' },
  { root: 43, scale: [0, 2, 3, 5, 7, 9, 10], bpm: 92, chords: [0, 3, 6, 4], arp: 'triangle' },
  { root: 41, scale: [0, 2, 3, 5, 7, 8, 10], bpm: 112, chords: [0, 5, 6, 3], arp: 'square' },
  { root: 44, scale: [0, 1, 3, 5, 7, 8, 10], bpm: 96, chords: [0, 1, 5, 0], arp: 'sine' },
];

export class Audio {
  constructor() { this.vol = { music: 0.6, sfx: 0.8 }; this.realm = 0; this.heat = 0; this.last = {}; }

  /** Browsers only allow sound after a click or key press. */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const x = (this.ctx = new Ctx());
    const comp = x.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.connect(x.destination);
    this.sfx = x.createGain(); this.music = x.createGain();
    const len = x.sampleRate * 2.4, ir = x.createBuffer(2, len, x.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2; }
    this.verb = x.createConvolver(); this.verb.buffer = ir;
    const wet = x.createGain(); wet.gain.value = 0.32; this.verb.connect(wet); wet.connect(comp);
    this.sfx.connect(comp); this.music.connect(comp); this.sfx.connect(this.verb);
    const mv = x.createGain(); mv.gain.value = 0.6; this.music.connect(mv); mv.connect(this.verb);
    const nb = (this.noiseBuf = x.createBuffer(1, x.sampleRate, x.sampleRate)); const nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.setVolume(this.vol);
    this.next = x.currentTime + 0.1; this.beat = 0;
    this.timer = setInterval(() => this.schedule(), 60);
    document.addEventListener('visibilitychange', () => { document.hidden ? x.suspend() : x.resume(); });
  }
  setVolume(v) { Object.assign(this.vol, v); if (this.ctx) { this.sfx.gain.value = this.vol.sfx * 0.9; this.music.gain.value = this.vol.music * 0.5; } }
  setRealm(i) { this.realm = i; }
  deg(d, oct = 0) { const { root, scale } = REALM[this.realm]; const n = scale.length; return root + 12 * (oct + Math.floor(d / n)) + scale[((d % n) + n) % n]; }

  tone({ f, to, t = 0, a = 0.003, d = 0.2, type = 'sine', g = 0.2, out = this.sfx, pan = 0, cut }) {
    const x = this.ctx, s = Math.max(x.currentTime, t || x.currentTime), o = x.createOscillator(), v = x.createGain();
    o.type = type; o.frequency.setValueAtTime(f, s); if (to) o.frequency.exponentialRampToValueAtTime(to, s + d);
    v.gain.setValueAtTime(0.0001, s); v.gain.exponentialRampToValueAtTime(g, s + a); v.gain.exponentialRampToValueAtTime(0.0001, s + a + d);
    let n = o;
    if (cut) { const l = x.createBiquadFilter(); l.type = 'lowpass'; l.frequency.value = cut; n.connect(l); n = l; }
    n.connect(v); n = v;
    if (pan && x.createStereoPanner) { const p = x.createStereoPanner(); p.pan.value = pan; n.connect(p); n = p; }
    n.connect(out); o.start(s); o.stop(s + a + d + 0.05);
  }
  noise({ t = 0, d = 0.1, g = 0.2, type = 'bandpass', f = 3000, to, q = 1, out = this.sfx }) {
    const x = this.ctx, s = Math.max(x.currentTime, t || x.currentTime), b = x.createBufferSource(), l = x.createBiquadFilter(), v = x.createGain();
    b.buffer = this.noiseBuf; b.loop = true; l.type = type; l.Q.value = q; l.frequency.setValueAtTime(f, s); if (to) l.frequency.exponentialRampToValueAtTime(to, s + d);
    v.gain.setValueAtTime(g, s); v.gain.exponentialRampToValueAtTime(0.0001, s + d);
    b.connect(l); l.connect(v); v.connect(out); b.start(s, Math.random()); b.stop(s + d + 0.03);
  }
  /** Drops repeats that land within a few milliseconds of each other. */
  gate(k, ms) { const n = performance.now(); if (n - (this.last[k] || 0) < ms) return false; this.last[k] = n; return !!this.ctx && this.vol.sfx > 0; }

  play(name, a = {}) {
    if (!this.ctx || !this.gate(name, { pop: 22, land: 40, morph: 25, ice: 30, tick: 60 }[name] ?? 10)) return;
    const { tone, noise } = { tone: (o) => this.tone(o), noise: (o) => this.noise(o) };
    const n = this.ctx.currentTime, pan = a.c != null ? (a.c - 3.5) / 5 : 0;
    switch (name) {
      case 'pop': {
        const f = hz(this.deg((a.combo - 1) * 2 + (a.i % 4) * 2, 2));
        tone({ f, d: 0.45, g: 0.1, pan }); tone({ f: f * 2.76, d: 0.16, g: 0.035, pan }); tone({ f: f * 5.4, d: 0.07, g: 0.02, pan });
        noise({ d: 0.07, g: 0.07, f: 5200, q: 0.8 }); break;
      }
      case 'swap': noise({ d: 0.13, g: 0.09, f: 700, to: 2600, q: 1.4 }); break;
      case 'pick': tone({ f: hz(this.deg(4, 2)), d: 0.09, g: 0.06, type: 'triangle' }); break;
      case 'reject': tone({ f: 190, to: 120, d: 0.16, g: 0.14, type: 'triangle' }); tone({ f: 150, to: 95, t: n + 0.07, d: 0.16, g: 0.1, type: 'triangle' }); break;
      case 'land': tone({ f: 170 + Math.random() * 40, to: 80, d: 0.07, g: 0.07 }); noise({ d: 0.03, g: 0.03, f: 2400 }); break;
      case 'forge': [0, 2, 4, 7].forEach((k, i) => tone({ f: hz(this.deg(k, a.sp === 'p' ? 3 : 2)), t: n + i * 0.045, d: 0.5, g: 0.09, type: 'triangle' })); break;
      case 'morph': tone({ f: hz(this.deg(a.i || 0, 2)), d: 0.22, g: 0.07, type: 'triangle' }); break;
      case 'beam': noise({ d: 0.42, g: 0.3, f: 6500, to: 300, q: 0.7 }); tone({ f: 900, to: 90, d: 0.34, g: 0.12, type: 'sawtooth', cut: 2400 }); tone({ f: 120, to: 42, d: 0.35, g: 0.32 }); break;
      case 'nova': tone({ f: 150, to: 32, d: 0.6, g: 0.55 }); noise({ d: 0.55, g: 0.36, type: 'lowpass', f: 2800, to: 120, q: 0.5 }); break;
      case 'prism': [0, 2, 4, 6, 8, 10].forEach((k, i) => tone({ f: hz(this.deg(k, 3)), t: n + i * 0.035, d: 0.6, g: 0.06 })); noise({ d: 0.7, g: 0.13, type: 'highpass', f: 3000, to: 8000 }); break;
      case 'bolt': noise({ d: 0.2, g: 0.3, type: 'highpass', f: 1500 }); tone({ f: 1500, to: 70, d: 0.16, g: 0.12, type: 'sawtooth' }); break;
      case 'cataclysm': tone({ f: 90, to: 24, d: 1.7, g: 0.7 }); noise({ d: 1.6, g: 0.45, type: 'lowpass', f: 5000, to: 80 }); [0, 4, 7, 9].forEach((k) => tone({ f: hz(this.deg(k, 2)), t: n + 0.1, d: 1.8, g: 0.08, type: 'triangle' })); break;
      case 'ice': noise({ d: 0.12, g: 0.16, type: 'highpass', f: 4200 }); [2900, 3700, 4600].forEach((f, i) => tone({ f: f + Math.random() * 300, t: n + i * 0.018, d: 0.12, g: 0.04 })); break;
      case 'frost': noise({ d: 0.9, g: 0.2, type: 'bandpass', f: 800, to: 6000, q: 2 }); tone({ f: 320, to: 1400, d: 0.6, g: 0.05, type: 'triangle' }); break;
      case 'cargo': [0, 4, 7, 11, 14].forEach((k, i) => tone({ f: hz(this.deg(0, 2) + [0, 4, 7, 12, 16][i]), t: n + i * 0.06, d: 0.55, g: 0.11, type: 'triangle' })); tone({ f: 110, to: 50, d: 0.3, g: 0.3 }); break;
      case 'ui': tone({ f: hz(this.deg(2, 2)), d: 0.08, g: 0.06, type: 'triangle' }); noise({ d: 0.025, g: 0.04, f: 4000 }); break;
      case 'tick': tone({ f: a.go ? 1040 : 700, d: a.go ? 0.35 : 0.08, g: 0.1, type: 'square', cut: 1800 }); break;
      case 'ready': tone({ f: hz(this.deg(4, 3)), d: 0.3, g: 0.05 }); break;
      case 'star': [0, 4, 7].forEach((k) => tone({ f: hz(this.deg(0, 2) + k + 12 * (a.i > 1 ? 1 : 0) + a.i * 2), d: 0.6, g: 0.08, type: 'triangle' })); noise({ d: 0.1, g: 0.08, f: 6000 }); break;
      case 'win': [0, 4, 7, 12, 16, 19].forEach((k, i) => tone({ f: hz(this.deg(0, 2) + k), t: n + i * 0.09, d: 0.9, g: 0.1, type: 'triangle' })); break;
      case 'lose': [7, 3, 0, -5].forEach((k, i) => tone({ f: hz(this.deg(0, 1) + k), t: n + i * 0.17, d: 0.7, g: 0.12, type: 'triangle' })); break;
    }
  }

  schedule() {
    const x = this.ctx;
    if (x.state !== 'running') return;
    if (this.next < x.currentTime) this.next = x.currentTime + 0.05;
    while (this.next < x.currentTime + 0.2) {
      const R = REALM[this.realm], sp = 60 / R.bpm / 2, b = this.beat, bar = Math.floor(b / 16), ch = R.chords[bar % 4], t = this.next, out = this.music, h = this.heat;
      if (this.vol.music > 0) {
        if (b % 16 === 0) for (const [i, k] of [0, 2, 4, 6].entries()) for (const det of [-0.06, 0.06]) this.tone({ f: hz(this.deg(ch + k, i < 1 ? 0 : 1) + det), t, a: sp * 5, d: sp * 15, type: 'sawtooth', cut: 420 + h * 700, g: 0.035, out, pan: det * 9 });
        if (b % 8 === 0 || (h > 0.35 && b % 8 === 3) || (h > 0.6 && b % 8 === 6)) this.tone({ f: hz(this.deg(ch, -0) - 12), t, d: sp * 2.6, type: 'triangle', g: 0.2, out });
        const pat = [0, 2, 4, 7, 4, 2, 6, 4];
        if (b % 2 === 0 || h > 0.25) { const k = pat[(b + bar * 3) % 8]; if (h > 0.1 || (b * 7 + bar) % 5 < 3) this.tone({ f: hz(this.deg(ch + k, 2)), t, d: 0.34, type: R.arp, cut: 2600, g: R.arp === 'square' ? 0.022 : 0.05, out, pan: Math.sin(b * 1.7) * 0.6 }); }
        if (bar % 4 > 1 && b % 8 === 2) this.tone({ f: hz(this.deg(ch + [4, 6, 9, 7][(bar + (b >> 3)) % 4], 3)), t, a: 0.02, d: 1.3, g: 0.035, out });
        if (h > 0.2 && b % 4 === 0) this.tone({ f: 130, to: 42, t, d: 0.2, g: 0.28 * Math.min(1, h + 0.3), out });
        if (h > 0.4 && b % 8 === 4) this.noise({ t, d: 0.14, g: 0.09, f: 1900, q: 0.7, out });
        if (h > 0.3) this.noise({ t, d: 0.03, g: b % 2 ? 0.035 : 0.018, type: 'highpass', f: 8000, out });
      }
      this.next += sp; this.beat++;
    }
  }
}
