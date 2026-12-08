import { ROUNDS } from './balance';
import type {
  Community,
  Cosmetic,
  Loadout,
  MainDuck,
  Yesterday,
} from './community';

/** One leaderboard row. `won` means every round was survived. */
export type ScoreEntry = {
  rank: number; // 1-based
  username: string;
  round: number;
  kills: number;
  won: boolean;
  lives: number; // lives left (only meaningful for wins)
  streak: number; // current daily streak (0 if broken)
  world?: string | undefined; // the world (map id) this best score was set in, so others can play it
};

export type Standing = {
  rank: number;
  round: number;
  kills: number;
  won: boolean;
  lives: number;
};

/** The player's daily streak and the cosmetic it has earned. */
export type StreakInfo = {
  count: number; // current streak (0 if broken)
  best: number;
  playedToday: boolean;
  reward: Cosmetic; // best cosmetic unlocked so far
  next: { days: number; name: string; emoji: string } | null;
};

/** GET /api/status: everything the splash and game need about the player and this post. */
export type StatusResponse = {
  type: 'status';
  username: string | null; // null when logged out
  community: Community;
  streak: StreakInfo | null;
  yesterday: Yesterday | null;
  loadout: Loadout | null; // null when logged out
  /** A score this player said 'yes' to in the score thread: their next Play starts in that world. */
  rival?: AcceptedRival | null | undefined;
};

export type AcceptedRival = { user: string; round: number; kills: number; won: boolean; lives: number; world: string };

export type LoadoutRequest = { outfit: Cosmetic; main: MainDuck };

export type LeaderboardResponse = {
  type: 'leaderboard';
  username: string | null; // null when logged out
  daily: ScoreEntry[]; // this post (one post per day)
  allTime: ScoreEntry[];
  me: { daily: Standing | null; allTime: Standing | null };
  community: Community;
};

export type SubmitScoreRequest = {
  round: number;
  kills: number;
  won: boolean;
  lives: number; // lives left; a run saved partway through still has some
  ducks: number;
  level?: string | undefined; // the world, when the run was started from the Levels menu (standard rules on that map)
  runId?: string | undefined; // the same id each time one run is saved, so saving again never counts its geese twice
};

export type SubmitScoreResponse = {
  type: 'score';
  username: string;
  newDailyBest: boolean;
  newAllTimeBest: boolean;
  daily: Standing;
  allTime: Standing;
  shared: boolean; // already commented on this post
  community: Community; // after adding this run
  loadout: Loadout;
  bossUnlocks: Cosmetic[]; // outfits this run's boss defeat just unlocked
  streak: StreakInfo & {
    extended: boolean; // this run started or extended the streak
    unlocked: { name: string; emoji: string } | null; // reward unlocked by this run
  };
};

export type ShareResponse = { type: 'share'; commentId: string };

export type ErrorResponse = { status: 'error'; message: string };

export const MAX_ROUND = ROUNDS;

/**
 * Sorted-set score. Losses rank by round reached, then kills. Wins rank above every loss,
 * then by lives left, then kills (a win pops every goose, so kills alone would tie).
 * kills < 1000 and lives < 100 per run, so the parts never overlap.
 */
export function encodeScore(
  s: Pick<SubmitScoreRequest, 'round' | 'kills' | 'won' | 'lives'>
): number {
  return s.won
    ? (MAX_ROUND + 1) * 100000 + s.lives * 1000 + s.kills
    : s.round * 100000 + s.kills;
}

export function decodeScore(n: number): {
  round: number;
  kills: number;
  won: boolean;
  lives: number;
} {
  const r = Math.floor(n / 100000);
  if (r > MAX_ROUND)
    return {
      round: MAX_ROUND,
      won: true,
      lives: Math.floor((n % 100000) / 1000),
      kills: n % 1000,
    };
  return { round: r, kills: n % 100000, won: false, lives: 0 };
}

/** One day's champion in the hall of fame. */
export type HallEntry = { date: string; day: number; map: string; twist: string; username: string; round: number; kills: number; won: boolean; lives: number };

/** GET /api/hall: recent daily champions and who has won the most days. */
export type HallResponse = { type: 'hall'; recent: HallEntry[]; wins: { username: string; wins: number }[] };