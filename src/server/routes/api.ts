import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import {
  MAX_ROUND,
  decodeScore,
  encodeScore,
  type ErrorResponse,
  type HallEntry,
  type HallResponse,
  type LeaderboardResponse,
  type ScoreEntry,
  type ShareResponse,
  type Standing,
  type LoadoutRequest,
  type StatusResponse,
  type StreakInfo,
  type SubmitScoreRequest,
  type SubmitScoreResponse,
} from '../../shared/api';
import {
  challengeTag,
  dailyChallenge,
  isDateKey,
  maxKills,
  parseOverride,
  todayKey,
} from '../../shared/daily';
import {
  FIRST_GOAL,
  STREAK_REWARDS,
  activeStreak,
  bossTitle,
  isCosmetic,
  isMainDuck,
  nextReward,
  parseIdentity,
  nextStreak,
  rewardFor,
  type Community,
  type Cosmetic,
  type Loadout,
  type Streak,
  type Yesterday,
} from '../../shared/community';
import { ensureScoreThread } from '../core/post';
import { keys } from '../core/keys';

export const api = new Hono();

const TOP = 8;
const MAX_DUCKS = 150; // more than fit on any island
const MIN_RUN_MS = 20_000; // a real 10-round run takes minutes; blocks replayed/spammed submissions

/** This post's challenge. Daily posts store their date in postData; anything else uses today. */
function challenge() {
  const date = context.postData?.date;
  return dailyChallenge(
    isDateKey(date) ? date : todayKey(),
    parseOverride(context.postData?.override),
    postIdentity()?.alias
  );
}

/** What this post's moderators set up (boss name, sign text, twist names), copied into the post when it was made. */
function postIdentity() {
  return parseIdentity(context.postData?.identity);
}

const err = (message: string): ErrorResponse => ({ status: 'error', message });

/* ----- streaks ----- */
async function getStreak(user: string): Promise<Streak | null> {
  const h = await redis.hGetAll(keys.streak(user));
  return h.last
    ? { last: h.last, count: Number(h.count ?? 0), best: Number(h.best ?? 0) }
    : null;
}
function streakInfo(s: Streak | null): StreakInfo {
  const today = todayKey(),
    best = s?.best ?? 0,
    next = nextReward(best);
  return {
    count: activeStreak(s, today),
    best,
    playedToday: s?.last === today,
    reward: rewardFor(best)?.id ?? 'none',
    next: next ? { days: next.days, name: next.name, emoji: next.emoji } : null,
  };
}

/* ----- community goal ----- */
async function community(postId: string): Promise<Community> {
  const [h, players, dmg] = await Promise.all([
    redis.hGetAll(keys.community(postId)),
    redis.zCard(keys.board(postId)),
    redis.zRange(keys.damage(postId), 0, 2, { by: 'rank', reverse: true }),
  ]);
  const fromPost = Number(context.postData?.goal ?? 0),
    ch = challenge();
  return {
    bossName: bossTitle(postIdentity(), context.subredditName, ch.day, ch.weekly),
    weekly: ch.weekly,
    slayer: h.slayer ?? null,
    topDamage: dmg.map((r) => ({ username: r.member, damage: r.score })),
    geese: Number(h.geese ?? 0),
    ducks: Number(h.ducks ?? 0),
    runs: Number(h.runs ?? 0),
    players,
    goal: Number(h.goal ?? 0) || fromPost || FIRST_GOAL,
    subreddit: context.subredditName ?? '',
  };
}

/** Credit this run's geese as boss damage, and remember who landed the final blow. */
async function recordBossHit(
  postId: string,
  user: string,
  kills: number,
  total: number
) {
  if (kills > 0) await redis.zIncrBy(keys.damage(postId), user, kills);
  const goal =
    Number((await redis.hGet(keys.community(postId), 'goal')) ?? 0) ||
    Number(context.postData?.goal ?? 0) ||
    FIRST_GOAL;
  if (total >= goal && total - kills < goal)
    await redis.hSet(keys.community(postId), { slayer: user });
}

/* ----- outfits: streak rewards, boss rewards, and what the player chose to wear ----- */

/**
 * Boss rewards are granted lazily: once this post's boss is down, anyone with damage on it
 * gets the Snoo duck (and the halo on a Weekly post) the next time the server sees them.
 * Returns the outfits granted just now.
 */
async function grantBossRewards(
  postId: string,
  user: string
): Promise<Cosmetic[]> {
  const [h, dmg] = await Promise.all([
    redis.hGetAll(keys.community(postId)),
    redis.zScore(keys.damage(postId), user),
  ]);
  const goal =
    Number(h.goal ?? 0) || Number(context.postData?.goal ?? 0) || FIRST_GOAL;
  if (Number(h.geese ?? 0) < goal || !dmg) return [];
  const earned: Cosmetic[] = challenge().weekly ? ['snoo', 'halo'] : ['snoo'];
  const owned = await redis.hGetAll(keys.unlocks(user));
  const fresh = earned.filter((id) => !owned[id]);
  if (fresh.length)
    await redis.hSet(
      keys.unlocks(user),
      Object.fromEntries(fresh.map((id) => [id, '1']))
    );
  return fresh;
}

async function getLoadout(
  user: string,
  streak: Streak | null
): Promise<Loadout> {
  const [owned, saved] = await Promise.all([
    redis.hGetAll(keys.unlocks(user)),
    redis.hGetAll(keys.loadout(user)),
  ]);
  const fromStreak = STREAK_REWARDS.filter(
    (r) => (streak?.best ?? 0) >= r.days
  ).map((r) => r.id);
  const unlocked = [
    ...new Set<Cosmetic>([
      'none',
      ...fromStreak,
      ...Object.keys(owned).filter(isCosmetic),
    ]),
  ];
  // players who never chose keep the old behaviour: best streak reward on every duck
  const best = rewardFor(streak?.best ?? 0)?.id ?? 'none';
  const outfit =
    isCosmetic(saved.outfit) && unlocked.includes(saved.outfit)
      ? saved.outfit
      : best;
  return {
    unlocked,
    outfit,
    main: isMainDuck(saved.main) ? saved.main : 'all',
  };
}

/* ----- leaderboards ----- */
async function top(key: string): Promise<ScoreEntry[]> {
  const rows = await redis.zRange(key, 0, TOP - 1, {
    by: 'rank',
    reverse: true,
  });
  const streaks = await Promise.all(rows.map((r) => getStreak(r.member)));
  const today = todayKey();
  return rows.map((r, i) => ({
    rank: i + 1,
    username: r.member,
    ...decodeScore(r.score),
    streak: activeStreak(streaks[i] ?? null, today),
  }));
}

/** Rank counted from the top (1 = best). Ties share the order Redis gives them. */
async function standing(key: string, user: string): Promise<Standing | null> {
  const [score, asc, size] = await Promise.all([
    redis.zScore(key, user),
    redis.zRank(key, user),
    redis.zCard(key),
  ]);
  if (score === undefined || asc === undefined) return null;
  return { rank: size - asc, ...decodeScore(score) };
}

/** Keep only a player's best run: write the new score only if it beats the stored one. */
async function keepBest(
  key: string,
  user: string,
  score: number
): Promise<boolean> {
  const old = await redis.zScore(key, user);
  if (old !== undefined && old >= score) return false;
  await redis.zAdd(key, { member: user, score });
  return true;
}

/** Validate a run against this post's rules so impossible scores never reach the board. */
function parseRun(body: unknown): SubmitScoreRequest | null {
  if (typeof body !== 'object' || body === null) return null;
  const { round, kills, won, lives, ducks } = body as Record<string, unknown>;
  if (
    ![round, kills, lives, ducks].every(Number.isInteger) ||
    typeof won !== 'boolean'
  )
    return null;
  const r = round as number,
    k = kills as number,
    l = lives as number,
    d = ducks as number,
    rules = challenge().rules;
  if (
    r < 0 ||
    r > MAX_ROUND ||
    k < 0 ||
    k > maxKills(r, rules) ||
    d < 0 ||
    d > MAX_DUCKS
  )
    return null;
  if (won ? r !== MAX_ROUND || l < 1 || l > rules.lives : l !== 0) return null;
  return { round: r, kills: k, won, lives: l, ducks: d };
}

/** Splash and game: the player, this post's community goal, streak and yesterday's recap. */
api.get('/status', async (c) => {
  const { postId } = context;
  if (!postId) return c.json(err('postId is required'), 400);
  try {
    const username = (await reddit.getCurrentUsername()) ?? null;
    if (username)
      await grantBossRewards(postId, username).catch((e) =>
        console.error('Boss reward error:', e)
      );
    const [comm, streak] = await Promise.all([
      community(postId),
      username ? getStreak(username) : null,
    ]);
    const y = context.postData?.yesterday;
    return c.json<StatusResponse>({
      type: 'status',
      username,
      community: comm,
      streak: username ? streakInfo(streak) : null,
      yesterday:
        y && typeof y === 'object' ? (y as unknown as Yesterday) : null,
      loadout: username ? await getLoadout(username, streak) : null,
    });
  } catch (error) {
    console.error(`Status error for post ${postId}:`, error);
    return c.json(err('Could not load status'), 500);
  }
});

api.get('/leaderboard', async (c) => {
  const { postId } = context;
  if (!postId) return c.json(err('postId is required'), 400);
  try {
    const username = (await reddit.getCurrentUsername()) ?? null;
    const [daily, allTime, myDaily, myAll, comm] = await Promise.all([
      top(keys.board(postId)),
      top(keys.allTime),
      username ? standing(keys.board(postId), username) : null,
      username ? standing(keys.allTime, username) : null,
      community(postId),
    ]);
    return c.json<LeaderboardResponse>({
      type: 'leaderboard',
      username,
      daily,
      allTime,
      me: { daily: myDaily, allTime: myAll },
      community: comm,
    });
  } catch (error) {
    console.error(`Leaderboard error for post ${postId}:`, error);
    return c.json(err('Could not load the leaderboard'), 500);
  }
});

api.post('/score', async (c) => {
  const { postId } = context;
  if (!postId) return c.json(err('postId is required'), 400);
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json(err('Log in to Reddit to save your score'), 401);

  const run = parseRun(await c.req.json().catch(() => null));
  if (!run) return c.json(err('Invalid score'), 400);

  try {
    const last = Number((await redis.get(keys.lastRun(postId, username))) ?? 0);
    if (Date.now() - last < MIN_RUN_MS)
      return c.json(err('Slow down: that run was too quick to count'), 429);
    await redis.set(keys.lastRun(postId, username), String(Date.now()), {
      expiration: new Date(Date.now() + 86_400_000),
    });

    const score = encodeScore(run),
      ch = challenge();
    const [newDailyBest, newAllTimeBest, prevStreak] = await Promise.all([
      keepBest(keys.board(postId), username, score),
      keepBest(keys.allTime, username, score),
      getStreak(username),
      // every run counts toward the community goal, not just personal bests
      redis
        .hIncrBy(keys.community(postId), 'geese', run.kills)
        .then((total) => recordBossHit(postId, username, run.kills, total)),
      redis.hIncrBy(keys.community(postId), 'ducks', run.ducks),
      redis.hIncrBy(keys.community(postId), 'runs', 1),
    ]);

    // streak: only a run on today's daily post starts or extends it
    const updated = nextStreak(prevStreak, ch.custom ? 'challenge' : ch.date, todayKey()); // challenge posts never build streaks
    if (updated)
      await redis.hSet(keys.streak(username), {
        last: updated.last,
        count: String(updated.count),
        best: String(updated.best),
      });
    const before = rewardFor(prevStreak?.best ?? 0),
      after = rewardFor(updated?.best ?? prevStreak?.best ?? 0);

    const bossUnlocks = await grantBossRewards(postId, username).catch(
      (e): Cosmetic[] => {
        console.error('Boss reward error:', e);
        return [];
      }
    );
    const [daily, allTime, shared, comm, loadout] = await Promise.all([
      standing(keys.board(postId), username),
      standing(keys.allTime, username),
      redis.get(keys.shared(postId, username)),
      community(postId),
      getLoadout(username, updated ?? prevStreak),
    ]);
    return c.json<SubmitScoreResponse>({
      type: 'score',
      username,
      newDailyBest,
      newAllTimeBest,
      daily: daily!,
      allTime: allTime!,
      shared: !!shared,
      community: comm,
      loadout,
      bossUnlocks,
      streak: {
        ...streakInfo(updated ?? prevStreak),
        extended: !!updated,
        unlocked:
          after && after.id !== before?.id
            ? { name: after.name, emoji: after.emoji }
            : null,
      },
    });
  } catch (error) {
    console.error(`Score error for post ${postId}:`, error);
    await redis.del(keys.lastRun(postId, username)).catch(() => undefined); // a failed save must not block the retry
    return c.json(err('Could not save your score'), 500);
  }
});

/**
 * Post the player's best run as a reply to the post's stickied score thread, from their
 * own account. Only called from an explicit button tap. The text is built here from the
 * stored score, never from client input, and each player can share once per post.
 */
api.post('/share', async (c) => {
  const { postId } = context;
  if (!postId) return c.json(err('postId is required'), 400);
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json(err('Log in to Reddit to share'), 401);

  try {
    if (await redis.get(keys.shared(postId, username)))
      return c.json(err('Already shared on this post'), 409);
    const me = await standing(keys.board(postId), username);
    if (!me) return c.json(err('Play a run first'), 400);

    const ch = challenge();
    const result = me.won
      ? `I survived all ${MAX_ROUND} rounds with ${me.lives} ${me.lives === 1 ? 'life' : 'lives'} left and popped ${me.kills} geese!`
      : `I held the pond until round ${me.round} and popped ${me.kills} geese.`;
    const text =
      `🦆 **Duck Defense ${challengeTag(ch)}: ${ch.twist.name} on ${ch.map.name}**\n\n` +
      `${result} That's #${me.rank} on today's leaderboard. Can you beat it?`;

    const thread = await ensureScoreThread(postId);
    const comment = await reddit.submitComment({
      id: thread,
      text,
      runAs: 'USER',
    });
    await redis.set(keys.shared(postId, username), comment.id);
    return c.json<ShareResponse>({ type: 'share', commentId: comment.id });
  } catch (error) {
    console.error(`Share error for post ${postId}:`, error);
    return c.json(err('Could not post your comment'), 500);
  }
});

/** Save the outfit and main duck. Only outfits the player has unlocked are accepted. */
api.post('/loadout', async (c) => {
  const username = await reddit.getCurrentUsername();
  if (!username) return c.json(err('Log in to Reddit to save your look'), 401);
  const body = (await c.req
    .json()
    .catch(() => null)) as Partial<LoadoutRequest> | null;
  if (!body || !isCosmetic(body.outfit) || !isMainDuck(body.main))
    return c.json(err('Invalid loadout'), 400);
  try {
    const current = await getLoadout(username, await getStreak(username));
    if (!current.unlocked.includes(body.outfit))
      return c.json(err('That outfit is still locked'), 403);
    await redis.hSet(keys.loadout(username), {
      outfit: body.outfit,
      main: body.main,
    });
    return c.json<Loadout>({
      ...current,
      outfit: body.outfit,
      main: body.main,
    });
  } catch (error) {
    console.error('Loadout error:', error);
    return c.json(err('Could not save your look'), 500);
  }
});

/** The hall of fame: the last ten daily champions, and the players who have won the most days. */
api.get('/hall', async (c) => {
  try {
    const [days, wins] = await Promise.all([
      redis.hGetAll(keys.hof),
      redis.zRange(keys.hofWins, 0, 4, { by: 'rank', reverse: true }),
    ]);
    const recent: HallEntry[] = [];
    for (const raw of Object.values(days)) {
      try { recent.push(JSON.parse(raw) as HallEntry); } catch { /* skip a damaged entry */ }
    }
    recent.sort((x, y) => y.date.localeCompare(x.date));
    return c.json<HallResponse>({
      type: 'hall',
      recent: recent.slice(0, 10),
      wins: wins.map((w) => ({ username: w.member, wins: w.score })),
    });
  } catch (error) {
    console.error('Hall error:', error);
    return c.json(err('Could not load the hall of fame'), 500);
  }
});