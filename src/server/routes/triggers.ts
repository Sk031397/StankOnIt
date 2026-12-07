import { Hono } from 'hono';
import type { OnAppInstallRequest, TriggerResponse } from '@devvit/web/shared';
import { context, redis } from '@devvit/web/server';
import { DEFAULT_POST_HOUR, createDailyPost } from '../core/post';
import { keys } from '../core/keys';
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

/** Scheduler task `daily-stank-post` (devvit.json, hourly): post today's challenge once its hour has come (9 UTC by default, or the hour a moderator chose in the schedule form). A missed run is caught up by the next one. */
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
