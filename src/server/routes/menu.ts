import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createDailyPost } from '../core/post';
import { MAPS } from '../../shared/maps';
import { TWISTS, todayKey } from '../../shared/daily';

export const menu = new Hono();

/** Moderator menu: create today's daily post, or jump to it if it already exists. */
menu.post('/post-create', async (c) => {
  try {
    const post = await createDailyPost();

    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: 'Failed to create post',
      },
      400
    );
  }
});

const DAY = 86_400_000;

/** Moderator menu: open the form for choosing a day's twist, map and message. */
menu.post('/schedule', (c) => {
  const tomorrow = new Date(Date.now() + DAY).toISOString().slice(0, 10);
  return c.json<UiResponse>({
    showForm: {
      name: 'scheduleDay',
      form: {
        title: 'Schedule a Duck Defense day',
        description: `Pick a day (today is ${todayKey()}, UTC) and what should be different about it. Leave twist and map on Automatic to keep the usual rotation.`,
        acceptLabel: 'Schedule',
        fields: [
          { type: 'string', name: 'date', label: 'Date (YYYY-MM-DD)', required: true, defaultValue: tomorrow },
          {
            type: 'select', name: 'twist', label: 'Twist', required: true, defaultValue: ['auto'],
            options: [{ label: 'Automatic', value: 'auto' }, ...TWISTS.map(t => ({ label: t.name, value: t.id }))],
          },
          {
            type: 'select', name: 'map', label: 'Map', required: true, defaultValue: ['auto'],
            options: [{ label: 'Automatic', value: 'auto' }, ...MAPS.map(m => ({ label: m.name, value: m.id }))],
          },
          { type: 'string', name: 'note', label: 'Message to players (optional, 90 characters)', helpText: 'Shown on the post splash screen.' },
        ],
      },
    },
  });
});