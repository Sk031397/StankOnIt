import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context, redis } from '@devvit/web/server';
import { createDailyPost } from '../core/post';
import { keys } from '../core/keys';
import { isDateKey, parseOverride, todayKey } from '../../shared/daily';

export const forms = new Hono();

const toast = (showToast: string) => ({ showToast }) satisfies UiResponse;
const first = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '');

/**
 * Submit of the moderator "Schedule a Duck Defense day" form. Saves the choices for that date;
 * the scheduler (or this call, for today) then builds the post from them. Days that already
 * have a post can't be changed, because players on it are already playing its rules.
 */
forms.post('/schedule', async (c) => {
  try {
    const v = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const date = first(v.date).trim(), today = todayKey();
    if (!isDateKey(date)) return c.json(toast('Use the date format YYYY-MM-DD.'));
    if (date < today) return c.json(toast('That day has already passed.'));
    if (Date.parse(date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z') > 60 * 86_400_000) return c.json(toast('Pick a day within the next 60 days.'));
    if (await redis.get(keys.dailyPost(date))) return c.json(toast(`${date} already has a post, so its rules can't change.`));

    const twist = first(v.twist), map = first(v.map);
    const over = parseOverride({
      twist: twist === 'auto' ? undefined : twist, map: map === 'auto' ? undefined : map, note: first(v.note),
    });
    await redis.del(keys.override(date));
    if (!over) return c.json(toast(`${date} will use the automatic twist and map.`));
    await redis.hSet(keys.override(date), Object.fromEntries(Object.entries(over).map(([k, val]) => [k, String(val)])));
    if (date === today) await createDailyPost(date);
    return c.json(toast(date === today ? `Today's post is up with your choices.` : `Saved. The ${date} post will use your choices at 09:00 UTC.`));
  } catch (error) {
    console.error(`Schedule form error in r/${context.subredditName}:`, error);
    return c.json(toast('Could not save that. Try again.'));
  }
});