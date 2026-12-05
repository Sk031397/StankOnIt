import { reddit, redis } from '@devvit/web/server';
import { dailyChallenge, shortDate, todayKey } from '../../shared/daily';

type T1 = `t1_${string}`;
type T3 = `t3_${string}`;

/**
 * The single stickied comment that score comments reply to, as Reddit's user-action
 * rules require. Posted by the app account; created on first use for older posts.
 */
export const ensureScoreThread = async (postId: T3): Promise<T1> => {
  const key = `daily:thread:${postId}`;
  const existing = await redis.get(key);
  if (existing) return existing as T1;

  const comment = await reddit.submitComment({
    id: postId,
    text: '🏆 **Score thread**\n\nTap **Comment my score** after a run to post your result here.',
  });
  try {
    await comment.distinguish(true);                   // sticky; needs the app to be a subreddit moderator
  } catch (error) {
    console.error(`Could not sticky score thread on ${postId}:`, error);
  }
  await redis.set(key, comment.id);
  return comment.id;
};

/**
 * Create the daily challenge post for `date`, or return the existing one.
 * Redis maps each date to its post so the scheduler, install trigger and
 * moderator menu never create duplicates for the same day.
 */
export const createDailyPost = async (date = todayKey()) => {
  const key = `daily:${date}:post`;
  const existing = await redis.get(key);
  if (existing) return { id: existing, created: false };

  const ch = dailyChallenge(date);
  const post = await reddit.submitCustomPost({
    title: `Duck Defense Daily #${ch.day} (${shortDate(date)}): ${ch.twist.name} on ${ch.map.name}`,
    postData: { date },
    textFallback: { text: `Today's map: ${ch.map.name}. Today's twist: ${ch.twist.name}. ${ch.twist.desc}` },
  });
  await redis.set(key, post.id);
  try {
    await ensureScoreThread(post.id);
  } catch (error) {
    console.error(`Could not create score thread on ${post.id}:`, error);   // retried on first share
  }
  return { id: post.id, created: true };
};
