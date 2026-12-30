const KEY = 'cs_save_v2';
const base = {
  stars: {}, best: {}, duelWins: 0, seen: false,
  settings: { music: 0.6, sfx: 0.8, quality: 'auto', motion: !matchMedia('(prefers-reduced-motion: reduce)').matches, vibrate: true },
};
let data = structuredClone(base);
try {
  const s = JSON.parse(localStorage.getItem(KEY) || '{}');
  data = { ...data, ...s, settings: { ...base.settings, ...s.settings } };
} catch { /* unreadable save: start fresh */ }
export const save = {
  get: () => data,
  put(fn) { fn(data); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch { /* storage blocked: play on without saving */ } },
  get name() { return localStorage.getItem('cs_playerName') || ''; },
  set name(v) { localStorage.setItem('cs_playerName', v); },
  unlocked() { let n = 1; while (data.stars[n]) n++; return Math.min(n, 30); },
  total() { return Object.values(data.stars).reduce((a, b) => a + b, 0); },
};
