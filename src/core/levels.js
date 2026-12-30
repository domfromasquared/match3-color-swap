// Thirty stages across five realms. Every sixth stage is a duel with the realm's guardian.
// goals: score | collect {element: n} | ice (layers to break) | cargo (deliveries)
const A = 0, W = 1, G = 2, L = 3, E = 4, F = 5;

export const REALMS = [
  { id: 'ember', name: 'Cinder Reach', rival: 'Ashka', rivalTitle: 'Keeper of Coals', accent: '#ff6a3d' },
  { id: 'tide', name: 'Glass Tides', rival: 'Meridian', rivalTitle: 'The Still Water', accent: '#38b6ff' },
  { id: 'grove', name: 'Hollow Grove', rival: 'Thistle', rivalTitle: 'Root and Ruin', accent: '#8fe03a' },
  { id: 'storm', name: 'Stormspire', rival: 'Volt Regent', rivalTitle: 'Ruler of the Spire', accent: '#ffd257' },
  { id: 'void', name: 'The Violet Deep', rival: 'Nyx Umbra', rivalTitle: 'Last Light', accent: '#c45cff' },
];

const ice = {
  corners: ['11....11', '1......1', '........', '........', '........', '........', '1......1', '11....11'],
  cross: ['........', '...11...', '...11...', '.111111.', '.111111.', '...11...', '...11...', '........'],
  floor: ['........', '........', '........', '........', '........', '........', '11111111', '11111111'],
  ring: ['........', '.111111.', '.1....1.', '.1....1.', '.1....1.', '.1....1.', '.111111.', '........'],
  check: ['........', '........', '1.1.1.1.', '.1.1.1.1', '1.1.1.1.', '.1.1.1.1', '........', '........'],
  heart: ['........', '........', '..2222..', '..2112..', '..2112..', '..2222..', '........', '........'],
  slabs: ['........', '........', '22....22', '22....22', '........', '..2222..', '........', '........'],
  gate: ['........', '........', '........', '11.22.11', '11.22.11', '........', '........', '........'],
  deep: ['........', '........', '........', '........', '.222222.', '.222222.', '.111111.', '........'],
  vortex: ['........', '.22222..', '.2...2..', '.2.1.2..', '.2.1....', '.2.11111', '.2......', '.222222.'],
};
const count = (name) => ice[name].join('').split('').reduce((n, x) => n + (+x || 0), 0);

const raw = [
  // Cinder Reach
  { moves: 14, colors: 5, goals: { collect: { [F]: 18 } }, tip: 'Drag a gem onto its neighbour. Line up three of a kind to break them.' },
  { moves: 16, colors: 5, goals: { score: 2600 }, tip: 'Line up four for a Beam gem. It clears a whole row or column.' },
  { moves: 18, colors: 5, goals: { collect: { [F]: 24, [E]: 24 } }, tip: 'Make an L or a T for a Nova gem. It blasts everything around it.' },
  { moves: 20, colors: 5, ice: 'corners', goals: { ice: count('corners') }, tip: 'Frozen gems can’t be moved, but they still match. Match one to break its ice.' },
  { moves: 25, colors: 5, cargo: { max: 1, total: 2 }, goals: { cargo: 2 }, tip: 'Clear the gems under the cargo to drop it off the bottom of the board.' },
  { duel: 1, time: 75 },
  // Glass Tides
  { moves: 18, colors: 5, goals: { collect: { [W]: 34 } }, tip: 'Line up five for a Prism. Swap it with any gem to clear that element.' },
  { moves: 22, colors: 5, ice: 'floor', goals: { ice: count('floor') } },
  { moves: 20, colors: 5, goals: { score: 4600 }, tip: 'Swap two power gems into each other to fuse them.' },
  { moves: 24, colors: 5, ice: 'cross', goals: { ice: count('cross'), collect: { [W]: 28 } } },
  { moves: 24, colors: 5, cargo: { max: 1, total: 1, big: 1 }, goals: { cargo: 2 }, tip: 'Big cargo counts double, and needs two columns cleared under it.' },
  { duel: 2, time: 90 },
  // Hollow Grove
  { moves: 22, colors: 5, goals: { collect: { [G]: 32, [E]: 32 } } },
  { moves: 24, colors: 5, ice: 'ring', goals: { ice: count('ring') } },
  { moves: 30, colors: 5, cargo: { max: 2, total: 4 }, goals: { cargo: 4 } },
  { moves: 25, colors: 5, ice: 'heart', goals: { ice: count('heart') }, tip: 'Thick ice takes two hits.' },
  { moves: 24, colors: 5, goals: { score: 6000, collect: { [G]: 30 } } },
  { duel: 3, time: 90 },
  // Stormspire
  { moves: 25, colors: 6, goals: { collect: { [L]: 32, [W]: 28 } } },
  { moves: 26, colors: 5, ice: 'check', goals: { ice: count('check'), score: 5000 } },
  { moves: 34, colors: 5, ice: 'gate', cargo: { max: 2, total: 4 }, goals: { cargo: 4 } },
  { moves: 28, colors: 5, ice: 'slabs', goals: { ice: count('slabs') } },
  { moves: 28, colors: 6, goals: { score: 4800 } },
  { duel: 4, time: 100 },
  // The Violet Deep
  { moves: 28, colors: 6, goals: { collect: { [A]: 34, [F]: 30 } } },
  { moves: 30, colors: 5, ice: 'deep', goals: { ice: count('deep') } },
  { moves: 35, colors: 5, cargo: { max: 2, total: 5, big: 1 }, goals: { cargo: 6 } },
  { moves: 32, colors: 5, ice: 'vortex', goals: { ice: count('vortex'), collect: { [A]: 30 } } },
  { moves: 32, colors: 6, goals: { score: 5200, collect: { [A]: 30 } } },
  { duel: 5, time: 120 },
];

// Realm element first; five-element stages drop the last one.
const PALETTES = [[F, E, L, W, G, A], [W, A, G, L, F, E], [G, E, W, F, A, L], [L, W, A, F, G, E], [A, F, L, W, G, E]];

export const LEVELS = raw.map((l, i) => ({
  ...l,
  n: i + 1,
  realm: Math.floor(i / 6),
  palette: PALETTES[Math.floor(i / 6)].slice(0, l.colors ?? 6),
  iceMap: l.ice ? ice[l.ice] : null,
}));

/** Same objective check for the campaign, the HUD and the simulator. */
export function goalList(goals) {
  const out = [];
  if (goals.score) out.push({ kind: 'score', need: goals.score, get: (s) => s.score });
  for (const [k, n] of Object.entries(goals.collect || {})) out.push({ kind: 'gem', color: +k, need: n, get: (s) => s.stats.cleared[+k] });
  if (goals.ice) out.push({ kind: 'ice', need: goals.ice, get: (s) => s.stats.ice });
  if (goals.cargo) out.push({ kind: 'cargo', need: goals.cargo, get: (s) => s.stats.cargo });
  return out;
}
export const starsFor = (left, total) => (left >= total * 0.3 ? 3 : left >= total * 0.12 ? 2 : 1);
