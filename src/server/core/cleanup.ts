import { reddit, redis } from '@devvit/web/server';
import { ACCOUNT_CHECK_EVERY_MS, ACCOUNT_RECHECK_MISSED_MS, dueForCheck } from '../../shared/community';
import { keys } from './keys';

/**
 * Honour deletions, as Reddit's Devvit Rules require: when a post is deleted, everything the app stored about it goes,
 * and when a score comment is deleted, the share it recorded is forgotten.
 * Best scores on the all-time leaderboard are a player's own game result, not post content, so they stay.
 */

/** Forget a deleted post: its leaderboard, community boss, score thread, per-player records and hall-of-fame entry. */
export async function forgetPost(postId: string): Promise<void> {
  const size = await redis.zCard(keys.board(postId));
  const players = size ? await redis.zRange(keys.board(postId), 0, size - 1, { by: 'rank' }) : [];
  for (const { member: user } of players) {
    const commentId = await redis.get(keys.shared(postId, user));
    if (commentId) await redis.del(keys.sharedBy(commentId));
    await redis.del(keys.shared(postId, user), keys.lastRun(postId, user), keys.lastSave(postId, user));
  }

  // if this was a daily post, free its date and take that day out of the hall of fame
  const date = await redis.get(keys.postDate(postId));
  if (date) {
    if ((await redis.get(keys.dailyPost(date))) === postId) await redis.del(keys.dailyPost(date));
    const raw = await redis.hGet(keys.hof, date);
    if (raw) {
      try {
        const champion = (JSON.parse(raw) as { username?: string }).username;
        if (champion) await redis.zIncrBy(keys.hofWins, champion, -1);
      } catch {
        /* a damaged entry is removed below anyway */
      }
      await redis.hDel(keys.hof, [date]);
    }
  }
  await redis.del(keys.board(postId), keys.damage(postId), keys.community(postId), keys.scoreThread(postId), keys.postDate(postId));
}

/** A player deleted their score comment: forget it, so they can share again. */
export async function forgetComment(commentId: string): Promise<void> {
  const owner = await redis.get(keys.sharedBy(commentId));
  if (!owner) return;
  const [postId, user] = owner.split('|');
  if (postId && user) await redis.del(keys.shared(postId, user));
  await redis.del(keys.sharedBy(commentId));
}

/* ----- accounts that no longer exist ----- */

/** Remember that this player has data stored, so their account gets checked from time to time. */
export async function noteUser(username: string): Promise<void> {
  if ((await redis.zScore(keys.players, username)) === undefined) await redis.zAdd(keys.players, { member: username, score: 0 });
}

/** Remember a post the app made, so a removed account can be cleared from its records later. */
export async function notePost(postId: string): Promise<void> {
  await redis.zAdd(keys.posts, { member: postId, score: Date.now() });
}

/** Remove everything stored about a player whose account no longer exists. */
export async function forgetUser(user: string): Promise<void> {
  const posts = await redis.zRange(keys.posts, 0, -1, { by: 'rank' });
  for (const { member: postId } of posts) {
    await redis.zRem(keys.board(postId), [user]);
    await redis.zRem(keys.damage(postId), [user]);
    const commentId = await redis.get(keys.shared(postId, user));
    if (commentId) await redis.del(keys.sharedBy(commentId));
    await redis.del(keys.shared(postId, user), keys.lastRun(postId, user), keys.lastSave(postId, user));
  }
  await redis.zRem(keys.allTime, [user]);
  await redis.zRem(keys.hofWins, [user]);
  const days = await redis.hGetAll(keys.hof);
  for (const [date, raw] of Object.entries(days)) {
    try {
      if ((JSON.parse(raw) as { username?: string }).username === user) await redis.hDel(keys.hof, [date]);
    } catch {
      /* leave a damaged entry for the post cleanup */
    }
  }
  await redis.del(keys.streak(user), keys.loadout(user), keys.unlocks(user));
  await redis.zRem(keys.players, [user]);
  await redis.hDel(keys.playersMissed, [user]);
}

/**
 * Check a batch of players' accounts and clear the data of any that are gone. An account must be missing on two
 * checks a day apart before anything is removed, so a hiccup (or a returning account) never wipes someone's progress.
 * Suspended accounts look the same as deleted ones to the app, so they are cleared too.
 */
export async function sweepAccounts(): Promise<{ checked: number; removed: number; waiting: number }> {
  // players from before this check existed are added once, from the all-time board
  const [known, onBoard] = await Promise.all([redis.zCard(keys.players), redis.zCard(keys.allTime)]);
  if (known < onBoard) {
    for (const { member } of await redis.zRange(keys.allTime, 0, onBoard - 1, { by: 'rank' })) await noteUser(member);
  }

  const now = Date.now();
  const rows = await redis.zRange(keys.players, 0, now - ACCOUNT_CHECK_EVERY_MS, { by: 'score' });
  const due = dueForCheck(rows, now);
  let removed = 0, waiting = 0;
  for (const user of due) {
    try {
      const account = await reddit.getUserByUsername(user);
      if (account) {
        await redis.zAdd(keys.players, { member: user, score: now });
        await redis.hDel(keys.playersMissed, [user]);
      } else if ((await redis.hGet(keys.playersMissed, user)) === '1') {
        await forgetUser(user);
        removed++;
      } else {
        await redis.hSet(keys.playersMissed, { [user]: '1' });
        await redis.zAdd(keys.players, { member: user, score: now - ACCOUNT_CHECK_EVERY_MS + ACCOUNT_RECHECK_MISSED_MS }); // look again tomorrow
        waiting++;
      }
    } catch (error) {
      console.error(`Could not check u/${user}'s account (will retry next run):`, error); // an error is never treated as "deleted"
    }
  }
  return { checked: due.length, removed, waiting };
}