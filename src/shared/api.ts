/** One leaderboard row. `won` means all 40 rounds were survived. */
export type ScoreEntry = {
  rank: number;       // 1-based
  username: string;
  round: number;
  kills: number;
  won: boolean;
};

export type Standing = { rank: number; round: number; kills: number; won: boolean };

export type LeaderboardResponse = {
  type: 'leaderboard';
  username: string | null;          // null when logged out
  daily: ScoreEntry[];              // this post (one post per day)
  allTime: ScoreEntry[];
  me: { daily: Standing | null; allTime: Standing | null };
};

export type SubmitScoreRequest = { round: number; kills: number; won: boolean };

export type SubmitScoreResponse = {
  type: 'score';
  username: string;
  newDailyBest: boolean;
  newAllTimeBest: boolean;
  daily: Standing;
  allTime: Standing;
  shared: boolean;                  // already commented on this post
};

export type ShareResponse = { type: 'share'; commentId: string };

export type ErrorResponse = { status: 'error'; message: string };

export const MAX_ROUND = 40;

/**
 * Sorted-set score: rounds first, then kills. A win ranks above any loss at round 40.
 * kills stays far below 100000 (the daily cap is a few thousand), so the parts never overlap.
 */
export function encodeScore(s: SubmitScoreRequest): number {
  return (s.won ? MAX_ROUND + 1 : s.round) * 100000 + s.kills;
}

export function decodeScore(n: number): { round: number; kills: number; won: boolean } {
  const r = Math.floor(n / 100000);
  return { round: Math.min(r, MAX_ROUND), kills: n % 100000, won: r > MAX_ROUND };
}
