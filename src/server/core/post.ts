import { context, reddit, redis } from '@devvit/web/server';
import { dailyChallenge, parseOverride, shortDate, todayKey, type DayOverride } from '../../shared/daily';
import { decodeScore } from '../../shared/api';
import { FIRST_GOAL, bossHp, bossName, championLine, fmtNum, nextGoal, prevDay, scoreThreadText, type Yesterday } from '../../shared/community';
import { keys } from './keys';

type T1 = `t1_${string}`;
type T3 = `t3_${string}`;

/**
 * The single stickied comment that score comments reply to, as Reddit's user-action rules
 * require. Posted by the app account. On a new daily it opens with yesterday's champions;
 * older posts get a plain one on first use.
 */
export const ensureScoreThread = async (postId: T3, text?: string): Promise<T1> => {
  const existing = await redis.get(keys.scoreThread(postId));
  if (existing) return existing as T1;

  const comment = await reddit.submitComment({
    id: postId,
    text: text ?? '🏆 **Score thread**\n\nTap **Comment my score** after a run to post your result here.',
  });
  try {
    await comment.distinguish(true);                   // sticky; needs the app to be a subreddit moderator
  } catch (error) {
    console.error(`Could not sticky score thread on ${postId}:`, error);
  }
  await redis.set(keys.scoreThread(postId), comment.id);
  return comment.id;
};

/** A moderator's scheduled twist, map or note for date, if any. */
export async function loadOverride(date: string): Promise<DayOverride | undefined> {
  return parseOverride(await redis.hGetAll(keys.override(date)));
}

/** How yesterday's daily went: players, community total vs goal, and the top 3. Null if there was no post. */
async function yesterdayRecap(date: string): Promise<Yesterday | null> {
  const y = prevDay(date);
  const postId = await redis.get(keys.dailyPost(y));
  if (!postId) return null;
  const ch = dailyChallenge(y, await loadOverride(y));
  const [players, comm, top] = await Promise.all([
    redis.zCard(keys.board(postId)),
    redis.hGetAll(keys.community(postId)),
    redis.zRange(keys.board(postId), 0, 2, { by: 'rank', reverse: true }),
  ]);
  return {
    day: ch.day, map: ch.map.name, twist: ch.twist.name, players,
    geese: Number(comm.geese ?? 0), ducks: Number(comm.ducks ?? 0), goal: Number(comm.goal ?? FIRST_GOAL),
    champions: top.map(r => ({ username: r.member, ...decodeScore(r.score) })),
  };
}

/**
 * Create the daily challenge post for `date`, or return the existing one.
 * Redis maps each date to its post so the scheduler, install trigger and moderator menu
 * never create duplicates. The new post records yesterday's recap and today's community goal.
 */
export const createDailyPost = async (date = todayKey()) => {
  const existing = await redis.get(keys.dailyPost(date));
  if (existing) return { id: existing, created: false };

  const over = await loadOverride(date);
  const ch = dailyChallenge(date, over);
  const yesterday = await yesterdayRecap(date);
  const goal = bossHp(nextGoal(yesterday?.geese ?? null), ch.day);
  const sub = context.subredditName ?? 'this subreddit';
  const champ = yesterday?.champions[0];
  const recap = yesterday
    ? ` Yesterday r/${sub} popped ${fmtNum(yesterday.geese)} of ${fmtNum(yesterday.goal)} geese` +
      (champ ? `; champion u/${champ.username} (${championLine(champ)} on ${yesterday.map}).` : '.')
    : '';

  const post = await reddit.submitCustomPost({
    title: `Duck Defense ${ch.weekly ? 'Weekly' : 'Daily'} #${ch.day} (${shortDate(date)}): ${ch.twist.name} on ${ch.map.name}${ch.weekly ? `, boss ${bossName(ch.day)}` : ''}`,
    postData: { date, goal, yesterday, ...(over ? { override: over } : {}) },
    textFallback: { text: `Today's map: ${ch.map.name}. Today's twist: ${ch.twist.name}. ${ch.twist.desc}${ch.note ? ` Mods say: ${ch.note}` : ''}${recap}` },
  });
  await Promise.all([redis.set(keys.dailyPost(date), post.id), redis.hSet(keys.community(post.id), { goal: String(goal) })]);
  try {
    await ensureScoreThread(post.id, scoreThreadText(yesterday, sub, goal));
  } catch (error) {
    console.error(`Could not create score thread on ${post.id}:`, error);   // retried on first share
  }
  return { id: post.id, created: true };
};
