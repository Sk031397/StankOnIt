/**
 * Daily challenge generation, shared by the server (post titles) and the client (game rules).
 * The same date key always produces the same challenge, so every player on a daily post
 * plays identical rules without the server storing anything beyond the date.
 * Practice runs (the Levels menu) use standard rules on a chosen map and never reach a leaderboard.
 */
import { MAPS, type MapDef } from './maps';
import { TUNE, geeseInRound, type DuckKey, type GooseKind } from './balance';
export { GOOSE, geeseInRound, type GooseKind } from './balance';

export type DuckId = DuckKey;

export type Rules = {
  startCoins: number;
  lives: number;
  hpMul: number;        // goose health multiplier
  speedMul: number;     // goose speed multiplier
  countMul: number;     // geese per round multiplier
  popCoins: number;     // coins per goose popped
  bonusMul: number;     // end-of-round bonus multiplier
  costMul: Record<DuckId, number>;
  banned: DuckId[];
  bossEvery: number;    // a boss goose closes every Nth round (and always the final round)
};

export type Twist = { id: string; name: string; desc: string; apply: (r: Rules) => void };

export type Challenge = {
  mode: 'daily' | 'practice';
  date: string;         // YYYY-MM-DD (UTC) for daily; "practice" for practice runs
  seed: string;         // wave seed: the date for daily, "practice:<map>" for practice
  day: number;          // Daily #N, counted from LAUNCH_DATE (0 for practice)
  twist: Twist;
  rules: Rules;
  map: MapDef;
};

export const LAUNCH_DATE = '2026-12-01';

export const TWISTS: Twist[] = [
  { id: 'goose-rush', name: 'Goose Rush', desc: 'Geese run 30% faster, but each pop pays 15 coins.',
    apply: r => { r.speedMul *= 1.3; r.popCoins = 15; } },
  { id: 'snow-day', name: 'Snow Day', desc: 'Frost ducks are half price.',
    apply: r => { r.costMul.frost = 0.5; } },
  { id: 'bread-shortage', name: 'Bread Shortage', desc: 'No Bread ducks today. You start with 150 extra coins.',
    apply: r => { r.banned = ['bread']; r.startCoins += 150; } },
  { id: 'thick-feathers', name: 'Thick Feathers', desc: 'Geese have 50% more health. Round bonuses are doubled.',
    apply: r => { r.hpMul *= 1.5; r.bonusMul = 2; } },
  { id: 'tight-budget', name: 'Tight Budget', desc: 'Start with only 450 coins, but every duck is 20% cheaper.',
    apply: r => { r.startCoins = 450; (Object.keys(r.costMul) as DuckId[]).forEach(k => { r.costMul[k] *= 0.8; }); } },
  { id: 'big-flock', name: 'Big Flock', desc: 'Half again as many geese, each a little weaker.',
    apply: r => { r.countMul = 1.5; r.hpMul *= 0.75; } },
  { id: 'laser-sale', name: 'Laser Sale', desc: 'Laser ducks cost half.',
    apply: r => { r.costMul.laser = 0.5; } },
  { id: 'glass-pond', name: 'Glass Pond', desc: 'Only 10 lives, but each pop pays 20 coins.',
    apply: r => { r.lives = 10; r.popCoins = 20; } },
  { id: 'quack-attack', name: 'Quack Attack', desc: 'Quack ducks only, and they cost 150.',
    apply: r => { r.banned = ['bread', 'frost', 'laser']; r.costMul.quack = 0.75; } },
];

/** Today's date key in UTC, e.g. "2026-12-04". */
export function todayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isDateKey(v: unknown): v is string {
  return typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
}

/** FNV-1a string hash feeding a mulberry32 generator: small, fast and deterministic. */
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dayNumber(date: string): number {
  return Math.round((Date.parse(date + 'T00:00:00Z') - Date.parse(LAUNCH_DATE + 'T00:00:00Z')) / 86400000) + 1;
}

/** The map for Daily #N: a fixed rotation, so consecutive days always differ. */
export function dailyMap(day: number): MapDef {
  const n = MAPS.length;
  return MAPS[(((day - 1) % n) + n) % n]!;
}

const baseRules = (): Rules => ({
  startCoins: TUNE.startCoins, lives: TUNE.lives, hpMul: 1, speedMul: 1, countMul: 1, popCoins: TUNE.popCoins, bonusMul: 1,
  costMul: { quack: 1, bread: 1, frost: 1, laser: 1 }, banned: [], bossEvery: 5,
});

export const PRACTICE_TWIST: Twist = { id: 'practice', name: 'Practice', desc: 'Standard rules, no leaderboard.', apply: () => {} };

/** A Levels-menu run: standard rules on the chosen map. Waves are seeded per map. */
export function practiceChallenge(map: MapDef): Challenge {
  const rules = baseRules();
  rules.hpMul *= map.hpMul;
  return { mode: 'practice', date: 'practice', seed: 'practice:' + map.id, day: 0, twist: PRACTICE_TWIST, rules, map };
}

export function dailyChallenge(date: string): Challenge {
  const r = rng('duck-defense:' + date);
  const twist = TWISTS[Math.floor(r() * TWISTS.length)]!;
  const rules: Rules = {
    ...baseRules(),
    hpMul: 0.9 + r() * 0.2, speedMul: 0.9 + r() * 0.2,   // small daily wave-mix shift
  };
  rules.bossEvery = 3 + Math.floor(r() * 3);             // 3..5, plus the final round
  twist.apply(rules);
  const day = dayNumber(date), map = dailyMap(day);
  rules.hpMul *= map.hpMul;
  return { mode: 'daily', date, seed: date, day, twist, rules, map };
}

/**
 * The kinds of geese in a round, in spawn order. Seeded by date and round, so every player
 * on a daily post faces the same waves. The count always equals geeseInRound(), which keeps
 * the server's maxKills() bound exact.
 */
export function waveKinds(seed: string, round: number, rules: Rules): GooseKind[] {
  const r = rng(`duck-defense:wave:${seed}:${round}`);
  const m = TUNE.mix;
  const runner = round >= TUNE.runnersFrom ? Math.min(m.runner.max, m.runner.start + m.runner.perRound * (round - TUNE.runnersFrom)) : 0;
  const armored = round >= TUNE.armoredFrom ? Math.min(m.armored.max, m.armored.start + m.armored.perRound * (round - TUNE.armoredFrom)) : 0;
  return Array.from({ length: geeseInRound(round, rules) }, () => {
    const v = r();
    return v < runner ? 'runner' : v < runner + armored ? 'armored' : 'normal';
  });
}

/** Most geese a player could have popped by the end of `round`. Used to reject impossible scores. */
export function maxKills(round: number, rules: Rules): number {
  let n = 0;
  for (let r = 1; r <= round; r++) n += geeseInRound(r, rules);
  return n;
}

/** "Dec 4" style label for titles and banners. */
export function shortDate(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}
