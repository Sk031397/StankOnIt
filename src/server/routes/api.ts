import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import {
  MAX_ROUND, decodeScore, encodeScore,
  type ErrorResponse, type LeaderboardResponse, type ScoreEntry, type ShareResponse,
  type Standing, type SubmitScoreRequest, type SubmitScoreResponse,
} from '../../shared/api';
import { dailyChallenge, isDateKey, maxKills, todayKey } from '../../shared/daily';
import { ensureScoreThread } from '../core/post';

export const api = new Hono();

const TOP = 8;
const allKey = 'lb:all';
const postKey = (postId: string) => `lb:post:${postId}`;
const sharedKey = (postId: string, user: string) => `lb:shared:${postId}:${user}`;

/** This post's challenge. Daily posts store their date in postData; anything else uses today. */
function challenge() {
  const date = context.postData?.date;
  return dailyChallenge(isDateKey(date) ? date : todayKey());
}

const err = (message: string): ErrorResponse => ({ status: 'error', message });

async function top(key: string): Promise<ScoreEntry[]> {
  const rows = await redis.zRange(key, 0, TOP - 1, { by: 'rank', reverse: true });
  return rows.map((r, i) => ({ rank: i + 1, username: r.member, ...decodeScore(r.score) }));
}

/** Rank counted from the top (1 = best). Ties share the order Redis gives them. */
async function standing(key: string, user: string): Promise<Standing | null> {
  const [score, asc, size] = await Promise.all([redis.zScore(key, user), redis.zRank(key, user), redis.zCard(key)]);
  if (score === undefined || asc === undefined) return null;
  return { rank: size - asc, ...decodeScore(score) };
}

/** Keep only a player's best run: write the new score only if it beats the stored one. */
async function keepBest(key: string, user: string, score: number): Promise<boolean> {
  const old = await redis.zScore(key, user);
  if (old !== undefined && old >= score) return false;
  await redis.zAdd(key, { member: user, score });
  return true;
}

/** Validate a run against this post's rules so impossible scores never reach the board. */
function parseRun(body: unknown): SubmitScoreRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { round, kills, won } = body as Record<string, unknown>;
  if (!Number.isInteger(round) || !Number.isInteger(kills) || typeof won !== 'boolean') return null;
  const r = round as number, k = kills as number;
  if (r < 0 || r > MAX_ROUND || k < 0 || k > maxKills(r, challenge().rules)) return null;
  if (won && r !== MAX_ROUND) return null;
  return { round: r, kills: k, won };
}

api.get('/leaderboard', async (c) => {
  const { postId } = context;
  if (!postId) return c.json(err('postId is required'), 400);
  try {
    const username = (await reddit.getCurrentUsername()) ?? null;
    const [daily, allTime, myDaily, myAll] = await Promise.all([
      top(postKey(postId)), top(allKey),
      username ? standing(postKey(postId), username) : null,
      username ? standing(allKey, username) : null,
    ]);
    return c.json<LeaderboardResponse>({
      type: 'leaderboard', username, daily, allTime, me: { daily: myDaily, allTime: myAll },
    });
  } catch (error) {
    console.error(`Leaderboard error for post ${postId}:`, error);
    return c.json(err('Could not load the leaderboard'), 500);
  }
});

api.post('/score', async (c) => {
  const { postId } = context;
  if (!postId) return c.json(err('postId is required'), 400);
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json(err('Log in to Reddit to save your score'), 401);

  const run = parseRun(await c.req.json().catch(() => null));
  if (!run) return c.json(err('Invalid score'), 400);

  try {
    const score = encodeScore(run);
    const [newDailyBest, newAllTimeBest] = await Promise.all([
      keepBest(postKey(postId), username, score), keepBest(allKey, username, score),
    ]);
    const [daily, allTime, shared] = await Promise.all([
      standing(postKey(postId), username), standing(allKey, username), redis.get(sharedKey(postId, username)),
    ]);
    return c.json<SubmitScoreResponse>({
      type: 'score', username, newDailyBest, newAllTimeBest,
      daily: daily!, allTime: allTime!, shared: !!shared,
    });
  } catch (error) {
    console.error(`Score error for post ${postId}:`, error);
    return c.json(err('Could not save your score'), 500);
  }
});

/**
 * Post the player's best run as a reply to the post's stickied score thread, from their
 * own account. Only called from an explicit button tap. The text is built here from the
 * stored score, never from client input, and each player can share once per post.
 */
api.post('/share', async (c) => {
  const { postId } = context;
  if (!postId) return c.json(err('postId is required'), 400);
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json(err('Log in to Reddit to share'), 401);

  try {
    if (await redis.get(sharedKey(postId, username))) return c.json(err('Already shared on this post'), 409);
    const me = await standing(postKey(postId), username);
    if (!me) return c.json(err('Play a run first'), 400);

    const ch = challenge();
    const result = me.won
      ? `I survived all ${MAX_ROUND} rounds and popped ${me.kills} geese!`
      : `I held the pond until round ${me.round} and popped ${me.kills} geese.`;
    const text = `🦆 **Duck Defense Daily #${ch.day}: ${ch.twist.name} on ${ch.map.name}**\n\n` +
      `${result} That's #${me.rank} on today's leaderboard. Can you beat it?`;

    const thread = await ensureScoreThread(postId);
    const comment = await reddit.submitComment({ id: thread, text, runAs: 'USER' });
    await redis.set(sharedKey(postId, username), comment.id);
    return c.json<ShareResponse>({ type: 'share', commentId: comment.id });
  } catch (error) {
    console.error(`Share error for post ${postId}:`, error);
    return c.json(err('Could not post your comment'), 500);
  }
});
