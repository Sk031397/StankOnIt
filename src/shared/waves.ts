/**
 * Wave plans: how many geese each round sends and what share are runners and armored geese.
 * Every map has its own per-round profile, every twist can lean the waves its own way, and a seeded
 * wobble (by date, so every player on a daily post sees the same one) keeps days from feeling identical.
 *
 * The plan is built once per challenge and stored on `rules.waves`. geeseInRound() and waveKinds()
 * read it, so the game, the score check on the server and the balance simulator always agree.
 */
import { TUNE, effRound } from './balance';

/** One round. `count` is final (twist multipliers already applied); the shares are 0..1 and sum to at most 1. */
export type WaveRow = { count: number; runner: number; armored: number };

/** Per-round map profile: [count multiplier, runner share, armored share] for each round. */
type Profile = [number, number, number][];

const PROFILES: Record<string, Profile> = {
  // Pond Park: the gentle teacher. Steady growth, runners from round 2, armored from round 3.
  'pond-park': [
    [1, 0, 0],
    [1, 0.15, 0],
    [1, 0.2, 0.1],
    [1.05, 0.25, 0.15],
    [1.1, 0.3, 0.2],
  ],
  // Frosty Fen: slow, tough geese arrive early. Fewer of them, but frost and heavy hitters matter.
  'frosty-fen': [
    [0.9, 0, 0.05],
    [0.9, 0.05, 0.1],
    [0.95, 0.08, 0.15],
    [1, 0.12, 0.25],
    [1.05, 0.15, 0.25],
  ],
  // Desert Oasis: a rush of fast, fragile runners. More geese, very few armored.
  'desert-oasis': [
    [1.1, 0.2, 0],
    [1.1, 0.3, 0],
    [1.1, 0.35, 0.03],
    [1.15, 0.45, 0.06],
    [1.2, 0.55, 0.1],
  ],
  // Moonlit Meadow: a quiet start, then a surge in round 3 and another push at the end.
  'moonlit-meadow': [
    [0.8, 0.05, 0],
    [0.85, 0.1, 0.05],
    [1.05, 0.18, 0.08],
    [0.9, 0.15, 0.08],
    [1, 0.18, 0.08],
  ],
};

/** Plain default for an unknown map id: the old behaviour. */
const DEFAULT_ROW = (round: number): [number, number, number] => {
  const m = TUNE.mix,
    r = effRound(round);
  const runner =
    r >= TUNE.runnersFrom
      ? Math.min(
          m.runner.max,
          m.runner.start + m.runner.perRound * (r - TUNE.runnersFrom)
        )
      : 0;
  const armored =
    r >= TUNE.armoredFrom
      ? Math.min(
          m.armored.max,
          m.armored.start + m.armored.perRound * (r - TUNE.armoredFrom)
        )
      : 0;
  return [1, runner, armored];
};

/** How a twist leans the waves, on top of the map profile. Returns the adjusted row. */
type TwistLean = (round: number, row: WaveRow, pick: () => number) => WaveRow;

const clampShare = (v: number) => Math.max(0, Math.min(0.7, v));

const TWIST_LEANS: Record<string, TwistLean> = {
  // Front Page Rush: everything sprints.
  'goose-rush': (_r, w) => ({ ...w, runner: clampShare(w.runner + 0.15) }),
  // Hot Take, Downvote Storm: thicker flocks.
  'thick-feathers': (_r, w) => ({
    ...w,
    armored: clampShare(w.armored + 0.05),
  }),
  'downvote-storm': (_r, w) => ({
    ...w,
    armored: clampShare(w.armored + 0.05),
  }),
  // Doomscroll: a little more of everything coming fast.
  'glass-pond': (_r, w) => ({
    ...w,
    count: Math.round(w.count * 1.1),
    runner: clampShare(w.runner + 0.1),
  }),
  // Hivemind: each round is dominated by one kind, picked from the day's seed.
  'big-flock': (r, w, pick) => {
    if (r < 2) return w;
    const v = pick();
    return v < 0.4
      ? { ...w, runner: 0.6, armored: 0 }
      : v < 0.75
        ? { ...w, runner: 0, armored: 0.55 }
        : { ...w, runner: 0, armored: 0 };
  },
  // Repost Day: the same wave twice in a row, as the name says.
  'repost-day': (r, w, pick) =>
    r % 2 === 0
      ? {
          ...w,
          runner: clampShare(w.runner + 0.05),
          armored: clampShare(w.armored - 0.05),
        }
      : (pick(), w),
};

/**
 * Build the per-round plan for a map and twist. `seed` drives the wobble (about +/-8% geese and +/-5 points of mix per round).
 * `countMul` is the twist's overall geese multiplier. `rng` is the seeded generator from daily.ts.
 */
export function buildWaves(
  mapId: string,
  twistId: string,
  countMul: number,
  rng: () => number,
  wobble = true
): WaveRow[] {
  const profile = PROFILES[mapId];
  const lean = TWIST_LEANS[twistId];
  const c = TUNE.count;
  return Array.from({ length: TUNE.rounds }, (_, i) => {
    const r = i + 1,
      [cm, runner, armored] = profile?.[i] ?? DEFAULT_ROW(r);
    const e = effRound(r),
      base = (c.base + e * c.perRound + e * e * c.quad) * cm * countMul;
    const wob = wobble ? 0.92 + rng() * 0.16 : 1,
      dRun = wobble ? (rng() - 0.5) * 0.1 : 0,
      dArm = wobble ? (rng() - 0.5) * 0.1 : 0;
    let row: WaveRow = {
      count: Math.max(3, Math.round(base * wob)),
      runner: runner > 0 ? clampShare(runner + dRun) : 0, // rounds that start with none stay clean: no surprise early runners
      armored: armored > 0 ? clampShare(armored + dArm) : 0,
    };
    if (lean) row = lean(r, row, rng);
    if (row.runner + row.armored > 0.85) {
      const k = 0.85 / (row.runner + row.armored);
      row.runner *= k;
      row.armored *= k;
    }
    return row;
  });
}
