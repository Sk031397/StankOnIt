import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context, reddit, redis } from '@devvit/web/server';
import {
  CHALLENGES_PER_PLAYER_PER_DAY,
  CHALLENGES_PER_SUBREDDIT_PER_DAY,
  createChallengePost,
} from '../core/post';
import { keys } from '../core/keys';
import { TWISTS, todayKey } from '../../shared/daily';
import { parseIdentity } from '../../shared/community';

export const forms = new Hono();

const toast = (showToast: string) => ({ showToast }) satisfies UiResponse;
const first = (v: unknown) =>
  Array.isArray(v) ? String(v[0] ?? '') : typeof v === 'string' ? v : '';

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