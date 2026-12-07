/**
 * Worlds and their round maps, shared by client (3D world, level select) and server (post titles, comments).
 * A world is a theme (look and feel) plus one map layout for each of its rounds: round 1 is played on
 * layouts[0], round 2 on layouts[1], and so on, so no two rounds look or play alike.
 * All coordinates are in map pixels: the island spans roughly x -20..820, y -20..560,
 * ducks can be placed within x 8..792, y 8..532. A path enters and leaves off an edge of the island.
 * After editing a layout, run:  node --experimental-strip-types tools/check-maps.mjs
 */

export type MapId =
  'pond-park' | 'frosty-fen' | 'desert-oasis' | 'moonlit-meadow';
export type TreeStyle = 'pine' | 'snowpine' | 'cactus';
export type Decor = 'picnic' | 'snowman' | 'palms' | 'lamps';
export type Pt = [number, number];

export type Theme = {
  sky: number;
  fog: [near: number, far: number];
  hemi: [sky: number, ground: number, intensity: number];
  sun: [color: number, intensity: number];
  grass: number;
  cliff: number;
  edge: number;
  road: number;
  water: number;
  ice?: boolean;
  lilies: boolean;
  rock: number;
  tree: TreeStyle;
  leaves: number;
  trunk: number;
  clouds: number | null; // cloud colour, or none
  extras: ('snow' | 'stars' | 'fireflies')[];
};

export type Pond = { x: number; y: number; rx: number; ry: number };

/** One round's map: where the geese walk and what the island looks like. */
export type Layout = {
  name: string;
  path: Pt[];
  pond: Pond;
  trees: [x: number, y: number, scale: number][];
  decor: { kind: Decor; at?: Pt }[];
};

export type MapDef = {
  id: MapId;
  name: string;
  blurb: string;
  /** Goose health multiplier: later levels are tougher (applied to daily and practice runs). */
  hpMul: number;
  theme: Theme;
  /** One layout per round (ROUNDS of them). */
  layouts: Layout[];
};

/* ----- layout building blocks: pure maths, so the server and the client agree and no file of coordinates is needed for scenery ----- */

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The path as a dense polyline, using the same centripetal Catmull-Rom spline as the 3D world. */
export function samplePath(path: Pt[], perSegment = 24): Pt[] {
  const n = path.length,
    out: Pt[] = [];
  const at = (i: number): Pt => {
    if (i < 0)
      return [2 * path[0]![0] - path[1]![0], 2 * path[0]![1] - path[1]![1]];
    if (i >= n)
      return [
        2 * path[n - 1]![0] - path[n - 2]![0],
        2 * path[n - 1]![1] - path[n - 2]![1],
      ];
    return path[i]!;
  };
  const dist = (a: Pt, b: Pt) =>
    Math.max(1e-4, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1]))); // centripetal: sqrt of distance
  for (let i = 0; i < n - 1; i++) {
    const p0 = at(i - 1),
      p1 = at(i),
      p2 = at(i + 1),
      p3 = at(i + 2);
    const t0 = 0,
      t1 = t0 + dist(p0, p1),
      t2 = t1 + dist(p1, p2),
      t3 = t2 + dist(p2, p3);
    for (let k = 0; k < perSegment; k++) {
      const t = t1 + ((t2 - t1) * k) / perSegment;
      const lerp = (a: Pt, b: Pt, ta: number, tb: number): Pt => [
        a[0] + ((b[0] - a[0]) * (t - ta)) / (tb - ta),
        a[1] + ((b[1] - a[1]) * (t - ta)) / (tb - ta),
      ];
      const a1 = lerp(p0, p1, t0, t1),
        a2 = lerp(p1, p2, t1, t2),
        a3 = lerp(p2, p3, t2, t3);
      const b1 = lerp(a1, a2, t0, t2),
        b2 = lerp(a2, a3, t1, t3);
      out.push(lerp(b1, b2, t1, t2));
    }
  }
  out.push(path[n - 1]!);
  return out;
}

const distTo = (pts: Pt[], x: number, y: number) => {
  let m = Infinity;
  for (const [px, py] of pts) {
    const d = (px - x) ** 2 + (py - y) ** 2;
    if (d < m) m = d;
  }
  return Math.sqrt(m);
};
const inPond = (p: Pond, x: number, y: number, pad = 0) =>
  ((x - p.x) / (p.rx + pad)) ** 2 + ((y - p.y) / (p.ry + pad)) ** 2 < 1;

/** The roomiest clear spot for a pond: far from the path, with some choice among the best so layouts differ. */
function placePond(pts: Pt[], rx: number, ry: number, r: () => number): Pond {
  const spots: { x: number; y: number; clear: number }[] = [];
  for (let x = rx + 50; x <= 800 - rx - 50; x += 20)
    for (let y = ry + 50; y <= 540 - ry - 50; y += 20) {
      spots.push({ x, y, clear: distTo(pts, x, y) - Math.max(rx, ry) });
    }
  spots.sort((a, b) => b.clear - a.clear);
  const pick = spots[Math.floor(r() * Math.min(6, spots.length))]!;
  return { x: pick.x, y: pick.y, rx, ry };
}

/** Scatter trees clear of the road and the pond, spaced apart, from a seed. */
function scatterTrees(
  pts: Pt[],
  pond: Pond,
  spots: Pt[],
  count: number,
  r: () => number
): Layout['trees'] {
  const out: Layout['trees'] = [];
  for (let tries = 0; tries < 600 && out.length < count; tries++) {
    const x = 20 + r() * 760,
      y = 20 + r() * 500;
    if (distTo(pts, x, y) < 62 || inPond(pond, x, y, 45)) continue;
    if (spots.some(([sx, sy]) => Math.hypot(sx - x, sy - y) < 70)) continue;
    if (out.some(([ox, oy]) => Math.hypot(ox - x, oy - y) < 55)) continue;
    out.push([
      Math.round(x),
      Math.round(y),
      Math.round((0.9 + r() * 0.4) * 10) / 10,
    ]);
  }
  return out;
}

/** A free patch for a point decoration (picnic blanket, snowman). */
function freeSpot(pts: Pt[], pond: Pond, r: () => number): Pt {
  let best: Pt = [100, 100],
    bestScore = -1;
  for (let i = 0; i < 300; i++) {
    const x = 60 + r() * 680,
      y = 60 + r() * 420,
      score = Math.min(
        distTo(pts, x, y),
        Math.hypot(x - pond.x, y - pond.y) - Math.max(pond.rx, pond.ry)
      );
    if (score > bestScore) {
      bestScore = score;
      best = [Math.round(x), Math.round(y)];
    }
  }
  return best;
}

/** Build a layout from just a path: the pond, trees and decoration are placed from a seed. */
function layout(
  name: string,
  path: Pt[],
  seed: number,
  decor: Decor | null,
  pondSize: [number, number] = [70, 62]
): Layout {
  const r = rng(seed),
    pts = samplePath(path);
  const pond = placePond(pts, pondSize[0], pondSize[1], r);
  const spots: Pt[] = [];
  const decorList: Layout['decor'] = [];
  if (decor === 'picnic' || decor === 'snowman') {
    const at = freeSpot(pts, pond, r);
    spots.push(at);
    decorList.push({ kind: decor, at });
  } else if (decor) decorList.push({ kind: decor });
  return {
    name,
    path,
    pond,
    trees: scatterTrees(pts, pond, spots, 10, r),
    decor: decorList,
  };
}

/* ----- the four worlds ----- */

export const MAPS: MapDef[] = [
  {
    id: 'pond-park',
    name: 'Pond Park',
    blurb: 'A sunny park with a lily pond.',
    hpMul: 1,
    theme: {
      sky: 0x9fd8ff,
      fog: [32, 70],
      hemi: [0xffffff, 0x6a9a50, 0.85],
      sun: [0xfff2cc, 0.9],
      grass: 0x6cbf4b,
      cliff: 0x6b4a2b,
      edge: 0xb98a4a,
      road: 0xe3b777,
      water: 0x4aa3e0,
      lilies: true,
      rock: 0x8a8f98,
      tree: 'pine',
      leaves: 0x2f8a3a,
      trunk: 0x7a4e2a,
      clouds: 0xffffff,
      extras: [],
    },
    layouts: [
      {
        name: 'Winding Park',
        path: [
          [-20, 120],
          [150, 120],
          [210, 210],
          [120, 330],
          [260, 420],
          [340, 300],
          [310, 150],
          [430, 100],
          [570, 150],
          [650, 250],
          [560, 340],
          [620, 430],
          [820, 420],
        ],
        pond: { x: 470, y: 260, rx: 76, ry: 84 },
        trees: [
          [60, 60, 1.2],
          [40, 400, 1.1],
          [700, 60, 1.3],
          [740, 300, 1.1],
          [100, 500, 1],
          [480, 505, 1.1],
          [770, 130, 0.9],
          [20, 250, 1],
          [400, 40, 0.9],
          [790, 500, 1],
        ],
        decor: [{ kind: 'picnic', at: [120, 450] }],
      },
      layout(
        'Zigzag Creek',
        [
          [-20, 80],
          [540, 80],
          [660, 150],
          [540, 230],
          [200, 230],
          [100, 310],
          [200, 390],
          [560, 390],
          [700, 440],
          [820, 470],
        ],
        11,
        'picnic'
      ),
      layout(
        'Long Bend',
        [
          [250, -20],
          [250, 110],
          [420, 150],
          [600, 110],
          [690, 210],
          [600, 320],
          [430, 300],
          [320, 380],
          [420, 470],
          [520, 560],
        ],
        12,
        'picnic'
      ),
      layout(
        'Riverside U',
        [
          [-20, 90],
          [480, 90],
          [600, 120],
          [690, 200],
          [690, 350],
          [600, 430],
          [460, 450],
          [200, 430],
          [100, 460],
          [-20, 450],
        ],
        13,
        'picnic',
        [90, 70]
      ),
      layout(
        'Double S',
        [
          [-20, 270],
          [100, 270],
          [190, 130],
          [330, 90],
          [420, 200],
          [420, 340],
          [520, 450],
          [660, 420],
          [700, 300],
          [640, 190],
          [720, 110],
          [820, 100],
        ],
        14,
        'picnic'
      ),
    ],
  },
  {
    id: 'frosty-fen',
    name: 'Frosty Fen',
    blurb: 'Snowfall over a frozen lake.',
    hpMul: 1.1,
    theme: {
      sky: 0xd6e9f5,
      fog: [30, 68],
      hemi: [0xffffff, 0x9fb4c4, 0.95],
      sun: [0xffffff, 0.75],
      grass: 0xeef4f8,
      cliff: 0x7f8fa0,
      edge: 0x9c8b7a,
      road: 0xcdb9a3,
      water: 0xa9dcf2,
      ice: true,
      lilies: false,
      rock: 0xb8c4cf,
      tree: 'snowpine',
      leaves: 0x2d6b4f,
      trunk: 0x6b4a2b,
      clouds: 0xffffff,
      extras: ['snow'],
    },
    layouts: [
      {
        name: 'Frozen Lake',
        path: [
          [-20, 470],
          [140, 470],
          [200, 380],
          [360, 360],
          [420, 250],
          [380, 130],
          [480, 70],
          [600, 110],
          [640, 220],
          [560, 320],
          [560, 440],
          [680, 480],
          [740, 390],
          [820, 360],
        ],
        pond: { x: 240, y: 190, rx: 80, ry: 70 },
        trees: [
          [50, 60, 1.2],
          [170, 50, 1],
          [40, 300, 1.1],
          [470, 505, 1],
          [760, 70, 1.2],
          [770, 250, 1],
          [300, 480, 1.1],
          [690, 320, 0.9],
          [470, 430, 0.9],
          [300, 40, 0.9],
        ],
        decor: [{ kind: 'snowman', at: [100, 170] }],
      },
      layout(
        'Switchbacks',
        [
          [140, -20],
          [140, 430],
          [235, 495],
          [330, 430],
          [330, 110],
          [425, 45],
          [520, 110],
          [520, 430],
          [620, 495],
          [820, 490],
        ],
        21,
        'snowman',
        [60, 52]
      ),
      layout(
        'Ice Staircase',
        [
          [-20, 480],
          [160, 480],
          [250, 400],
          [250, 300],
          [340, 240],
          [500, 240],
          [570, 170],
          [570, 80],
          [680, 50],
          [820, 60],
        ],
        22,
        'snowman'
      ),
      layout(
        'Frozen Ridge',
        [
          [820, 70],
          [560, 70],
          [330, 70],
          [140, 110],
          [80, 230],
          [110, 360],
          [240, 440],
          [460, 470],
          [660, 450],
          [740, 490],
          [820, 500],
        ],
        23,
        'snowman',
        [80, 66]
      ),
      layout(
        'Cross-country',
        [
          [700, -20],
          [700, 120],
          [560, 180],
          [560, 300],
          [420, 340],
          [300, 300],
          [200, 360],
          [200, 440],
          [155, 490],
          [140, 562],
        ],
        24,
        'snowman'
      ),
    ],
  },
  {
    id: 'desert-oasis',
    name: 'Desert Oasis',
    blurb: 'Hot sand, cacti and a palm-fringed oasis.',
    hpMul: 1.2,
    theme: {
      sky: 0xffe0a8,
      fog: [34, 72],
      hemi: [0xfff3d9, 0xc9a46a, 0.9],
      sun: [0xffe2a8, 1.0],
      grass: 0xe6c37e,
      cliff: 0xb07a45,
      edge: 0xa8743f,
      road: 0xc9965a,
      water: 0x2fb5c4,
      lilies: false,
      rock: 0xc08a5a,
      tree: 'cactus',
      leaves: 0x4f9a4a,
      trunk: 0x9a6b3d,
      clouds: 0xfff6e8,
      extras: [],
    },
    layouts: [
      {
        name: 'Oasis Trail',
        path: [
          [-20, 90],
          [180, 80],
          [260, 160],
          [180, 260],
          [200, 400],
          [330, 480],
          [450, 400],
          [560, 470],
          [660, 390],
          [620, 240],
          [700, 120],
          [820, 110],
        ],
        pond: { x: 410, y: 280, rx: 75, ry: 65 },
        trees: [
          [60, 200, 1.1],
          [80, 470, 1],
          [300, 40, 1],
          [500, 60, 1.2],
          [760, 260, 1.1],
          [740, 480, 1],
          [580, 160, 0.9],
          [270, 330, 0.9],
          [40, 340, 1],
          [790, 30, 0.9],
        ],
        decor: [{ kind: 'palms' }],
      },
      layout(
        'Dune Waves',
        [
          [-20, 300],
          [100, 180],
          [200, 110],
          [300, 170],
          [380, 300],
          [470, 420],
          [570, 470],
          [670, 410],
          [720, 290],
          [760, 180],
          [820, 140],
        ],
        31,
        'palms'
      ),
      layout(
        'Canyon Run',
        [
          [400, -20],
          [400, 100],
          [250, 170],
          [200, 290],
          [320, 370],
          [500, 350],
          [620, 430],
          [570, 490],
          [558, 560],
        ],
        32,
        'palms'
      ),
      layout(
        'Oasis Ring',
        [
          [-20, 440],
          [140, 440],
          [130, 300],
          [160, 160],
          [300, 90],
          [480, 90],
          [620, 150],
          [650, 290],
          [600, 420],
          [700, 480],
          [820, 470],
        ],
        33,
        'palms'
      ),
      layout(
        'Sandstorm Switchback',
        [
          [820, 90],
          [620, 90],
          [560, 160],
          [620, 230],
          [300, 230],
          [220, 300],
          [300, 370],
          [620, 370],
          [680, 440],
          [540, 490],
          [300, 490],
          [-20, 490],
        ],
        34,
        'palms',
        [60, 50]
      ),
    ],
  },
  {
    id: 'moonlit-meadow',
    name: 'Moonlit Meadow',
    blurb: 'Lamplight, fireflies and a starry sky.',
    hpMul: 1.3,
    theme: {
      sky: 0x161f3d,
      fog: [26, 60],
      hemi: [0x6f86d6, 0x1f3324, 0.55],
      sun: [0xb8c8ff, 0.6],
      grass: 0x2e6a3c,
      cliff: 0x3b2b20,
      edge: 0x6b5236,
      road: 0x8f7350,
      water: 0x2a4f8a,
      lilies: true,
      rock: 0x5d6370,
      tree: 'pine',
      leaves: 0x1f5a34,
      trunk: 0x4a3220,
      clouds: null,
      extras: ['stars', 'fireflies'],
    },
    layouts: [
      {
        name: 'Lantern Path',
        path: [
          [-20, 270],
          [120, 270],
          [160, 120],
          [300, 90],
          [340, 250],
          [280, 420],
          [420, 470],
          [520, 330],
          [640, 220],
          [700, 320],
          [820, 360],
        ],
        pond: { x: 120, y: 450, rx: 60, ry: 50 },
        trees: [
          [40, 60, 1.2],
          [230, 250, 1],
          [560, 470, 1.1],
          [760, 80, 1.1],
          [760, 480, 1],
          [380, 30, 0.9],
          [610, 450, 0.9],
          [40, 340, 1],
          [300, 520, 0.9],
          [470, 40, 1],
        ],
        decor: [{ kind: 'lamps' }],
      },
      layout(
        'Moon Arc',
        [
          [-20, 460],
          [120, 460],
          [170, 300],
          [260, 170],
          [400, 110],
          [540, 170],
          [630, 300],
          [690, 430],
          [820, 460],
        ],
        41,
        'lamps'
      ),
      layout(
        'Lantern Lane',
        [
          [250, 560],
          [250, 440],
          [400, 380],
          [550, 440],
          [640, 330],
          [560, 220],
          [400, 250],
          [280, 170],
          [330, 60],
          [330, -20],
        ],
        42,
        'lamps'
      ),
      layout(
        'Twilight Switch',
        [
          [-20, 80],
          [620, 80],
          [710, 150],
          [620, 220],
          [180, 220],
          [90, 290],
          [180, 360],
          [620, 360],
          [720, 420],
          [820, 470],
        ],
        43,
        'lamps',
        [48, 40]
      ),
      layout(
        'Meadow Hook',
        [
          [820, 140],
          [600, 140],
          [480, 210],
          [480, 330],
          [340, 400],
          [200, 340],
          [130, 430],
          [160, 560],
        ],
        44,
        'lamps'
      ),
    ],
  },
];

export const mapById = (id: string): MapDef | undefined =>
  MAPS.find((m) => m.id === id);

/**
 * How far along its path (0..1) a goose is when it reaches the lemonade stand. The stand sits on the road at this point;
 * the rest of the road beyond it is never used, so every layout leaves the stand well inside the island.
 */
export const STAND_T = 0.94;

/** Where along its path the entry gate stands, and where a goose first appears (it steps out of the gate). */
export const GATE_T = 0.02;

/** Round to reach on a level to unlock the next one (of 5). */
export const UNLOCK_ROUND = 4;
