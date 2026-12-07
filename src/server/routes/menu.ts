import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context, reddit, redis } from '@devvit/web/server';
import { keys } from '../core/keys';
import { DEFAULT_POST_HOUR, createChallengePost, createDailyPost, loadIdentitySettings } from '../core/post';
import { TIMEZONE_HEADER, localLabel, localSortKey, userTimezone, zoneName } from '../core/time';
import { MAPS } from '../../shared/maps';
import { TWISTS, dayNumber, todayKey } from '../../shared/daily';
import { isWeekly, prevDay } from '../../shared/community';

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
  // post hours are stored in UTC, but shown on the moderator's own clock (Devvit passes their timezone in a header)
  const tz = userTimezone(c.req.header(TIMEZONE_HEADER));
  const hours = Array.from({ length: 24 }, (_, h) => h)
    .sort((a, b) => localSortKey(tomorrow, a, tz).localeCompare(localSortKey(tomorrow, b, tz)))
    .map(h => ({ label: localLabel(tomorrow, h, tz) + (h === DEFAULT_POST_HOUR ? '  (usual)' : ''), value: String(h) }));
  return c.json<UiResponse>({
    showForm: {
      name: 'scheduleDay',
      form: {
        title: 'Schedule a Duck Defense day',
        description: `Pick a day (today is ${todayKey()}, UTC) and what should be different about it. Leave twist and map on Automatic to keep the usual rotation.`,
        acceptLabel: 'Schedule',
        fields: [
          {
            type: 'string',
            name: 'date',
            label: 'Date (YYYY-MM-DD)',
            required: true,
            defaultValue: tomorrow,
          },
          {
            type: 'select',
            name: 'twist',
            label: 'Twist',
            required: true,
            defaultValue: ['auto'],
            options: [
              { label: 'Automatic', value: 'auto' },
              ...TWISTS.map((t) => ({ label: t.name, value: t.id })),
            ],
          },
          {
            type: 'select',
            name: 'map',
            label: 'Map',
            required: true,
            defaultValue: ['auto'],
            options: [
              { label: 'Automatic', value: 'auto' },
              ...MAPS.map((m) => ({ label: m.name, value: m.id })),
            ],
          },
          {
            type: 'select',
            name: 'hour',
            label: 'Post at',
            helpText: `Your time (${zoneName(tomorrow, tz)}). The post goes up at the start of the hour.${tz === 'UTC' ? ' We could not read your timezone, so these are UTC.' : ''}`,
            required: true,
            options: hours,
            defaultValue: [String(DEFAULT_POST_HOUR)],
          },
          {
            type: 'string',
            name: 'note',
            label: 'Message to players (optional, 90 characters)',
            helpText: 'Shown on the post splash screen.',
          },
        ],
      },
    },
  });
});

/** Any member's menu: make a Duck Defense challenge post on a world and twist of their choice. */
menu.post('/challenge', (c) =>
  c.json<UiResponse>({
    showForm: {
      name: 'createChallenge',
      form: {
        title: 'Create a Duck Defense challenge',
        description:
          'A new post of the same game with its own leaderboard and community boss. Scores also count toward the all-time leaderboard. Challenges do not build daily streaks.',
        acceptLabel: 'Create post',
        fields: [
          {
            type: 'select',
            name: 'map',
            label: 'World',
            required: true,
            defaultValue: [MAPS[0]!.id],
            options: MAPS.map((m) => ({ label: m.name, value: m.id })),
          },
          {
            type: 'select',
            name: 'twist',
            label: 'Twist',
            required: true,
            defaultValue: ['auto'],
            options: [{ label: 'Surprise me', value: 'auto' }, ...TWISTS.map((t) => ({ label: t.name, value: t.id }))],
          },
          {
            type: 'string',
            name: 'note',
            label: 'Message to players (optional, 90 characters)',
            helpText: 'Shown on the post splash screen.',
          },
        ],
      },
    },
  })
);
/**
 * Moderator menu: create the example posts judges and new players can open: a Weekly (the most recent weekly day),
 * a Daily (the most recent ordinary day) and a Challenge. Safe to press again: each one is only created once.
 */
menu.post('/examples', async (c) => {
  try {
    const today = todayKey();
    let weekly: string | null = null, daily: string | null = null;
    for (let d = today, i = 0; i < 14; d = prevDay(d), i++) {
      const day = dayNumber(d);
      if (day < 1) break;                                           // before launch there is no Daily #N
      if (isWeekly(day) && !weekly) weekly = d;
      else if (!isWeekly(day) && !daily) daily = d;
      if (weekly && daily) break;
    }
    if (!weekly && !daily) return c.json<UiResponse>({ showToast: 'No days to show yet: the first daily starts on launch day.' });

    const made: string[] = [];
    let first: string | null = null;
    for (const [label, date] of [['Weekly', weekly], ['Daily', daily]] as const) {
      if (!date) continue;
      const post = await createDailyPost(date);
      first ??= post.id;
      made.push(`${label} (${date})${post.created ? '' : ' already existed'}`);
    }

    let challenge = await redis.get(keys.exampleChallenge);
    if (!challenge) {
      const by = (await reddit.getCurrentUsername()) ?? 'duckdefense';
      challenge = (await createChallengePost(by, { map: 'desert-oasis', twist: 'big-flock', note: 'Try the oasis: runners everywhere!' })).id;
      await redis.set(keys.exampleChallenge, challenge);
      made.push('Challenge');
    } else made.push('Challenge already existed');

    return c.json<UiResponse>({
      showToast: `Example posts: ${made.join(', ')}.`,
      navigateTo: `https://www.reddit.com/r/${context.subredditName}/comments/${(first ?? challenge).replace(/^t3_/, '')}`,
    });
  } catch (error) {
    console.error(`Example posts error in r/${context.subredditName}:`, error);
    return c.json<UiResponse>({ showToast: 'Could not create the example posts. Try again.' });
  }
});
/** Moderator menu: how this subreddit's posts look. New posts copy these settings when they are made. */
menu.post('/customize', async (c) => {
  const { identity, flair } = await loadIdentitySettings();
  const alias = Object.entries(identity?.alias ?? {});
  const twistOptions = [{ label: 'None', value: 'none' }, ...TWISTS.map((t) => ({ label: t.name, value: t.id }))];
  const slot = (n: number) => {
    const [id, a] = alias[n] ?? [];
    return [
      { type: 'select' as const, name: `aliasTwist${n}`, label: `Rename twist ${n + 1}`, options: twistOptions, defaultValue: [id ?? 'none'] },
      { type: 'string' as const, name: `aliasName${n}`, label: '   its new name (24 characters)', ...(a ? { defaultValue: a.n } : {}) },
      { type: 'string' as const, name: `aliasDesc${n}`, label: '   its description (100 characters)', ...(a?.d ? { defaultValue: a.d } : {}) },
    ];
  };
  return c.json<UiResponse>({
    showForm: {
      name: 'customizeLook',
      form: {
        title: `Make Duck Defense yours`,
        description: 'Applies to posts made from now on. Leave a field empty to use the default.',
        acceptLabel: 'Save',
        fields: [
          { type: 'string', name: 'boss', label: 'Community boss name (28 characters)', helpText: 'Default: a themed name. The weekly boss is named after your subreddit.', ...(identity?.boss ? { defaultValue: identity.boss } : {}) },
          { type: 'string', name: 'stand', label: 'Lemonade stand sign (26 characters)', helpText: `Default: r/${context.subredditName} Lemonade`, ...(identity?.stand ? { defaultValue: identity.stand } : {}) },
          { type: 'string', name: 'theme', label: 'A line players see on the title screen (80 characters)', ...(identity?.theme ? { defaultValue: identity.theme } : {}) },
          { type: 'boolean', name: 'flair', label: 'Give each day\'s champion the flair "Goose Slayer"', helpText: 'Replaces their current flair here. The app needs moderator permission to set flair.', defaultValue: flair },
          ...slot(0),
          ...slot(1),
          ...slot(2),
        ],
      },
    },
  });
});