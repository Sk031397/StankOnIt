import { Hono } from 'hono';
import type {
  OnAppInstallRequest,
  OnCommentCreateRequest,
  OnCommentDeleteRequest,
  OnPostDeleteRequest,
  TriggerResponse,
} from '@devvit/web/shared';
import { context, reddit, redis } from '@devvit/web/server';
import { mapById } from '../../shared/maps';
import { DEFAULT_POST_HOUR, createDailyPost } from '../core/post';
import { keys } from '../core/keys';
import { forgetComment, forgetPost, sweepAccounts } from '../core/cleanup';
import { todayKey } from '../../shared/daily';

export const triggers = new Hono();

triggers.post('/on-app-install', async (c) => {
  try {
    const post = await createDailyPost();
    const input = await c.req.json<OnAppInstallRequest>();

    return c.json<TriggerResponse>(
      {
        status: 'success',
        message: `Daily post ${post.id} ready in subreddit ${context.subredditName} (trigger: ${input.type})`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<TriggerResponse>(
      {
        status: 'error',
        message: 'Failed to create post',
      },
      400
    );
  }
});

/** Scheduler task `daily-post` (devvit.json, hourly): post today's challenge once its hour has come (9 UTC by default, or the hour a moderator chose in the schedule form). A missed run is caught up by the next one. */
triggers.post('/daily-post', async (c) => {
  try {
    const date = todayKey(), hour = Number((await redis.get(keys.hour(date))) ?? DEFAULT_POST_HOUR);
    if (new Date().getUTCHours() < hour) return c.json({ status: 'success', waiting: `posting at ${hour}:00 UTC` }, 200);
    const post = await createDailyPost(date);
    console.log(
      `Daily post ${post.created ? 'created' : 'already existed'}: ${post.id}`
    );
    return c.json({ status: 'success', postId: post.id }, 200);
  } catch (error) {
    console.error(`Error creating daily post: ${error}`);
    return c.json(
      { status: 'error', message: 'Failed to create daily post' },
      500
    );
  }
});

/** A post was deleted: forget everything stored about it. */
triggers.post('/on-post-delete', async (c) => {
  try {
    const input = await c.req.json<OnPostDeleteRequest>();
    await forgetPost(input.postId);
    return c.json<TriggerResponse>({ status: 'success', message: `Forgot post ${input.postId}` }, 200);
  } catch (error) {
    console.error(`Error cleaning up a deleted post: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to clean up' }, 500);
  }
});

/** A comment was deleted: if it was a shared score, free that share. */
triggers.post('/on-comment-delete', async (c) => {
  try {
    const input = await c.req.json<OnCommentDeleteRequest>();
    await forgetComment(input.commentId);
    return c.json<TriggerResponse>({ status: 'success', message: `Forgot comment ${input.commentId}` }, 200);
  } catch (error) {
    console.error(`Error cleaning up a deleted comment: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Failed to clean up' }, 500);
  }
});
/** Scheduler task `account-cleanup` (devvit.json, daily): clear the data of players whose Reddit accounts no longer exist. */
triggers.post('/account-cleanup', async (c) => {
  try {
    const result = await sweepAccounts();
    console.log(`Account cleanup: checked ${result.checked}, removed ${result.removed}, waiting on a second check ${result.waiting}`);
    return c.json({ status: 'success', ...result }, 200);
  } catch (error) {
    console.error(`Error in account cleanup: ${error}`);
    return c.json({ status: 'error', message: 'Account cleanup failed' }, 500);
  }
});
/** Replies that accept a score comment's "Can you beat it?". */
const YES = /^\s*(y|yes+|yea+h?|yep|yup|sure|ok(ay)?|bring it( on)?|challenge accepted|i can|let'?s go)\s*[.!]*\s*$/i;

/**
 * A new comment: if it says "yes" in reply to a score comment, that player has taken the score on. Save the challenge
 * for them (their next Play on the post starts in that world, with the challenge banner) and reply to tell them.
 */
triggers.post('/on-comment-create', async (c) => {
  try {
    const input = await c.req.json<OnCommentCreateRequest>();
    const comment = input.comment, who = input.author?.name;
    if (!comment || !who || !comment.parentId?.startsWith('t1_') || !YES.test(comment.body ?? '')) return c.json({ status: 'success' }, 200);
    const score = await redis.hGetAll(keys.scoreComment(comment.parentId));
    if (!score.user || score.user === who) return c.json({ status: 'success' }, 200); // not a score comment, or their own
    const world = mapById(score.world ?? '');
    if (!world) return c.json({ status: 'success' }, 200);
    const rival = { user: score.user, round: Number(score.round), kills: Number(score.kills), won: score.won === '1', lives: Number(score.lives), world: world.id };
    await redis.set(keys.accepted(who), JSON.stringify(rival), { expiration: new Date(Date.now() + 86_400_000) });
    const target = rival.won ? `win with ${rival.lives} lives left and ${rival.kills} geese` : `round ${rival.round} with ${rival.kills} geese`;
    await reddit.submitComment({
      id: comment.id as `t1_${string}`,
      text: `Challenge accepted, u/${who}! Open the post and press **Play**: you'll start on **${world.name}**, trying to beat u/${rival.user}'s ${target}.`,
    });
    return c.json({ status: 'success' }, 200);
  } catch (error) {
    console.error(`Error handling a reply: ${error}`);
    return c.json({ status: 'error', message: 'Failed to handle the reply' }, 500);
  }
});