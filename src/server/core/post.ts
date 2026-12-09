import { context, reddit, redis } from '@devvit/web/server';
import {
  TWISTS,
  dailyChallenge,
  parseOverride,
  shortDate,
  todayKey,
  type DayOverride,
} from '../../shared/daily';
import { decodeScore } from '../../shared/api';
import {
  FIRST_GOAL,
  bossHp,
  bossTitle,
  championLine,
  fmtNum,
  nextGoal,
  parseIdentity,
  prevDay,
  scoreThreadText,
  type PostIdentity,
  type Yesterday,
} from '../../shared/community';
import { keys } from './keys';
import { notePost } from './cleanup';

type T1 = `t1_${string}`;
type T3 = `t3_${string}`;

/**
 * The single stickied comment that score comments reply to, as Reddit's user-action rules
 * require. Posted by the app account. On a new daily it opens with yesterday's champions;
 * older posts get a plain one on first use.
 */
export const ensureScoreThread = async (
  postId: T3,
  text?: string
): Promise<T1> => {
  const existing = await redis.get(keys.scoreThread(postId));
  if (existing) return existing as T1;

  const comment = await reddit.submitComment({
    id: postId,
    text:
      text ??
      '🏆 **Score thread**\n\nTap **Comment my score** after a run to post your result here.',
  });
  try {
    await comment.distinguish(true); // sticky; needs the app to be a subreddit moderator
  } catch (error) {
    console.error(`Could not sticky score thread on ${postId}:`, error);
  }
  await redis.set(keys.scoreThread(postId), comment.id);
  return comment.id;
};

/** A moderator's scheduled twist, map or note for date, if any. */
export async function loadOverride(
  date: string
): Promise<DayOverride | undefined> {
  return parseOverride(await redis.hGetAll(keys.override(date)));
}

/** How yesterday's daily went: players, community total vs goal, and the top 3. Null if there was no post. */
async function yesterdayRecap(date: string): Promise<Yesterday | null> {
  const y = prevDay(date);
  const postId = await redis.get(keys.dailyPost(y));
  if (!postId) return null;
  const ch = dailyChallenge(y, await loadOverride(y));
  const [players, comm, top] = await Promise.all([
    redis.zCard(keys.board(postId)),
    redis.hGetAll(keys.community(postId)),
    redis.zRange(keys.board(postId), 0, 2, { by: 'rank', reverse: true }),
  ]);
  return {
    day: ch.day,
    map: ch.map.name,
    twist: ch.twist.name,
    players,
    geese: Number(comm.geese ?? 0),
    ducks: Number(comm.ducks ?? 0),
    goal: Number(comm.goal ?? FIRST_GOAL),
    champions: top.map((r) => ({
      username: r.member,
      ...decodeScore(r.score),
    })),
  };
}

/**
 * Create the daily challenge post for `date`, or return the existing one.
 * Redis maps each date to its post so the scheduler, install trigger and moderator menu
 * never create duplicates. The new post records yesterday's recap and today's community goal.
 */
/** The UTC hour (0..23) a day's daily goes up: picked at random from the date, so it is the same every time it is asked. */
export function postHour(date: string): number {
  let h = 2166136261;
  for (const ch of 'duck-defense:hour:' + date) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % 24;
}
const hh = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? 'AM' : 'PM'}`;

export const createDailyPost = async (date = todayKey()) => {
  const existing = await redis.get(keys.dailyPost(date));
  if (existing) return { id: existing, created: false };

  let over = await loadOverride(date);
  if (!over?.twist) {
    const voted = await resolveTwistVote(date); // the community picked it in yesterday's post
    if (voted) over = parseOverride({ ...over, twist: voted, voted: true });
  }
  const yesterday = await yesterdayRecap(date);
  const settings = await loadIdentitySettings();
  const identity = parseIdentity({ ...settings.identity, honor: yesterday?.champions[0]?.username });
  const ch = dailyChallenge(date, over, identity?.alias);
  const sub = context.subredditName ?? 'this subreddit';
  const goal = bossHp(nextGoal(yesterday?.geese ?? null), ch.day);
  const champ = yesterday?.champions[0];
  const recap = yesterday
    ? ` Yesterday r/${sub} popped ${fmtNum(yesterday.geese)} of ${fmtNum(yesterday.goal)} geese` +
      (champ
        ? `; champion u/${champ.username} (${championLine(champ)} on ${yesterday.map}).`
        : '.')
    : '';

  const post = await reddit.submitCustomPost({
    title: `Duck Defense ${ch.weekly ? 'Weekly' : 'Daily'} #${ch.day} (${shortDate(date)}): ${ch.twist.name} on ${ch.map.name}${ch.weekly ? `, boss ${bossTitle(identity, sub, ch.day, true)}` : ''}`,
    postData: { date, goal, yesterday, ...(over ? { override: over } : {}), ...(identity ? { identity } : {}) },
    textFallback: {
      text: `Today's map: ${ch.map.name}. Today's twist: ${ch.twist.name}. ${ch.twist.desc}${ch.note ? ` Mods say: ${ch.note}` : ''}${identity?.theme ? ` ${identity.theme}` : ''}${recap}`,
    },
  });
  await Promise.all([
    redis.set(keys.dailyPost(date), post.id),
    redis.set(keys.postDate(post.id), date), // lets a deleted post free its date and its hall-of-fame entry
    notePost(post.id), // so a removed account can be cleared from this post's records
    redis.hSet(keys.community(post.id), { goal: String(goal) }),
  ]);
  try {
    const next = postHour(nextDay(date)); // pinned at the top of the comments: when tomorrow's daily goes up
    await ensureScoreThread(post.id, `📅 **Tomorrow's Daily Challenge goes up at ${hh(next)} UTC.**\n\n` + scoreThreadText(yesterday, sub, goal));
  } catch (error) {
    console.error(`Could not create score thread on ${post.id}:`, error); // retried on first share
  }
  // community features that must never stop the post from going up
  await recordChampion(yesterday, date).catch((e) => console.error('Hall of fame error:', e));
  await openTwistVote(post.id, nextDay(date), identity?.alias).catch((e) => console.error('Twist vote error:', e));
  return { id: post.id, created: true };
};

const DAY_MS = 86_400_000;
const nextDay = (date: string) => new Date(Date.parse(date + 'T00:00:00Z') + DAY_MS).toISOString().slice(0, 10);

/* ----- the moderators' settings for how their subreddit's posts look (see the "Customize" menu) ----- */

export type IdentitySettings = { identity: PostIdentity | undefined };

/** Read the saved settings. Posts copy what they need from here when they are made. */
export async function loadIdentitySettings(): Promise<IdentitySettings> {
  const h = await redis.hGetAll(keys.identity);
  let alias: unknown;
  try { alias = h.alias ? JSON.parse(h.alias) : undefined; } catch { alias = undefined; }
  return { identity: parseIdentity({ boss: h.boss, stand: h.stand, theme: h.theme, alias }) };
}

/* ----- the community votes on tomorrow's twist ----- */

/** Post three twist candidates as comments on the new post. Whichever is upvoted most becomes the next day's twist. */
async function openTwistVote(postId: T3, forDate: string, alias: PostIdentity['alias']) {
  if (await redis.get(keys.vote(forDate))) return;
  // three different twists, picked from the date so the choice is stable
  const order = TWISTS.map((t, i) => ({ t, k: (Math.imul(i + 7, 2654435761) ^ Number(forDate.replace(/-/g, ''))) >>> 0 })).sort((x, y) => x.k - y.k);
  const picks = order.slice(0, 3).map((o) => o.t);
  const saved: { twist: string; comment: string }[] = [];
  for (const t of picks) {
    const name = alias?.[t.id]?.n ?? t.name, desc = alias?.[t.id]?.d || t.desc;
    const c = await reddit.submitComment({
      id: postId,
      text: `🗳️ **Vote for tomorrow's twist:** upvote this comment if you want **${name}**.\n\n${desc}`,
    });
    saved.push({ twist: t.id, comment: c.id });
  }
  await redis.set(keys.vote(forDate), JSON.stringify(saved));
}

/** The twist id with the most upvotes, if one clearly won (at least one vote beyond the app's own, and no tie). */
async function resolveTwistVote(date: string): Promise<string | null> {
  const raw = await redis.get(keys.vote(date));
  if (!raw) return null;
  let saved: { twist: string; comment: string }[];
  try { saved = JSON.parse(raw) as typeof saved; } catch { return null; }
  const scored = (await Promise.all(saved.map(async (s) => {
    try { return { twist: s.twist, score: (await reddit.getCommentById(s.comment as T1)).score }; } catch { return null; }
  }))).filter((s): s is { twist: string; score: number } => !!s).sort((a, b) => b.score - a.score);
  const top = scored[0];
  if (!top || top.score < 2 || (scored[1] && scored[1].score === top.score)) return null;
  return top.twist;
}

/* ----- hall of fame ----- */

/** Remember yesterday's champion once, for the hall of fame. */
async function recordChampion(y: Yesterday | null, date: string) {
  const champ = y?.champions[0];
  if (!y || !champ) return;
  const wonOn = prevDay(date);
  if (await redis.hGet(keys.hof, wonOn)) return;
  await redis.hSet(keys.hof, {
    [wonOn]: JSON.stringify({ date: wonOn, day: y.day, map: y.map, twist: y.twist, players: y.players, ...champ }),
  });
  await redis.zIncrBy(keys.hofWins, champ.username, 1);
}

/** Health of a player-made challenge boss: smaller than a daily's, since a challenge post starts with no crowd. */
export const CHALLENGE_GOAL = 2000;
export const CHALLENGES_PER_PLAYER_PER_DAY = 3;
export const CHALLENGES_PER_SUBREDDIT_PER_DAY = 30;

/**
 * A player-made challenge post: the same game on a world and twist they pick, with its own leaderboard and community boss.
 * Scores still count toward the all-time leaderboard, but a challenge never builds daily streaks. Posted by the app,
 * with the creator's name in the title and post data.
 */
export const createChallengePost = async (
  username: string,
  pick: { twist?: string | undefined; map?: string | undefined; note?: string | undefined },
) => {
  const date = todayKey();
  const variant = Math.random().toString(36).slice(2, 8).replace(/[^a-z0-9]/g, 'x').padEnd(6, 'x');
  const over = parseOverride({ ...pick, variant, by: username });
  const identity = (await loadIdentitySettings()).identity; // the subreddit's look: sign text, theme line, its own twist names
  const ch = dailyChallenge(date, over, identity?.alias);
  const sub = context.subredditName ?? 'this subreddit';
  const post = await reddit.submitCustomPost({
    title: `Duck Defense Challenge by u/${username}: ${ch.twist.name} on ${ch.map.name}`,
    postData: { date, goal: CHALLENGE_GOAL, ...(over ? { override: over } : {}), ...(identity ? { identity } : {}) },
    textFallback: {
      text: `A Duck Defense challenge by u/${username}. World: ${ch.map.name}. Twist: ${ch.twist.name}. ${ch.twist.desc}${ch.note ? ` ${username} says: ${ch.note}` : ''}`,
    },
  });
  await redis.hSet(keys.community(post.id), { goal: String(CHALLENGE_GOAL) });
  await notePost(post.id);
  try {
    await ensureScoreThread(post.id, scoreThreadText(null, sub, CHALLENGE_GOAL));
  } catch (error) {
    console.error(`Could not create score thread on ${post.id}:`, error); // retried on first share
  }
  return { id: post.id, title: ch.twist.name };
};