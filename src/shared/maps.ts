/**
 * Level maps, shared by client (3D world, level select) and server (post titles, comments).
 * All coordinates are in map pixels: the island spans roughly x -20..820, y -20..560,
 * ducks can be placed within x 8..792, y 8..532. Paths enter off the left edge and leave off the right.
 */

export type MapId = 'pond-park' | 'frosty-fen' | 'desert-oasis' | 'moonlit-meadow';
export type TreeStyle = 'pine' | 'snowpine' | 'cactus';
export type Decor = 'picnic' | 'snowman' | 'palms' | 'lamps';

export type Theme = {
  sky: number; fog: [near: number, far: number];
  hemi: [sky: number, ground: number, intensity: number];
  sun: [color: number, intensity: number];
  grass: number; cliff: number; edge: number; road: number;
  water: number; ice?: boolean; lilies: boolean;
  rock: number; tree: TreeStyle; leaves: number; trunk: number;
  clouds: number | null;                     // cloud colour, or none
  extras: ('snow' | 'stars' | 'fireflies')[];
};

export type MapDef = {
  id: MapId;
  name: string;
  blurb: string;
  /** Goose health multiplier: later levels are tougher (applied to daily and practice runs). */
  hpMul: number;
  path: [number, number][];
  pond: { x: number; y: number; rx: number; ry: number };
  trees: [x: number, y: number, scale: number][];
  decor: { kind: Decor; at?: [number, number] }[];
  theme: Theme;
};

export const MAPS: MapDef[] = [
  {
    id: 'pond-park', name: 'Pond Park', blurb: 'A sunny park with a lily pond.', hpMul: 1,
    path: [
      [-20, 120], [150, 120], [210, 210], [120, 330], [260, 420], [340, 300],
      [310, 150], [430, 100], [570, 150], [650, 250], [560, 340], [620, 430], [820, 420],
    ],
    pond: { x: 470, y: 260, rx: 76, ry: 84 },
    trees: [[60, 60, 1.2], [40, 400, 1.1], [700, 60, 1.3], [740, 300, 1.1], [100, 500, 1],
      [480, 505, 1.1], [770, 130, 0.9], [20, 250, 1], [400, 40, 0.9], [790, 500, 1]],
    decor: [{ kind: 'picnic', at: [120, 450] }],
    theme: {
      sky: 0x9fd8ff, fog: [32, 70], hemi: [0xffffff, 0x6a9a50, 0.85], sun: [0xfff2cc, 0.9],
      grass: 0x6cbf4b, cliff: 0x6b4a2b, edge: 0xb98a4a, road: 0xe3b777,
      water: 0x4aa3e0, lilies: true, rock: 0x8a8f98, tree: 'pine', leaves: 0x2f8a3a, trunk: 0x7a4e2a,
      clouds: 0xffffff, extras: [],
    },
  },
  {
    id: 'frosty-fen', name: 'Frosty Fen', blurb: 'Snowfall over a frozen lake.', hpMul: 1.1,
    path: [
      [-20, 470], [140, 470], [200, 380], [360, 360], [420, 250], [380, 130], [480, 70],
      [600, 110], [640, 220], [560, 320], [560, 440], [680, 480], [740, 390], [820, 360],
    ],
    pond: { x: 240, y: 190, rx: 80, ry: 70 },
    trees: [[50, 60, 1.2], [170, 50, 1], [40, 300, 1.1], [470, 505, 1], [760, 70, 1.2],
      [770, 250, 1], [300, 480, 1.1], [690, 320, 0.9], [470, 430, 0.9], [300, 40, 0.9]],
    decor: [{ kind: 'snowman', at: [100, 170] }],
    theme: {
      sky: 0xd6e9f5, fog: [30, 68], hemi: [0xffffff, 0x9fb4c4, 0.95], sun: [0xffffff, 0.75],
      grass: 0xeef4f8, cliff: 0x7f8fa0, edge: 0x9c8b7a, road: 0xcdb9a3,
      water: 0xa9dcf2, ice: true, lilies: false, rock: 0xb8c4cf, tree: 'snowpine', leaves: 0x2d6b4f, trunk: 0x6b4a2b,
      clouds: 0xffffff, extras: ['snow'],
    },
  },
  {
    id: 'desert-oasis', name: 'Desert Oasis', blurb: 'Hot sand, cacti and a palm-fringed oasis.', hpMul: 1.2,
    path: [
      [-20, 90], [180, 80], [260, 160], [180, 260], [200, 400], [330, 480], [450, 400],
      [560, 470], [660, 390], [620, 240], [700, 120], [820, 110],
    ],
    pond: { x: 410, y: 280, rx: 75, ry: 65 },
    trees: [[60, 200, 1.1], [80, 470, 1], [300, 40, 1], [500, 60, 1.2], [760, 260, 1.1],
      [740, 480, 1], [580, 160, 0.9], [270, 330, 0.9], [40, 340, 1], [790, 30, 0.9]],
    decor: [{ kind: 'palms' }],
    theme: {
      sky: 0xffe0a8, fog: [34, 72], hemi: [0xfff3d9, 0xc9a46a, 0.9], sun: [0xffe2a8, 1.0],
      grass: 0xe6c37e, cliff: 0xb07a45, edge: 0xa8743f, road: 0xc9965a,
      water: 0x2fb5c4, lilies: false, rock: 0xc08a5a, tree: 'cactus', leaves: 0x4f9a4a, trunk: 0x9a6b3d,
      clouds: 0xfff6e8, extras: [],
    },
  },
  {
    id: 'moonlit-meadow', name: 'Moonlit Meadow', blurb: 'Lamplight, fireflies and a starry sky.', hpMul: 1.3,
    path: [
      [-20, 270], [120, 270], [160, 120], [300, 90], [340, 250], [280, 420], [420, 470],
      [520, 330], [640, 220], [700, 320], [820, 360],
    ],
    pond: { x: 120, y: 450, rx: 60, ry: 50 },
    trees: [[40, 60, 1.2], [230, 250, 1], [560, 470, 1.1], [760, 80, 1.1], [760, 480, 1],
      [380, 30, 0.9], [610, 450, 0.9], [40, 340, 1], [300, 520, 0.9], [470, 40, 1]],
    decor: [{ kind: 'lamps' }],
    theme: {
      sky: 0x161f3d, fog: [26, 60], hemi: [0x6f86d6, 0x1f3324, 0.55], sun: [0xb8c8ff, 0.6],
      grass: 0x2e6a3c, cliff: 0x3b2b20, edge: 0x6b5236, road: 0x8f7350,
      water: 0x2a4f8a, lilies: true, rock: 0x5d6370, tree: 'pine', leaves: 0x1f5a34, trunk: 0x4a3220,
      clouds: null, extras: ['stars', 'fireflies'],
    },
  },
];

export const mapById = (id: string): MapDef | undefined => MAPS.find(m => m.id === id);

/** Round to reach on a level to unlock the next one (of 10). */
export const UNLOCK_ROUND = 6;
