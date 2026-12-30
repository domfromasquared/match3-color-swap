import * as T from '../../vendor/three.min.js';
import { gemVert, gemFrag } from './shaders.js';

const TAU = Math.PI * 2;

/** Polygon with each corner replaced by a short curve. */
function rounded(verts, amt, k = 2) {
  const out = [];
  verts.forEach((v, i) => {
    const a = verts[(i + verts.length - 1) % verts.length], b = verts[(i + 1) % verts.length];
    const p = [v[0] + (a[0] - v[0]) * amt, v[1] + (a[1] - v[1]) * amt];
    const q = [v[0] + (b[0] - v[0]) * amt, v[1] + (b[1] - v[1]) * amt];
    for (let j = 0; j <= k; j++) {
      const t = j / k, u = 1 - t;
      out.push([u * u * p[0] + 2 * u * t * v[0] + t * t * q[0], u * u * p[1] + 2 * u * t * v[1] + t * t * q[1]]);
    }
  });
  return out;
}
const ngon = (n, r, rot = 0) => Array.from({ length: n }, (_, i) => [Math.cos(rot + (i / n) * TAU) * r, Math.sin(rot + (i / n) * TAU) * r]);

// Every element has its own silhouette, so the board reads without relying on colour.
const OUTLINES = {
  arcane: () => rounded(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.29 : 0.52; const a = Math.PI / 2 + (i / 10) * TAU; return [Math.cos(a) * r, Math.sin(a) * r - 0.02]; }), 0.22, 1),
  water: () => Array.from({ length: 16 }, (_, i) => { const a = -Math.PI / 2 + (i / 16) * TAU; const up = Math.max(0, Math.sin(a)); return [Math.cos(a) * 0.375 * (1 - 0.42 * up ** 1.5), Math.sin(a) * (0.36 + 0.17 * up ** 3) - 0.08]; }),
  nature: () => ngon(6, 0.455, Math.PI / 6 + Math.PI / 6 * 0).flatMap((p, i, a) => [p, [(p[0] + a[(i + 1) % 6][0]) / 2, (p[1] + a[(i + 1) % 6][1]) / 2]]),
  lightning: () => rounded([[0, 0.51], [-0.4, 0], [0, -0.51], [0.4, 0]], 0.16, 2),
  earth: () => rounded([[-0.4, 0.4], [-0.4, -0.4], [0.4, -0.4], [0.4, 0.4]], 0.24, 2),
  fire: () => rounded([[0, 0.53], [-0.5, -0.36], [0.5, -0.36]], 0.2, 3),
};

/** Crown, table and pavilion with flat facets. aEdge holds distance to each real facet edge. */
function cut(outline) {
  const n = outline.length;
  const ring = (s, z, half) => outline.map((p, i) => {
    const q = outline[(i + 1) % n];
    const x = half ? (p[0] + q[0]) / 2 : p[0], y = half ? (p[1] + q[1]) / 2 : p[1];
    return [x * s, y * s, z];
  });
  const base = ring(1, -0.03), girdle = ring(1, 0.05), mid = ring(0.82, 0.17, true), table = ring(0.57, 0.235);
  const pos = [], nor = [], edge = [];
  const tri = (a, b, c, hide = [0, 0, 0]) => {
    const u = new T.Vector3().fromArray(b).sub(new T.Vector3().fromArray(a));
    const v = new T.Vector3().fromArray(c).sub(new T.Vector3().fromArray(a));
    const m = u.clone().cross(v), area = m.length(); m.normalize();
    const pts = [a, b, c].map((p) => new T.Vector3().fromArray(p));
    const h = [area / pts[1].distanceTo(pts[2]), area / pts[0].distanceTo(pts[2]), area / pts[0].distanceTo(pts[1])];
    pts.forEach((p, i) => {
      pos.push(p.x, p.y, p.z); nor.push(m.x, m.y, m.z);
      for (let j = 0; j < 3; j++) edge.push(hide[j] ? 9 : i === j ? h[j] : 0);
    });
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    tri(base[i], base[j], girdle[j]); tri(base[i], girdle[j], girdle[i]);
    tri(girdle[i], girdle[j], mid[i]);
    tri(girdle[j], mid[j], mid[i]);
    tri(mid[i], table[j], table[i]);
    tri(mid[i], mid[j], table[j]);
    tri(table[i], table[j], [0, 0, 0.235], [1, 1, 0]);
    tri(base[j], base[i], [0, 0, -0.32]);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setAttribute('aEdge', new T.Float32BufferAttribute(edge, 3));
  return g;
}

function sphere() {
  const g = new T.IcosahedronGeometry(0.44, 1);
  g.computeVertexNormals();
  const p = g.attributes.position, e = [];
  for (let i = 0; i < p.count; i += 3) {
    const v = [0, 1, 2].map((k) => new T.Vector3().fromBufferAttribute(p, i + k));
    const area = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).length();
    const h = [area / v[1].distanceTo(v[2]), area / v[0].distanceTo(v[2]), area / v[0].distanceTo(v[1])];
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) e.push(a === b ? h[a] : 0);
  }
  g.setAttribute('aEdge', new T.Float32BufferAttribute(e, 3));
  return g;
}

export const ELEMENT = [
  { id: 'arcane', name: 'Arcane', css: '#c45cff', deep: 0x26004a, mid: 0xa02bff, hot: 0xf0b8ff, facets: 5 },
  { id: 'water', name: 'Water', css: '#38b6ff', deep: 0x002a6b, mid: 0x0f9dff, hot: 0xa8f4ff, facets: 8 },
  { id: 'nature', name: 'Nature', css: '#8fe03a', deep: 0x06300a, mid: 0x3fbf12, hot: 0xe4ff8a, facets: 6 },
  { id: 'lightning', name: 'Lightning', css: '#ffd257', deep: 0x6b3c00, mid: 0xffb700, hot: 0xfff09a, facets: 4 },
  { id: 'earth', name: 'Earth', css: '#ff8a34', deep: 0x5a2000, mid: 0xff7a12, hot: 0xffcf8a, facets: 8 },
  { id: 'fire', name: 'Fire', css: '#ff4a4a', deep: 0x4a0010, mid: 0xf20d24, hot: 0xffa28a, facets: 6 },
];

export class GemFactory {
  constructor(tex) {
    this.geo = ELEMENT.map((e) => cut(OUTLINES[e.id]()));
    this.prismGeo = sphere();
    this.tex = tex;
    this.shared = { uTime: { value: 0 }, uEnv: { value: new T.Color(0xff6a3d) } };
  }
  make(color, sp = '') {
    const e = ELEMENT[color];
    const m = new T.ShaderMaterial({
      vertexShader: gemVert, fragmentShader: gemFrag, transparent: false,
      uniforms: {
        ...this.shared,
        uTex: { value: this.tex.gems[color] },
        uDeep: { value: new T.Color(e.deep) }, uMid: { value: new T.Color(e.mid) }, uHot: { value: new T.Color(e.hot) },
        uGlow: { value: 0 }, uSp: { value: 0 }, uSeed: { value: Math.random() }, uFacets: { value: e.facets },
        uWhite: { value: 0 }, uFade: { value: 1 }, uDim: { value: 1 },
      },
    });
    const mesh = new T.Mesh(this.geo[color], m);
    this.dress(mesh, color, sp);
    return mesh;
  }
  dress(mesh, color, sp) {
    const u = mesh.material.uniforms;
    u.uSp.value = { '': 0, h: 1, v: 2, n: 3, p: 4 }[sp] ?? 0;
    mesh.geometry = sp === 'p' ? this.prismGeo : this.geo[color];
    u.uTex.value = sp === 'p' ? this.tex.prism : this.tex.gems[color];
    if (sp === 'p') { u.uHot.value.set(0xffffff); u.uFacets.value = 9; }
  }
}

export function roundedRect(w, h, r, Cls = T.Shape) {
  const s = new Cls(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** Flat drawing of a gem's silhouette for menus and the HUD. */
export function gemIcon(color, cls = '') {
  const e = ELEMENT[color], o = OUTLINES[e.id]().map(([x, y]) => [50 + x * 88, 50 - y * 88]);
  const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
  const inner = o.map(([x, y]) => [50 + (x - 50) * 0.56, 50 + (y - 50) * 0.56]);
  const facets = o.map((p, i) => {
    const j = (i + 1) % o.length, a = Math.atan2(50 - (p[1] + o[j][1]) / 2, (p[0] + o[j][0]) / 2 - 50);
    const lit = 0.5 + 0.5 * Math.cos(a - 2.2);
    return `<polygon points="${[p, o[j], inner[j], inner[i]].map((q) => q.map((v) => v.toFixed(1)).join()).join(' ')}" fill="${lit > 0.5 ? hex(e.hot) : hex(e.deep)}" opacity="${(Math.abs(lit - 0.5) * 1.3).toFixed(2)}"/>`;
  }).join('');
  return `<svg class="gem ${cls}" viewBox="0 0 100 100" aria-hidden="true"><polygon points="${o.map((q) => q.map((v) => v.toFixed(1)).join()).join(' ')}" fill="${hex(e.mid)}"/>${facets}</svg>`;
}
