import * as T from '../../vendor/three.min.js';
import { partVert, partFrag, quadVert, beamFrag } from './shaders.js';
import { ELEMENT } from './gems.js';

const R = (a, b) => a + Math.random() * (b - a);
export const DOT = 0, SHARD = 1, SMOKE = 2, STAR = 3, LEAF = 4;

export class Particles {
  constructor(max, order) {
    this.max = max; this.n = 0; this.p = [];
    const g = new T.InstancedBufferGeometry();
    const q = new T.PlaneGeometry(1, 1);
    g.index = q.index; g.attributes.position = q.attributes.position;
    const attr = (name, size) => { const a = new T.InstancedBufferAttribute(new Float32Array(max * size), size); a.setUsage(T.DynamicDrawUsage); g.setAttribute(name, a); return a; };
    this.pos = attr('iPos', 3); this.col = attr('iCol', 4); this.dat = attr('iDat', 4);
    g.instanceCount = 0;
    this.mesh = new T.Mesh(g, new T.ShaderMaterial({ vertexShader: partVert, fragmentShader: partFrag, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }
  add(o) {
    if (this.p.length >= this.max) return;
    this.p.push({ x: 0, y: 0, z: 0.6, vx: 0, vy: 0, g: 0, drag: 1.5, life: 1, t: 0, w: 0.1, h: 0.1, rot: 0, vr: 0, kind: DOT, a: 1, r: 1, gg: 1, b: 1, swirl: 0, grow: 0, ...o });
  }
  update(dt) {
    const { p } = this;
    let n = 0;
    for (let i = 0; i < p.length; i++) {
      const q = p[i];
      q.t += dt;
      if (q.t >= q.life) continue;
      if (q.t >= 0) {
        const k = Math.exp(-q.drag * dt);
        q.vx *= k; q.vy = q.vy * k - q.g * dt;
        if (q.swirl) { const c = Math.cos(q.swirl * dt), s = Math.sin(q.swirl * dt), vx = q.vx; q.vx = c * vx - s * q.vy; q.vy = s * vx + c * q.vy; }
        q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt;
      }
      p[n] = q;
      const f = q.t < 0 ? 0 : 1 - q.t / q.life, s = 1 + q.grow * (1 - f);
      this.pos.array.set([q.x, q.y, q.z], n * 3);
      this.col.array.set([q.r, q.gg, q.b, q.a * Math.min(1, f * 2.2) * Math.min(1, q.fadeIn ? q.t / q.fadeIn : 1)], n * 4);
      this.dat.array.set([q.w * s, q.h * s, q.rot, q.kind], n * 4);
      n++;
    }
    p.length = n;
    this.mesh.geometry.instanceCount = n;
    this.pos.needsUpdate = this.col.needsUpdate = this.dat.needsUpdate = true;
  }
}

const rgb = (hex, k = 1) => { const c = new T.Color(hex); return { r: c.r * k, gg: c.g * k, b: c.b * k }; };
const PAL = ELEMENT.map((e) => ({ mid: rgb(e.mid, 1.7), hot: rgb(e.hot, 1.5) }));

export class Fx {
  constructor(parent) {
    this.parts = new Particles(2600, 30);
    parent.add(this.parts.mesh);
    this.parent = parent;
    this.quads = [];
    this.geo = new T.PlaneGeometry(1, 1);
    this.density = 1;
  }

  /** Each element breaks in its own way. */
  pop(x, y, color, power = 1) {
    const { mid, hot } = PAL[color], add = (o) => this.parts.add({ x: x + R(-0.12, 0.12), y: y + R(-0.12, 0.12), ...o });
    const n = (k) => Math.round(k * this.density * (0.7 + power * 0.3));
    add({ x, y, ...hot, w: 1.5, h: 1.5, life: 0.2, a: 0.4 });
    for (let i = 0; i < n(7); i++) { // facets
      const a = R(0, 6.28), v = R(2, 6.5) * power, s = R(0.08, 0.21);
      add({ ...(i % 3 ? mid : hot), kind: SHARD, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 1.5, g: 13, drag: 0.8, life: R(0.45, 0.9), w: s * 1.5, h: s, rot: a, vr: R(-14, 14), a: 1.1 });
    }
    const many = n(8);
    for (let i = 0; i < many; i++) {
      const a = R(0, 6.28), v = R(0.6, 3.4) * power, c = Math.cos(a) * v, s = Math.sin(a) * v;
      if (color === 5) add({ ...(i % 2 ? hot : mid), vx: c * 0.7, vy: s * 0.4 + R(1, 3.5), g: -3, drag: 2.2, life: R(0.4, 1.1), w: R(0.05, 0.16), h: R(0.07, 0.22), swirl: R(-3, 3) });
      if (color === 1) add({ ...(i % 2 ? hot : mid), vx: c * 1.2, vy: s + 2.8, g: 11, drag: 0.4, life: R(0.5, 0.9), w: R(0.07, 0.15), h: R(0.07, 0.15) });
      if (color === 2) add({ ...(i % 2 ? hot : mid), kind: LEAF, vx: c, vy: s + 1, g: 1.6, drag: 2.4, life: R(0.8, 1.5), w: R(0.14, 0.26), h: R(0.1, 0.16), rot: a, vr: R(-7, 7), swirl: R(-4, 4) });
      if (color === 3) add({ ...(i % 2 ? hot : mid), kind: STAR, vx: c * 2.3, vy: s * 2.3, drag: 5, life: R(0.18, 0.5), w: R(0.2, 0.5), h: R(0.2, 0.5), rot: a });
      if (color === 4 && i < 6) add({ ...mid, kind: SHARD, vx: c * 0.9, vy: s + 2, g: 18, drag: 0.3, life: R(0.5, 0.9), w: R(0.1, 0.2), h: R(0.1, 0.2), rot: a, vr: R(-9, 9), a: 0.8 });
      if (color === 4 && i < 3) add({ ...mid, kind: SMOKE, vx: c * 0.4, vy: s * 0.4, life: 0.8, w: 0.6, h: 0.6, grow: 1.4, a: 0.35 });
      if (color === 0) add({ ...(i % 2 ? hot : mid), kind: i % 3 ? DOT : STAR, vx: c * 1.5, vy: s * 1.5, drag: 2, life: R(0.5, 1.1), w: R(0.08, 0.26), h: R(0.08, 0.26), swirl: 6 });
    }
  }
  ice(x, y, power = 1) {
    for (let i = 0; i < 13 * this.density * power; i++) {
      const a = R(0, 6.28), v = R(1.5, 5), s = R(0.07, 0.2);
      this.parts.add({ x: x + R(-0.3, 0.3), y: y + R(-0.3, 0.3), r: 0.75, gg: 1.1, b: 1.5, kind: SHARD, vx: Math.cos(a) * v, vy: Math.sin(a) * v + 1.5, g: 12, life: R(0.4, 0.8), w: s * 1.7, h: s, rot: a, vr: R(-10, 10) });
    }
    for (let i = 0; i < 3; i++) this.parts.add({ x, y, r: 0.5, gg: 0.75, b: 1, kind: SMOKE, vx: R(-0.6, 0.6), vy: R(-0.3, 0.6), life: 0.9, w: 0.9, h: 0.9, grow: 0.9, a: 0.3 });
  }
  gold(x, y, big) {
    for (let i = 0; i < (big ? 90 : 46) * this.density; i++) {
      const a = R(0.3, 2.84), v = R(3, big ? 12 : 9);
      this.parts.add({ x: x + R(-0.4, 0.4), y, r: 1.7, gg: R(0.9, 1.4), b: 0.35, kind: i % 3 ? SHARD : STAR, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 14, drag: 1, life: R(0.7, 1.5), w: R(0.1, 0.3), h: R(0.08, 0.22), rot: a, vr: R(-12, 12) });
    }
  }
  gather(x, y, tx, ty, color) {
    const { hot } = PAL[color];
    for (let i = 0; i < 4; i++) { const l = R(0.16, 0.26); this.parts.add({ ...hot, x: x + R(-0.2, 0.2), y: y + R(-0.2, 0.2), vx: (tx - x) / l, vy: (ty - y) / l, drag: 0, life: l, w: 0.16, h: 0.16 }); }
  }
  quad(kind, x, y, len, thick, rot, color, life, delay = 0) {
    const m = new T.Mesh(this.geo, new T.ShaderMaterial({
      vertexShader: quadVert, fragmentShader: beamFrag, transparent: true, depthWrite: false, depthTest: false, blending: T.AdditiveBlending,
      uniforms: { uKind: { value: kind }, uT: { value: 0 }, uSeed: { value: Math.random() * 90 }, uLen: { value: len }, uCol: { value: new T.Color(ELEMENT[color].mid).multiplyScalar(1.6) } },
    }));
    m.position.set(x, y, 0.7); m.scale.set(len, thick, 1); m.rotation.z = rot; m.renderOrder = 28; m.visible = false;
    this.parent.add(m);
    this.quads.push({ m, t: -delay, life });
  }
  beam(x, y, vertical, color, delay = 0) { this.quad(0, x, y, 17, 1.9, vertical ? Math.PI / 2 : 0, color, 0.5, delay); }
  bolt(x0, y0, x1, y1, color, delay = 0) { const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy); if (l > 0.1) this.quad(1, (x0 + x1) / 2, (y0 + y1) / 2, l, 1.5, Math.atan2(dy, dx), color, 0.42, delay); }

  update(dt) {
    this.parts.update(dt);
    this.quads = this.quads.filter((q) => {
      q.t += dt;
      q.m.visible = q.t >= 0;
      q.m.material.uniforms.uT.value = Math.max(0, q.t / q.life);
      if (q.t < q.life) return true;
      this.parent.remove(q.m); q.m.material.dispose();
      return false;
    });
  }
}
