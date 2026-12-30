// The 3D theatre: owns every mesh and plays back the steps produced by the rules engine.
import * as T from '../../vendor/three.min.js';
import { quadVert, iceFrag, auraFrag, trayFrag, skyFrag, finalShader } from './shaders.js';
import { GemFactory, ELEMENT, roundedRect } from './gems.js';
import { Fx, Particles, DOT, LEAF, STAR, SMOKE } from './fx.js';
import { fallTime } from '../core/ai.js';

const C = (h) => new T.Color(h);
const R = (a, b) => a + Math.random() * (b - a);
const X = (c) => c - 3.5, Y = (r) => 3.5 - r;

const REALM_LOOK = [
  { acc: 0xff6a3d, deep: 0x3a1220, zen: 0x12040f, mid: 0x4a1020, hor: 0xe8571a, fog: 0x4a1418, sun: 0xffa04a, sunP: [0.28, 0.12, 1.4], jag: 0.75, stars: 0.4, rays: 0.7, water: 0, air: 'ember' },
  { acc: 0x38b6ff, deep: 0x0c2747, zen: 0x020c22, mid: 0x0a4a78, hor: 0x57d0d8, fog: 0x0b3a5c, sun: 0xbff4ff, sunP: [-0.3, 0.2, 1], jag: 0.1, stars: 0.9, rays: 0.4, water: 1, air: 'bubble' },
  { acc: 0x8fe03a, deep: 0x12331f, zen: 0x04140f, mid: 0x0f4a34, hor: 0xb7d65a, fog: 0x0f3a26, sun: 0xeaff9a, sunP: [0.2, 0.25, 1], jag: 0.32, stars: 0.2, rays: 1, water: 0, air: 'leaf' },
  { acc: 0xffd257, deep: 0x232a52, zen: 0x060818, mid: 0x27306a, hor: 0x9a86c8, fog: 0x232a58, sun: 0xfff0b0, sunP: [-0.18, 0.3, 0.7], jag: 1, stars: 0.6, rays: 0.5, water: 0, air: 'rain' },
  { acc: 0xc45cff, deep: 0x2a1250, zen: 0x050212, mid: 0x2e0f5c, hor: 0xd04a9a, fog: 0x2a1050, sun: 0xff9af0, sunP: [0.05, 0.27, 2.4], jag: 1, stars: 1, rays: 0.35, water: 0.7, air: 'mote' },
];

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.r = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.r.toneMapping = T.NoToneMapping;
    this.r.outputColorSpace = T.LinearSRGBColorSpace; // the final pass does the encoding
    this.scene = new T.Scene();
    this.cam = new T.PerspectiveCamera(28, 1, 1, 100);
    this.cam.position.z = 26;
    this.time = 0; this.scale = 1; this.trauma = 0; this.waits = [];
    this.par = new T.Vector2(); this.parT = new T.Vector2();
    this.gems = new Map(); this.ice = new Map(); this.dying = [];
    this.motion = 1;
    this.quality = 'high';
    this.slowUntil = 0;
    this.listeners = {};
    this.board = new T.Group(); this.board.visible = false;
    this.hero = new T.Group();
    this.scene.add(this.board, this.hero);
    this.frame = [];
  }
  on(name, fn) { this.listeners[name] = fn; }
  emit(name, ...a) { this.listeners[name]?.(...a); }

  async load(onProgress) {
    const loader = new T.TextureLoader();
    let done = 0;
    const list = [...ELEMENT.map((e) => `assets/sprites/gems/${e.id}.png`), 'assets/sprites/specials/color_bomb.png', 'assets/sprites/cargo/cargo.png'];
    const tex = await Promise.all(list.map(async (u) => {
      const t = await loader.loadAsync(u);
      t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4;
      onProgress?.(++done / list.length);
      return t;
    }));
    this.tex = { gems: tex.slice(0, 6), prism: tex[6], cargo: tex[7] };
    this.factory = new GemFactory(this.tex);
    this.build();
  }

  build() {
    // backdrop, drawn at low resolution and upscaled: soft clouds don't need every pixel
    this.skyU = { uTime: { value: 0 }, uAspect: { value: 1 }, uPar: { value: this.par }, uBeat: { value: 0 }, uJag: { value: 0 }, uStars: { value: 0 }, uRays: { value: 0 }, uWater: { value: 0 }, uZen: { value: C(0) }, uMid: { value: C(0) }, uHor: { value: C(0) }, uFog: { value: C(0) }, uSun: { value: C(0) }, uSunP: { value: new T.Vector3() } };
    this.skyScene = new T.Scene();
    this.flat = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const sky = new T.Mesh(new T.PlaneGeometry(2, 2), new T.ShaderMaterial({ uniforms: this.skyU, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: skyFrag, depthTest: false }));
    sky.frustumCulled = false;
    this.skyScene.add(sky);
    this.skyRT = new T.WebGLRenderTarget(16, 16, { type: T.HalfFloatType });
    this.scene.background = this.skyRT.texture;

    const pm = new T.PMREMGenerator(this.r);
    this.scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.03).texture;
    this.scene.environmentIntensity = 0.22;
    const key = new T.DirectionalLight(0xffffff, 0.9); key.position.set(-6, 9, 12);
    this.rim = new T.DirectionalLight(0xffffff, 2.2); this.rim.position.set(8, -4, 5);
    this.scene.add(key, this.rim);

    this.air = new Particles(120, -5); this.scene.add(this.air.mesh); this.airT = 0;

    // tray and frame
    this.rip = Array.from({ length: 4 }, () => new T.Vector4());
    this.trayU = { uTime: this.factory.shared.uTime, uCargo: { value: 0 }, uFlash: { value: 0 }, uAcc: { value: C(0) }, uDeep: { value: C(0) }, uRip: { value: this.rip } };
    const tray = new T.Mesh(new T.PlaneGeometry(8.7, 8.7), new T.ShaderMaterial({ uniforms: this.trayU, vertexShader: quadVert, fragmentShader: trayFrag, transparent: true }));
    tray.position.z = -0.5; tray.renderOrder = -2;
    const shape = roundedRect(9.2, 9.2, 0.62); shape.holes.push(roundedRect(8.58, 8.58, 0.38, T.Path));
    this.metal = new T.MeshStandardMaterial({ color: 0x34303f, metalness: 0.9, roughness: 0.36 });
    const frame = new T.Mesh(new T.ExtrudeGeometry(shape, { depth: 0.3, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.1, bevelSegments: 3, curveSegments: 10 }), this.metal);
    frame.position.z = -0.55;
    this.board.add(tray, frame);
    this.studs = [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => { const s = new T.Group(); s.position.set(x * 4.36, y * 4.36, -0.08); s.scale.setScalar(0.62); this.board.add(s); return s; });

    const plaque = new T.Shape(); // cargo slab
    plaque.copy(roundedRect(0.9, 0.9, 0.12));
    this.slabGeo = new T.ExtrudeGeometry(plaque, { depth: 0.2, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.04, bevelSegments: 2 });
    this.slabMat = new T.MeshStandardMaterial({ color: 0x6b7484, metalness: 0.8, roughness: 0.4 });
    this.faceMat = new T.MeshStandardMaterial({ map: this.tex.cargo, transparent: true, metalness: 0.55, roughness: 0.38, emissive: 0xffc46a, emissiveMap: this.tex.cargo, emissiveIntensity: 0.25 });
    this.plane = new T.PlaneGeometry(1, 1);

    this.fx = new Fx(this.board);
    this.reticle = this.aura(5, 0xffffff); this.reticle.visible = false; this.board.add(this.reticle);
    this.hints = [0, 1].map(() => { const h = this.aura(5, 0xfff0b0); h.visible = false; this.board.add(h); return h; });

    // title scene: the six elements circling a prism
    this.heroGems = ELEMENT.map((_, i) => { const g = this.factory.make(i); this.hero.add(g); return g; });
    this.heroPrism = this.factory.make(0, 'p'); this.heroPrism.scale.setScalar(2.5);
    const hal = this.aura(4, 0xffffff); hal.scale.setScalar(5); hal.position.z = -1; this.heroHalo = hal;
    this.hero.add(this.heroPrism, hal);

    // post
    const rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 });
    this.comp = new T.EffectComposer(this.r, rt);
    this.comp.addPass(new T.RenderPass(this.scene, this.cam));
    this.bloom = new T.UnrealBloomPass(new T.Vector2(4, 4), 0.2, 0.45, 1.05);
    this.comp.addPass(this.bloom);
    this.wave = Array.from({ length: 6 }, () => new T.Vector4(0, 0, 0, 0));
    this.final = new T.ShaderPass(finalShader);
    this.fu = this.final.uniforms;
    this.fu.uWave.value = this.wave; this.fu.uFlash.value = new T.Vector4();
    this.comp.addPass(this.final);
    this.setRealm(0, true);
    this.ray = new T.Raycaster();
  }

  aura(kind, col) {
    const m = new T.Mesh(this.plane ?? new T.PlaneGeometry(1, 1), new T.ShaderMaterial({ vertexShader: quadVert, fragmentShader: auraFrag, transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { uKind: { value: kind }, uCol: { value: C(col) }, uTime: this.factory.shared.uTime, uA: { value: 1 } } }));
    m.renderOrder = 5;
    return m;
  }

  setRealm(i, now = false) {
    const k = REALM_LOOK[i];
    this.realm = i; this.look = k;
    this.skyTo = { uJag: k.jag, uStars: k.stars, uRays: k.rays, uWater: k.water, uZen: C(k.zen), uMid: C(k.mid), uHor: C(k.hor), uFog: C(k.fog), uSun: C(k.sun), uSunP: new T.Vector3(...k.sunP) };
    if (now) for (const n in this.skyTo) { const v = this.skyTo[n]; if (typeof v === 'number') this.skyU[n].value = v; else this.skyU[n].value.copy(v); }
    this.trayU.uAcc.value.set(k.acc); this.trayU.uDeep.value.set(k.deep);
    this.factory.shared.uEnv.value.set(k.acc);
    this.rim.color.set(k.acc);
    this.metal.color.set(k.deep).lerp(C(0x6a6478), 0.4);
    const el = [5, 1, 2, 3, 0][i];
    this.studs.forEach((s) => { s.children.forEach((g) => g.material.dispose()); s.clear(); s.add(this.factory.make(el)); });
    this.air.p.length = 0;
  }

  // ---------- layout ----------
  resize(w, h, dpr) {
    this.w = w; this.h = h;
    this.r.setPixelRatio(dpr); this.r.setSize(w, h, false);
    this.comp.setPixelRatio(dpr); this.comp.setSize(w, h);
    this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const s = Math.min(1, 760 / Math.max(w, h));
    this.skyRT.setSize(Math.round(w * s), Math.round(h * s));
    this.skyU.uAspect.value = this.fu.uAspect.value = w / h;
    this.ppu = h / (2 * this.cam.position.z * Math.tan((this.cam.fov * Math.PI) / 360));
  }
  /** Fits a group to a rectangle of the page, so CSS stays in charge of layout. */
  fit(group, rect, units) {
    const s = Math.min(rect.width, rect.height) / (units * this.ppu);
    group.userData.home = new T.Vector3((rect.left + rect.width / 2 - this.w / 2) / this.ppu, -(rect.top + rect.height / 2 - this.h / 2) / this.ppu, 0);
    group.userData.size = s;
    group.position.copy(group.userData.home); group.scale.setScalar(s);
  }
  screenOf(r, c) {
    const v = new T.Vector3(X(c), Y(r), 0.3).applyMatrix4(this.board.matrixWorld).project(this.cam);
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }
  /** Page point -> board coordinates (fractional). */
  pick(px, py) {
    this.ray.setFromCamera(new T.Vector2((px / this.w) * 2 - 1, -(py / this.h) * 2 + 1), this.cam);
    const inv = this.board.matrixWorld.clone().invert(), o = this.ray.ray.origin.clone().applyMatrix4(inv), d = this.ray.ray.direction.clone().transformDirection(inv);
    const t = -o.z / d.z, x = o.x + d.x * t + 4, y = 4 - (o.y + d.y * t);
    return { x, y, r: Math.floor(y), c: Math.floor(x), in: x >= 0 && y >= 0 && x < 8 && y < 8 };
  }

  // ---------- pieces ----------
  spawn(x) {
    if (x.sp === 'x') return null;
    const big = x.sp === 'C', cargo = big || x.sp === 'c';
    let mesh;
    if (cargo) {
      mesh = new T.Group();
      const slab = new T.Mesh(this.slabGeo, this.slabMat); slab.position.z = -0.14;
      const face = new T.Mesh(this.plane, this.faceMat); face.position.z = 0.11; face.scale.setScalar(1.02);
      mesh.add(slab, face);
    } else mesh = this.factory.make(x.color, x.sp);
    const g = { id: x.id, color: x.color, sp: x.sp, mesh, r: x.r, c: x.c, off: big ? 0.5 : 0, big, cargo, size: big ? 2.06 : 1, s: 1, sv: 0, vx: 0, vy: 0, seed: Math.random() * 9, sq: 0, sqv: 0, dx: 0, dy: 0, white: 0 };
    g.x = X(x.c) + g.off; g.y = Y(x.r) - g.off;
    this.board.add(mesh);
    this.gems.set(x.id, g);
    this.halo(g);
    return g;
  }
  halo(g) {
    if (g.aura) { this.board.remove(g.aura); g.aura.material.dispose(); g.aura = null; }
    const k = { h: 1, v: 2, n: 3, p: 4 }[g.sp];
    if (!k) return;
    g.aura = this.aura(k, ELEMENT[g.color].mid);
    g.aura.scale.setScalar(k > 3 ? 1.55 : 1.3);
    this.board.add(g.aura);
  }
  retype(id, sp) {
    const g = this.gems.get(id);
    if (!g) return;
    g.sp = sp; this.factory.dress(g.mesh, g.color, sp); this.halo(g);
    g.white = 1; g.s = 1.5;
    this.fx.pop(g.x, g.y, g.color, 0.5);
  }
  kill(g) {
    this.gems.delete(g.id);
    if (g.aura) { this.board.remove(g.aura); g.aura.material.dispose(); }
    this.board.remove(g.mesh);
    if (!g.cargo) g.mesh.material.dispose();
  }
  setIce(r, c, level, born = true) {
    const k = r * 8 + c;
    let m = this.ice.get(k);
    if (!level) { if (m) { this.board.remove(m); m.material.dispose(); this.ice.delete(k); } return; }
    if (!m) {
      m = new T.Mesh(this.plane, new T.ShaderMaterial({ vertexShader: quadVert, fragmentShader: iceFrag, transparent: true, depthWrite: false, uniforms: { uLevel: { value: level }, uSeed: { value: Math.random() * 40 }, uGrow: { value: born ? 0 : 1 }, uTime: this.factory.shared.uTime } }));
      m.position.set(X(c), Y(r), 0.42); m.renderOrder = 8;
      this.board.add(m); this.ice.set(k, m);
    }
    m.material.uniforms.uLevel.value = level;
  }

  /** Deals a fresh board. The gems rain in from above. */
  deal(snap, cargo) {
    this.clear();
    for (const x of snap) {
      const g = this.spawn(x);
      if (g) { const d = (7 - x.r) * 0.05 + x.c * 0.03; g.y += 11; g.path = [[d, x.r - 11, x.c], [d + 0.4, x.r, x.c]]; g.pt = 0; }
      if (x.ice) this.setIce(x.r, x.c, x.ice, true);
    }
    this.trayU.uCargo.value = cargo ? 1 : 0;
    return this.wait(0.95);
  }
  clear() {
    [...this.gems.values()].forEach((g) => this.kill(g));
    this.ice.forEach((m, k) => this.setIce(Math.floor(k / 8), k % 8, 0));
    this.select(null); this.hint(null);
  }

  // ---------- time ----------
  wait(s) { return new Promise((ok) => this.waits.push({ t: s, ok })); }
  after(s, fn) { this.waits.push({ t: s, ok: fn }); }
  shake(a) { this.trauma = Math.min(1, this.trauma + a * this.motion); }
  slow(sec) { if (this.motion > 0.5) this.slowUntil = Math.max(this.slowUntil, sec); }
  flash(hex, a) { const c = C(hex), k = this.motion > 0.5 ? 1 : 0.3; this.fu.uFlash.value.set(c.r, c.g, c.b, a * k); }
  ring(r, c, power = 1) {
    const p = this.screenOf(r, c);
    if (this.motion > 0.5) { const w = this.wave.reduce((m, x) => (x.w < m.w ? x : m)); w.set(p.x / this.w, 1 - p.y / this.h, 0.01, power); }
    const q = this.rip.reduce((m, x) => (x.w < m.w ? x : m)); q.set(X(c), Y(r), 0, Math.min(1.6, power));
  }

  // ---------- playback ----------
  async play(steps) {
    for (const s of steps) {
      this.emit('step', s);
      await this[`do_${s.t}`]?.(s);
      if (this.cancelled) return;
    }
  }
  async do_deny(s) {
    const g = [...this.gems.values()].find((q) => q.r === s.a.r && q.c === s.a.c);
    if (g) { g.dx = g.dy = 0; g.vx = (s.b.c - s.a.c) * 5; g.vy = -(s.b.r - s.a.r) * 5; }
    if (s.frozen) for (const p of [s.a, s.b]) { const m = this.ice.get(p.r * 8 + p.c); if (m) m.userData.kick = 1; }
    await this.wait(0.16);
  }
  async do_swap(s) {
    const a = this.gems.get(s.ida), b = this.gems.get(s.idb);
    const put = (g, p) => { g.x += g.dx; g.y += g.dy; g.dx = g.dy = 0; g.r = p.r; g.c = p.c; };
    put(a, s.b); put(b, s.a); a.lift = 1;
    await this.wait(s.ok ? 0.15 : 0.13);
    if (!s.ok) { put(a, s.a); put(b, s.b); this.emit('reject'); await this.wait(0.15); }
    a.lift = 0;
  }
  async do_morph(s) {
    if (s.charge != null) this.emit('charge', s.charge);
    const step = Math.min(0.05, 0.6 / s.cells.length);
    s.cells.forEach((p, i) => {
      if (s.from) this.fx.bolt(X(s.from.c), Y(s.from.r), X(p.c), Y(p.r), p.color, i * step);
      this.after(i * step + 0.05, () => { this.retype(p.id, p.sp); this.emit('morph', i); });
    });
    this.shake(0.2);
    await this.wait(s.cells.length * step + 0.3);
  }
  async do_clear(s) {
    const big = s.cells.length;
    // forged gems pull their parents in
    for (const m of s.made) for (const f of m.from) this.fx.gather(X(f.c), Y(f.r), X(m.c), Y(m.r), m.color);
    const madeAt = new Map(s.made.map((m) => [m.r * 8 + m.c, m]));
    for (const f of s.fx) this.after(f.d, () => this.boom(f));
    let last = 0;
    s.cells.forEach((p, i) => {
      const g = this.gems.get(p.id);
      if (!g) return;
      const d = p.d + (s.fx.length ? 0 : 0.05);
      last = Math.max(last, d);
      const host = s.made.find((m) => m.from.some((f) => f.r === p.r && f.c === p.c));
      if (host && !madeAt.has(p.r * 8 + p.c)) { g.r = host.r; g.c = host.c; g.sTo = 0.3; }
      g.swell = 1;
      this.after(d, () => {
        if (!this.gems.has(g.id)) return;
        this.kill(g);
        if (!host) this.fx.pop(X(p.c), Y(p.r), p.color, s.fx.length ? 1.25 : 1);
        this.emit('pop', p, i, s);
      });
    });
    s.ice.forEach((p) => this.after(p.d + 0.04, () => { this.setIce(p.r, p.c, p.left); this.fx.ice(X(p.c), Y(p.r)); this.emit('ice', p); }));
    this.after(last + 0.04, () => s.made.forEach((m) => {
      const g = this.spawn(m);
      g.s = 0.2; g.white = 1; g.sv = 9;
      this.fx.pop(g.x, g.y, m.color, 1.1);
      this.ring(m.r, m.c, 0.8);
      this.emit('forge', m);
    }));
    if (s.combo >= 3) this.shake(0.12 + s.combo * 0.03);
    if (s.name) { this.slow(0.16); this.ab = 1; }
    if (big > 20) { this.shake(0.5); this.ab = 1.6; }
    await this.wait(last + 0.17 + (s.made.length ? 0.1 : 0));
  }
  boom(f) {
    const x = X(f.c), y = Y(f.r);
    this.emit('boom', f);
    if (f.type === 'row' || f.type === 'col') { this.fx.beam(f.type === 'row' ? 0 : x, f.type === 'row' ? y : 0, f.type === 'col', f.color); this.shake(0.22); this.ring(f.r, f.c, 0.5); this.trayU.uFlash.value = 0.6; }
    if (f.type === 'nova' || f.type === 'bignova') {
      const k = f.type === 'nova' ? 1 : 1.9;
      this.ring(f.r, f.c, 1.4 * k); this.shake(0.34 * k); this.trayU.uFlash.value = 1; this.ab = k;
      for (let i = 0; i < 2 * k; i++) this.fx.pop(x + R(-0.5, 0.5) * k, y + R(-0.5, 0.5) * k, f.color, 1.7 * k);
    }
    if (f.type === 'prism') { f.to.forEach((t) => this.fx.bolt(x, y, X(t.c), Y(t.r), f.color, t.d - f.d)); this.ring(f.r, f.c, 1.2); this.shake(0.4); this.flash(ELEMENT[f.color].mid, 0.16); this.ab = 1.4; }
    if (f.type === 'bolt') { this.fx.bolt(x + R(-2, 2), 6.5, x, y, 3); this.shake(0.1); this.flash(0xfff2c0, 0.09); }
    if (f.type === 'cataclysm') { this.ring(f.r, f.c, 3); this.after(0.12, () => this.ring(f.r, f.c, 2.4)); this.shake(1); this.flash(0xffffff, 0.6); this.ab = 3; this.slow(0.45); }
  }
  async do_fall(s) {
    let end = 0;
    for (const m of s.moves) {
      let g = this.gems.get(m.id);
      if (!g) {
        g = this.spawn({ id: m.id, color: m.color, sp: m.sp, r: 0, c: m.c0 });
        g.y = Y(-1); g.s = 0.35; g.hide = fallTime(m.pts[0][0] - 1);
      }
      g.path = [[fallTime(m.pts[0][0] - 1), m.r0, m.c0], ...m.pts.map(([t, r, c]) => [fallTime(t), r, c])];
      g.pt = 0;
      [, g.r, g.c] = g.path.at(-1);
      end = Math.max(end, g.path.at(-1)[0]);
    }
    await this.wait(end + 0.07);
  }
  async do_cargo(s) {
    for (const i of s.items) {
      const g = this.gems.get(i.id);
      const x = g.x, y = g.y;
      g.r += 1.6; g.sTo = 0.6;
      this.after(0.16, () => { this.kill(g); this.fx.gold(x, y - 0.6, i.big); this.ring(i.r, i.c, i.big ? 2 : 1.2); });
    }
    this.shake(0.4); this.flash(0xffc65a, 0.18); this.trayU.uFlash.value = 1.4;
    await this.wait(0.34);
  }
  async do_frost(s) {
    s.cells.forEach((p, i) => this.after(i * 0.07, () => { this.setIce(p.r, p.c, 1, true); this.fx.ice(X(p.c), Y(p.r), 0.7); }));
    this.frostT = 1; this.shake(0.4);
    await this.wait(0.5);
  }
  async do_shuffle(s) {
    const keep = new Set(s.snap.map((x) => x.id));
    this.gems.forEach((g) => { if (!g.cargo) { g.tr = g.r; g.tc = g.c; g.r = 3.5; g.c = 3.5; g.sTo = 0.5; } });
    await this.wait(0.4);
    this.gems.forEach((g) => { if (!keep.has(g.id)) this.kill(g); });
    for (const x of s.snap) {
      let g = this.gems.get(x.id);
      if (g && !g.cargo && g.color !== x.color) { const { x: gx, y: gy } = g; this.kill(g); g = this.spawn(x); g.x = gx; g.y = gy; }
      if (g) { g.r = x.r; g.c = x.c; g.sTo = 1; }
    }
    const frozen = new Set(s.snap.filter((x) => x.ice).map((x) => x.r * 8 + x.c));
    [...this.ice.keys()].forEach((k) => { if (!frozen.has(k)) this.setIce(Math.floor(k / 8), k % 8, 0); });
    await this.wait(0.42);
  }

  // ---------- pointers and hints ----------
  at(r, c) { for (const g of this.gems.values()) if (g.r === r && g.c === c) return g; return null; }
  select(p, col = 0xffffff) {
    this.reticle.visible = !!p;
    if (p) { this.reticle.position.set(X(p.c), Y(p.r), 0.5); this.reticle.material.uniforms.uCol.value.set(col); }
    this.sel = p;
  }
  hint(m) {
    this.hints.forEach((h, i) => { h.visible = !!m; if (m) { const p = i ? m.b : m.a; h.position.set(X(p.c), Y(p.r), 0.5); } });
    this.hintMove = m;
  }
  /** Gem follows the finger while its neighbour gives way. */
  drag(a, b, dx, dy) {
    this.gems.forEach((g) => { g.dx = g.dy = 0; g.held = false; });
    const g = a && this.at(a.r, a.c);
    if (!g) return;
    g.held = true; g.dx = dx; g.dy = dy;
    const n = b && this.at(b.r, b.c);
    if (n && !n.cargo) { n.dx = -dx; n.dy = -dy; }
  }

  // ---------- frame ----------
  update(real) {
    let dt = Math.min(real, 0.05);
    this.meter(real);
    if (this.slowUntil > 0) { this.slowUntil -= dt; dt *= 0.35; }
    dt *= this.scale;
    this.time += dt;
    const t = this.time;
    this.factory.shared.uTime.value = t;
    const due = this.waits; this.waits = [];
    for (const w of due) { w.t -= dt; if (w.t <= 0) w.ok(); else this.waits.push(w); }

    const k = (r) => 1 - Math.exp(-r * dt);
    this.par.lerp(this.parT, k(4));
    for (const n in this.skyTo) { const v = this.skyTo[n], u = this.skyU[n]; if (typeof v === 'number') u.value += (v - u.value) * k(1.6); else u.value.lerp(v, k(1.6)); }
    this.skyU.uTime.value = t;
    this.trayU.uFlash.value *= 1 - k(5);
    this.fu.uFlash.value.w *= 1 - k(7);
    this.ab = (this.ab || 0) * (1 - k(4.5)); this.fu.uAb.value = this.ab * this.motion;
    this.frostT = Math.max(0, (this.frostT || 0) - dt * 0.5); this.fu.uFrost.value = Math.max(this.frostT, 0);
    this.fu.uTime.value = t % 100;
    for (const w of this.wave) if (w.w > 0) { w.z += dt * 0.95; w.w *= 1 - k(3.4); if (w.z > 1.4 || w.w < 0.02) w.w = 0; }
    for (const w of this.rip) if (w.w > 0) { w.z += dt * 11; w.w *= 1 - k(2.6); if (w.w < 0.02) w.w = 0; }

    if (this.board.visible) this.updateBoard(dt, t, k);
    if (this.hero.visible) this.updateHero(t);
    this.updateAir(dt);
    this.fx.update(dt);

    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    const s = this.trauma ** 2 * 0.42, z = t * 31;
    this.cam.position.x = Math.sin(z * 1.3) * s + this.par.x * 0.35 * this.motion; this.cam.position.y = Math.cos(z * 1.7) * s + this.par.y * 0.25 * this.motion; this.cam.rotation.z = Math.sin(z) * s * 0.03;
    this.cam.lookAt(this.cam.position.x * 0.55, this.cam.position.y * 0.55, 0);

    this.r.setRenderTarget(this.skyRT); this.r.render(this.skyScene, this.flat); this.r.setRenderTarget(null);
    this.comp.render(dt);
  }

  updateBoard(dt, t, k) {
    const b = this.board;
    b.rotation.set(-this.par.y * 0.035 * this.motion, this.par.x * 0.05 * this.motion, 0);
    this.faceMat.emissiveIntensity = 0.25 + 0.14 * Math.sin(t * 2.4);
    this.studs.forEach((s, i) => { s.rotation.set(Math.sin(t * 0.8 + i) * 0.3, Math.cos(t * 0.7 + i) * 0.4, 0); });
    this.ice.forEach((m) => {
      const u = m.material.uniforms.uGrow; if (u.value < 1) u.value = Math.min(1, u.value + dt * 2.6);
      const q = m.userData.kick || 0; m.userData.kick = Math.max(0, q - dt * 4); m.scale.setScalar(1 + q * 0.1 * Math.abs(Math.sin(q * 12)));
    });
    this.reticle.scale.setScalar(1.06 * (this.aimSize || 1));
    for (const g of this.gems.values()) {
      let r = g.r, c = g.c;
      if (g.path) {
        g.pt += dt;
        const p = g.path, last = p[p.length - 1];
        g.r = last[1]; g.c = last[2];
        let i = 0;
        while (i < p.length && p[i][0] <= g.pt) i++;
        if (i >= p.length) {
          r = last[1]; c = last[2];
          if (Math.abs(g.y - (Y(r) - g.off)) < 0.12) { g.path = null; g.sqv = -Math.min(7, 2.4 + Math.abs(g.vy) * 0.22); this.emit('land', g); }
        } else {
          const A = p[Math.max(0, i - 1)], B = p[i];
          const f = i ? (g.pt - A[0]) / Math.max(1e-3, B[0] - A[0]) : 0;
          r = A[1] + (B[1] - A[1]) * f; c = A[2] + (B[2] - A[2]) * f;
        }
      }
      if (g.hide > 0 && (g.hide -= dt) > 0) { g.mesh.visible = false; if (g.aura) g.aura.visible = false; continue; }
      g.mesh.visible = true; if (g.aura) g.aura.visible = true;
      const step = Math.min(dt, 1 / 60), n = Math.ceil(dt / step);
      const tx = X(c) + g.off, ty = Y(r) - g.off;
      const st = g.path ? 1500 : 620, dm = g.path ? 76 : 40;
      for (let i = 0; i < n; i++) {
        const h = dt / n;
        g.vx += ((tx - g.x) * st - g.vx * dm) * h; g.vy += ((ty - g.y) * st - g.vy * dm) * h;
        g.x += g.vx * h; g.y += g.vy * h;
        g.sqv += (-g.sq * 520 - g.sqv * 17) * h; g.sq += g.sqv * h;
        const sT = (g.sTo ?? 1) * (g.held || g.lift ? 1.13 : 1) * (g.swell ? 1.08 : 1);
        g.sv += ((sT - g.s) * 420 - g.sv * 24) * h; g.s += g.sv * h;
      }
      const m = g.mesh, hov = this.sel && this.sel.r === g.r && this.sel.c === g.c;
      const hinting = this.hintMove && [this.hintMove.a, this.hintMove.b].some((p) => p.r === g.r && p.c === g.c);
      m.position.set(g.x + g.dx, g.y + g.dy, g.held || g.lift ? 0.55 : 0.02);
      const s = Math.max(0.01, g.s) * g.size;
      m.scale.set(s * (1 - g.sq * 0.8), s * (1 + g.sq), s);
      if (g.cargo) { m.rotation.set(0, 0, 0); continue; }
      const idle = 0.1 * this.motion;
      m.rotation.set(Math.sin(t * 1.1 + g.seed) * idle - g.vy * 0.012 + (hov ? Math.sin(t * 5) * 0.25 : 0), Math.cos(t * 0.9 + g.seed * 2) * idle + g.vx * 0.03 + (hov ? Math.cos(t * 5) * 0.3 : 0), hinting ? Math.sin(t * 12) * 0.09 : 0);
      if (g.sp === 'p') m.rotation.set(t * 0.7 + g.seed, t * 0.9, 0);
      g.white = Math.max(0, g.white - dt * 3.2);
      const u = m.material.uniforms;
      u.uWhite.value = Math.max(g.white, g.swell ? 0.4 : 0); u.uGlow.value += ((hov || g.held ? 0.45 : hinting ? 0.3 + 0.25 * Math.sin(t * 8) : 0) - u.uGlow.value) * k(14);
      if (g.aura) { g.aura.position.set(g.x + g.dx, g.y + g.dy, g.sp === 'p' || g.sp === 'n' ? -0.28 : 0.36); }
    }
  }

  updateHero(t) {
    const spin = t * 0.22;
    this.heroGems.forEach((g, i) => {
      const a = spin + (i / 6) * Math.PI * 2;
      g.position.set(Math.cos(a) * 2.75, Math.sin(a) * 2.75 + Math.sin(t * 1.2 + i) * 0.1, Math.sin(a * 2) * 0.4);
      g.scale.setScalar(1.75);
      g.rotation.set(Math.sin(t * 0.8 + i) * 0.45, Math.cos(t * 0.7 + i * 2) * 0.55, Math.sin(t * 0.5 + i) * 0.12);
    });
    this.heroPrism.rotation.set(t * 0.4, t * 0.55, 0);
    this.hero.rotation.set(-this.par.y * 0.18, this.par.x * 0.25, 0);
  }

  updateAir(dt) {
    this.airT -= dt;
    const w = this.w / this.ppu / 2 + 1, h = this.h / this.ppu / 2 + 1, a = this.look.air;
    if (this.airT > 0 || this.quality === 'low') { this.air.update(dt); return; }
    this.airT = a === 'rain' ? 0.03 : 0.16;
    const c = C(this.look.sun), base = { x: R(-w, w), z: -2, r: c.r, gg: c.g, b: c.b, drag: 0, fadeIn: 1 };
    if (a === 'ember') this.air.add({ ...base, y: -h, vx: R(-0.5, 0.5), vy: R(0.7, 2), r: 1.6, gg: 0.55, b: 0.15, life: R(4, 8), w: R(0.05, 0.13), h: R(0.05, 0.13), swirl: R(-0.3, 0.3), a: 0.9 });
    if (a === 'bubble') this.air.add({ ...base, y: -h, vx: R(-0.2, 0.2), vy: R(0.4, 1), life: R(6, 11), w: R(0.06, 0.2), h: R(0.06, 0.2), swirl: R(-0.2, 0.2), a: 0.4 });
    if (a === 'leaf') this.air.add({ ...base, y: R(-h, h), kind: Math.random() < 0.4 ? LEAF : DOT, vx: R(-0.6, 0.6), vy: R(-0.4, 0.3), life: R(3, 7), w: R(0.07, 0.17), h: R(0.07, 0.13), rot: R(0, 6), vr: R(-1, 1), swirl: R(-0.9, 0.9), a: 0.7 });
    if (a === 'rain') { this.air.add({ ...base, y: h, x: R(-w, w * 1.3), vx: -2.2, vy: -15, life: 1.2, w: 0.025, h: 0.6, rot: -0.14, a: 0.22, fadeIn: 0 }); if (Math.random() < 0.004) this.flash(0xb8c4ff, 0.2); }
    if (a === 'mote') this.air.add({ ...base, y: R(-h, h), kind: STAR, vx: R(-0.15, 0.15), vy: R(0.05, 0.3), life: R(3, 6), w: R(0.12, 0.34), h: R(0.12, 0.34), a: 0.55 });
    this.air.update(dt);
  }

  /** Steps render quality down if the machine can't hold a smooth frame rate. */
  meter(dt) {
    if (dt > 0.25 || this.fixedQuality) return;
    this.frame.push(dt);
    if (this.frame.length < 90) return;
    const avg = this.frame.reduce((a, b) => a + b) / this.frame.length;
    this.frame.length = 0;
    if (avg > 0.024) this.emit('slowFrames');
  }
  setQuality(q) {
    this.quality = q;
    this.bloom.enabled = q !== 'low';
    this.fx.density = q === 'low' ? 0.45 : q === 'medium' ? 0.75 : 1;
  }
}
