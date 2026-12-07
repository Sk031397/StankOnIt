/**
 * Daily streaks, streak rewards, the community goal and the "yesterday" recap.
 * Pure functions and types only, shared by server and client (and unit-checked in isolation).
 */

/* ----- streaks ----- */
export type Streak = { last: string; count: number; best: number };

const DAY = 86400000;
export const prevDay = (date: string) => new Date(Date.parse(date + 'T00:00:00Z') - DAY).toISOString().slice(0, 10);

/**
 * Streak after a run on the daily post for `postDate`. Only today's post counts
 * (replaying an old post can't backfill a missed day). Playing twice in a day changes nothing.
 */
export function nextStreak(prev: Streak | null, postDate: string, today: string): Streak | null {
  if (postDate !== today) return null;
  if (prev?.last === today) return null;
  const count = prev && prev.last === prevDay(today) ? prev.count + 1 : 1;
  return { last: today, count, best: Math.max(count, prev?.best ?? 0) };
}

/** A streak is alive if the player played today or yesterday (today's post still keeps it going). */
export const activeStreak = (s: Streak | null, today: string) =>
  s && (s.last === today || s.last === prevDay(today)) ? s.count : 0;

/* ----- rewards: cosmetic only, so the leaderboard stays fair. Unlocked for good by your best streak. ----- */
export type Cosmetic = 'none' | 'party' | 'crown' | 'gold' | 'snoo' | 'halo';
export const STREAK_REWARDS: { days: number; id: Cosmetic; name: string; emoji: string }[] = [
  { days: 2, id: 'party', name: 'Party hats', emoji: '🎉' },
  { days: 4, id: 'crown', name: 'Crowns', emoji: '👑' },
  { days: 7, id: 'gold', name: 'Golden ducks', emoji: '✨' },
  { days: 14, id: 'snoo', name: 'Snoo duck', emoji: '👽' },
];

/** Every outfit a player can wear, with how it is earned. Cosmetic only, so the leaderboard stays fair. */
export const OUTFITS: { id: Cosmetic; name: string; emoji: string; how: string }[] = [
  { id: 'none', name: 'Plain', emoji: '🦆', how: 'Always available' },
  { id: 'party', name: 'Party hat', emoji: '🎉', how: 'Reach a 2-day daily streak' },
  { id: 'crown', name: 'Crown', emoji: '👑', how: 'Reach a 4-day daily streak' },
  { id: 'gold', name: 'Golden duck', emoji: '✨', how: 'Reach a 7-day daily streak' },
  { id: 'snoo', name: 'Snoo duck', emoji: '👽', how: 'Help defeat a community boss, or reach a 14-day streak' },
  { id: 'halo', name: 'Weekly halo', emoji: '😇', how: 'Help defeat a Weekly boss' },
];

export type MainDuck = 'all' | 'quack' | 'bread' | 'frost' | 'laser';
export const MAIN_DUCKS: MainDuck[] = ['all', 'quack', 'bread', 'frost', 'laser'];

/** What the player owns and wears. The outfit is worn by the main duck type ('all' dresses every duck). */
export type Loadout = { unlocked: Cosmetic[]; outfit: Cosmetic; main: MainDuck };

export const isCosmetic = (v: unknown): v is Cosmetic => OUTFITS.some(o => o.id === v);
export const isMainDuck = (v: unknown): v is MainDuck => MAIN_DUCKS.includes(v as MainDuck);
export function rewardFor(best: number) {
  return [...STREAK_REWARDS].reverse().find(r => best >= r.days) ?? null;
}
export const nextReward = (best: number) => STREAK_REWARDS.find(r => best < r.days) ?? null;

/* ----- community goal ----- */
export const FIRST_GOAL = 5000;

/**
 * Today's goal: about 15% more geese than the subreddit popped yesterday, rounded to 500,
 * never below 2,000. A fixed number would be out of reach for small subreddits (one run pops a few hundred).
 */
export function nextGoal(yesterdayGeese: number | null): number {
  if (!yesterdayGeese) return FIRST_GOAL;
  return Math.max(2000, Math.round((yesterdayGeese * 1.15) / 500) * 500);
}

/* ----- community boss: the goal bar is the boss's health, and every goose a player pops is damage ----- */
export const WEEKLY_EVERY = 7;
export const isWeekly = (day: number) => day > 0 && day % WEEKLY_EVERY === 0;
const BOSS_NAMES = ['Honkzilla', 'Karma Goose', 'The Great Goosby', 'Admiral Honk', 'The Goosefather', 'Sir Honks-a-Lot', 'Front Page Goose'];
export const bossName = (day: number) => BOSS_NAMES[(((day - 1) % BOSS_NAMES.length) + BOSS_NAMES.length) % BOSS_NAMES.length]!;
/** The weekly post's boss has twice the health, so the whole subreddit is needed to bring it down. */
export const bossHp = (baseGoal: number, day: number) => (isWeekly(day) ? baseGoal * 2 : baseGoal);

export type Contributor = { username: string; damage: number };
export type Community = {
  geese: number; ducks: number; runs: number; players: number; goal: number; subreddit: string;
  bossName: string; weekly: boolean;
  slayer: string | null;          // who landed the final blow, once the boss is down
  topDamage: Contributor[];       // biggest contributors, top 3
};

/* ----- yesterday recap, stored in the new post's postData (2 KB limit) ----- */
export type Champion = { username: string; round: number; kills: number; won: boolean; lives: number };
export type Yesterday = {
  day: number; map: string; twist: string;
  players: number; geese: number; ducks: number; goal: number;
  champions: Champion[];        // top 3
};

export const fmtNum = (n: number) => n.toLocaleString('en-US');

/** One-line result for a champion, e.g. "won with 14 lives, 233 geese" or "round 8, 150 geese". */
export const championLine = (c: Champion) =>
  c.won ? `won with ${c.lives} ${c.lives === 1 ? 'life' : 'lives'} left, ${fmtNum(c.kills)} geese` : `round ${c.round}, ${fmtNum(c.kills)} geese`;

/** Markdown for the stickied score thread: yesterday's champions and community result, then how to post. */
export function scoreThreadText(y: Yesterday | null, subreddit: string, todayGoal: number): string {
  const parts = ['🏆 **Score thread**'];
  if (y && y.champions.length) {
    parts.push(`**Yesterday's champions** (Daily #${y.day} on ${y.map}, ${y.twist})\n\n` +
      y.champions.map((c, i) => `${['🥇', '🥈', '🥉'][i]} u/${c.username}: ${championLine(c)} on ${y.map}`).join('  \n'));
    const met = y.geese >= y.goal;
    parts.push(`r/${subreddit} popped **${fmtNum(y.geese)} / ${fmtNum(y.goal)}** geese yesterday with ${fmtNum(y.ducks)} ducks across ` +
      `${fmtNum(y.players)} ${y.players === 1 ? 'player' : 'players'}${met ? '. Goal reached! 🎉' : '.'}`);
  } else if (y) {
    parts.push(`Nobody defended the pond yesterday (Daily #${y.day} on ${y.map}). Be today's first champion!`);
  }
  parts.push(`Today's community goal: **${fmtNum(todayGoal)} geese**. Tap **Comment my score** after a run to post your result here.`);
  return parts.join('\n\n');
}
