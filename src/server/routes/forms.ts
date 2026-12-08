import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context, reddit, redis } from '@devvit/web/server';
import {
  CHALLENGES_PER_PLAYER_PER_DAY,
  CHALLENGES_PER_SUBREDDIT_PER_DAY,
  DEFAULT_POST_HOUR,
  createChallengePost,
  createDailyPost,
} from '../core/post';
import { TIMEZONE_HEADER, localLabel, userTimezone, zoneName } from '../core/time';
import { keys } from '../core/keys';
import { TWISTS, isDateKey, parseOverride, todayKey } from '../../shared/daily';
import { parseIdentity } from '../../shared/community';

export const forms = new Hono();

const toast = (showToast: string) => ({ showToast }) satisfies UiResponse;
const first = (v: unknown) =>
  Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '';

/**
 * Submit of the moderator "Schedule a Duck Defense day" form. Saves the choices for that date;
 * the scheduler (or this call, for today) then builds the post from them. Days that already
 * have a post can't be changed, because players on it are already playing its rules.
 */
forms.post('/schedule', async (c) => {
  try {
    const v = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const date = first(v.date).trim(),
      today = todayKey();
    if (!isDateKey(date))
      return c.json(toast('Use the date format YYYY-MM-DD.'));
    if (date < today) return c.json(toast('That day has already passed.'));
    if (
      Date.parse(date + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z') >
      60 * 86_400_000
    )
      return c.json(toast('Pick a day within the next 60 days.'));
    if (await redis.get(keys.dailyPost(date)))
      return c.json(
        toast(`${date} already has a post, so its rules can't change.`)
      );

    const twist = first(v.twist),
      map = first(v.map);
    const over = parseOverride({
      twist: twist === 'auto' ? undefined : twist,
      map: map === 'auto' ? undefined : map,
      note: first(v.note),
    });
    const hourIn = Number(first(v.hour) || DEFAULT_POST_HOUR);
    if (!Number.isInteger(hourIn) || hourIn < 0 || hourIn > 23) return c.json(toast('Pick a time from the list.'));
    await redis.set(keys.hour(date), String(hourIn));
    const tz = userTimezone(c.req.header(TIMEZONE_HEADER));
    const hh = `${localLabel(date, hourIn, tz)} ${zoneName(date, tz)}`;               // the moderator's own clock, for the confirmation message
    const dueNow = date === today && new Date().getUTCHours() >= hourIn;
    await redis.del(keys.override(date));
    if (!over)
      return c.json(toast(`${date} will use the automatic twist and map, posted at ${hh}.`));
    await redis.hSet(
      keys.override(date),
      Object.fromEntries(
        Object.entries(over).map(([k, val]) => [k, String(val)])
      )
    );
    if (dueNow) await createDailyPost(date);
    return c.json(
      toast(
        dueNow
          ? `Today's post is up with your choices.`
          : `Saved. The ${date} post will use your choices and go up at ${hh}.`
      )
    );
  } catch (error) {
    console.error(`Schedule form error in r/${context.subredditName}:`, error);
    return c.json(toast('Could not save that. Try again.'));
  }
});

/**
 * Submit of the "Create a Duck Defense challenge" form, open to every member. Limits keep it from being spammed:
 * a few posts per player and a cap for the whole subreddit each (UTC) day.
 */
forms.post('/challenge', async (c) => {
  const today = todayKey();
  let username: string | undefined, mineKey = '', allKey = '';
  try {
    username = (await reddit.getCurrentUsername()) ?? undefined;
    if (!username) return c.json(toast('Log in to Reddit to create a challenge.'));
    const v = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const map = first(v.map), twist = first(v.twist); // no free text: members pick from the lists only

    mineKey = keys.challengesBy(username, today);
    allKey = keys.challengesAll(today);
    const mine = await redis.incrBy(mineKey, 1);
    const all = await redis.incrBy(allKey, 1);
    await Promise.all([redis.expire(mineKey, 172_800), redis.expire(allKey, 172_800)]);
    if (mine > CHALLENGES_PER_PLAYER_PER_DAY || all > CHALLENGES_PER_SUBREDDIT_PER_DAY) {
      await Promise.all([redis.incrBy(mineKey, -1), redis.incrBy(allKey, -1)]);
      return c.json(
        toast(
          mine > CHALLENGES_PER_PLAYER_PER_DAY
            ? `You can create ${CHALLENGES_PER_PLAYER_PER_DAY} challenges a day. Try again tomorrow.`
            : 'This subreddit has hit its challenge limit for today. Try again tomorrow.'
        )
      );
    }

    const post = await createChallengePost(username, { twist: twist === 'auto' ? undefined : twist, map });
    return c.json<UiResponse>({
      showToast: 'Challenge created!',
      navigateTo: `https://www.reddit.com/r/${context.subredditName}/comments/${post.id.replace(/^t3_/, '')}`,
    });
  } catch (error) {
    console.error(`Challenge form error in r/${context.subredditName}:`, error);
    if (mineKey && allKey) await Promise.all([redis.incrBy(mineKey, -1), redis.incrBy(allKey, -1)]).catch(() => undefined);   // a failed post must not use up the player's allowance
    return c.json(toast('Could not create the challenge. Try again.'));
  }
});
/** Submit of the "Make Duck Defense yours" form: save how this subreddit's new posts should look. */
forms.post('/customize', async (c) => {
  try {
    const v = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const alias: Record<string, { n: string; d: string }> = {};
    for (let i = 0; i < 3; i++) {
      const id = first(v[`aliasTwist${i}`]), n = first(v[`aliasName${i}`]).trim();
      if (id && id !== 'none' && TWISTS.some((t) => t.id === id) && n) alias[id] = { n, d: first(v[`aliasDesc${i}`]).trim() };
    }
    const id = parseIdentity({ boss: first(v.boss), stand: first(v.stand), theme: first(v.theme), alias });
    await redis.del(keys.identity);
    const fields: Record<string, string> = {};
    if (id?.boss) fields.boss = id.boss;
    if (id?.stand) fields.stand = id.stand;
    if (id?.theme) fields.theme = id.theme;
    if (id?.alias) fields.alias = JSON.stringify(id.alias);
    if (Object.keys(fields).length) await redis.hSet(keys.identity, fields);
    return c.json(toast('Saved. New posts will use these settings.'));
  } catch (error) {
    console.error(`Customize form error in r/${context.subredditName}:`, error);
    return c.json(toast('Could not save that. Try again.'));
  }
});