import { Hono } from 'hono';
import type { OnAppInstallRequest, TriggerResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createDailyPost } from '../core/post';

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

/** Scheduler task `daily-stank-post` (devvit.json, 09:00 UTC): post today's challenge. */
triggers.post('/daily-post', async (c) => {
  try {
    const post = await createDailyPost();
    console.log(`Daily post ${post.created ? 'created' : 'already existed'}: ${post.id}`);
    return c.json({ status: 'success', postId: post.id }, 200);
  } catch (error) {
    console.error(`Error creating daily post: ${error}`);
    return c.json({ status: 'error', message: 'Failed to create daily post' }, 500);
  }
});
