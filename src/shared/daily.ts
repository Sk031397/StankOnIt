/**
 * Daily challenge generation, shared by the server (post titles) and the client (game rules).
 * The same date key always produces the same challenge, so every player on a daily post
 * plays identical rules without the server storing anything beyond the date.
 * Levels runs (the Levels menu) use standard rules on a chosen map. They count on the leaderboards like any other run.
 */
import { MAPS, mapById, type MapDef } from './maps';
import { isWeekly, type PostIdentity } from './community';
import { buildWaves, type WaveRow } from './waves';
import {
  TUNE,
  effRound,
  geeseInRound,
  type DuckKey,
  type GooseKind,
  type PowerUp,
} from './balance';
export { GOOSE, geeseInRound, type GooseKind } from './balance';

export type DuckId = DuckKey;

export type Rules = {
  startCoins: number;
  lives: number;
  hpMul: number; // goose health multiplier
  speedMul: number; // goose speed multiplier
  countMul: number; // geese per round multiplier
  popCoins: number; // coins per goose popped
  bonusMul: number; // end-of-round bonus multiplier
  costMul: Record<DuckId, number>;
  banned: DuckId[];
  waves?: WaveRow[]; // per-round geese count and kind mix for this map and twist (see waves.ts)
  bossEvery: number; // a boss goose closes every Nth round (and always the final round)
};

export type Twist = {
  id: string;
  name: string;
  desc: string;
  apply: (r: Rules) => void;
};

export type Challenge = {
  mode: 'daily' | 'practice';
  date: string; // YYYY-MM-DD (UTC) for daily; "practice" for practice runs
  seed: string; // wave seed: the date for daily, "practice:<map>" for practice
  day: number; // Daily #N, counted from LAUNCH_DATE (0 for practice)
  twist: Twist;
  by?: string; // the player who made a challenge post
  note?: string; // a moderator's message for the day, shown on the splash
  worldRule: WorldRule;
  voted: boolean; // the community voted this twist in
  custom: boolean; // a player-made challenge post (not tied to a day, no streaks)
  weekly: boolean; // every 7th day: bigger boss, more boss rounds, special reward
  rules: Rules;
  map: MapDef;
};

export const LAUNCH_DATE = '2026-12-01';

/** Each world's signature rule: it applies to every run on that world, daily or Levels, before the day's twist. */
export type WorldRule = {
  name: string;
  desc: string;
  apply: (r: Rules) => void;
};
export const WORLD_RULES: Record<string, WorldRule> = {
  'pond-park': {
    name: 'Picnic Basket',
    desc: 'Bread ducks are 15% cheaper.',
    apply: (r) => {
      r.costMul.bread *= 0.85;
    },
  },
  'frosty-fen': {
    name: 'Black Ice',
    desc: 'Geese slide 8% faster, but Frost ducks are 25% cheaper.',
    apply: (r) => {
      r.speedMul *= 1.08;
      r.costMul.frost *= 0.75;
    },
  },
  'desert-oasis': {
    name: 'Hot Sand',
    desc: 'Geese plod 8% slower, but 8% more of them show up.',
    apply: (r) => {
      r.speedMul *= 0.92;
      r.countMul *= 1.08;
    },
  },
  'moonlit-meadow': {
    name: 'Night Watch',
    desc: 'Laser ducks are 20% cheaper, and the geese are a little thinner on the ground.',
    apply: (r) => {
      r.costMul.laser *= 0.8;
      r.countMul *= 0.95;
    },
  },
};

export const TWISTS: Twist[] = [
  {
    id: 'goose-rush',
    name: 'Front Page Rush',
    desc: "It's trending and the geese are sprinting. Geese run 30% faster, but each pop pays 30 coins.",
    apply: (r) => {
      r.speedMul *= 1.3;
      r.popCoins = 30;
    },
  },
  {
    id: 'snow-day',
    name: 'Cake Day Chill',
    desc: 'Happy cake day. Frost ducks are half price.',
    apply: (r) => {
      r.costMul.frost = 0.5;
    },
  },
  {
    id: 'bread-shortage',
    name: 'Bread Shortage',
    desc: 'The mods removed every Bread duck. Here are 200 extra coins for the trouble.',
    apply: (r) => {
      r.banned = ['bread'];
      r.startCoins += 300;
    },
  },
  {
    id: 'thick-feathers',
    name: 'Hot Take',
    desc: 'Controversial, and it pays. Geese have 50% more health and round bonuses are doubled.',
    apply: (r) => {
      r.hpMul *= 1.5;
      r.bonusMul = 2;
    },
  },
  {
    id: 'tight-budget',
    name: 'Broke Redditor',
    desc: 'Start with only 650 coins, but every duck is 20% cheaper. Fight with coupons.',
    apply: (r) => {
      r.startCoins = 650;
      (Object.keys(r.costMul) as DuckId[]).forEach((k) => {
        r.costMul[k] *= 0.8;
      });
    },
  },
  {
    id: 'big-flock',
    name: 'Hivemind',
    desc: 'The geese all think alike. Half again as many geese, each a little weaker.',
    apply: (r) => {
      r.countMul = 1.5;
      r.hpMul *= 0.75;
    },
  },
  {
    id: 'laser-sale',
    name: 'Laser Gold Sale',
    desc: 'Someone gilded the shop. Laser ducks cost half.',
    apply: (r) => {
      r.costMul.laser = 0.5;
    },
  },
  {
    id: 'glass-pond',
    name: 'Doomscroll',
    desc: 'One slip and you are out. Only 10 lives, but each pop pays 40 coins.',
    apply: (r) => {
      r.lives = 10;
      r.popCoins = 40;
    },
  },
  {
    id: 'quack-attack',
    name: 'Quack Posting',
    desc: 'Nothing but Quack ducks, and they cost 25% less.',
    apply: (r) => {
      r.banned = ['bread', 'frost', 'laser'];
      r.costMul.quack = 0.75;
    },
  },
  {
    id: 'downvote-storm',
    name: 'Downvote Storm',
    desc: 'The geese were downvoted into a rage. 10% more health, and no Frost ducks.',
    apply: (r) => {
      r.hpMul *= 1.1;
      r.banned = ['frost'];
    },
  },
  {
    id: 'repost-day',
    name: 'Repost Day',
    desc: "Haven't we fought this wave before? 25% more geese, and each pop pays 24 coins.",
    apply: (r) => {
      r.countMul = 1.25;
      r.popCoins = 24;
    },
  },
  {
    id: 'mod-bonus',
    name: 'Mod Bonus',
    desc: "The mods are being generous. Start with 300 extra coins. Don't question it.",
    apply: (r) => {
      r.startCoins += 300;
    },
  },
  {
    id: 'ratiod',
    name: "Ratio'd",
    desc: 'A boss goose every 2 rounds, but you start with 350 extra coins.',
    apply: (r) => {
      r.bossEvery = 2;
      r.startCoins += 350;
    },
  },
];

/**
 * Holiday and topical twists. On their date (MM-DD, UTC) one of these replaces the day's random twist,
 * unless a moderator or the community vote chose another.
 */
export type EventTwist = Twist & { on: string };
const allCosts = (r: Rules, m: number) => (Object.keys(r.costMul) as DuckId[]).forEach((k) => { r.costMul[k] *= m; });
export const EVENT_TWISTS: EventTwist[] = [
  { id: 'new-year', on: '01-01', name: 'New Year Rush', desc: 'Fresh start! 400 extra coins, but the geese run 15% faster.',
    apply: (r) => { r.startCoins += 400; r.speedMul *= 1.15; } },
  { id: 'love-honk', on: '02-14', name: 'Love Honk', desc: 'Every duck is 14% cheaper. Spread the love, then pop the geese.',
    apply: (r) => allCosts(r, 0.86) },
  { id: 'goose-day', on: '04-01', name: 'Goose Day', desc: 'April Fools: the geese are in charge. 60% more geese, each a little weaker, and ducks cost 25% less.',
    apply: (r) => { r.countMul *= 1.6; r.hpMul *= 0.8; allCosts(r, 0.75); } },
  { id: 'fireworks', on: '07-04', name: 'Fireworks Night', desc: 'Boom! Every pop pays 50% more coins.',
    apply: (r) => { r.popCoins = Math.round(r.popCoins * 1.5); } },
  { id: 'spooky-honk', on: '10-31', name: 'Spooky Honk', desc: 'The geese are back from the dead: 25% more health, but every pop pays double.',
    apply: (r) => { r.hpMul *= 1.25; r.popCoins *= 2; } },
  { id: 'duck-mas', on: '12-25', name: 'Duck-mas', desc: 'Merry Honkmas! Everything costs 20% less and you start with 300 extra coins.',
    apply: (r) => { allCosts(r, 0.8); r.startCoins += 300; } },
];
/** Short name for a post's challenge: "Daily #12", "Weekly #14" or "Challenge". */
export const challengeTag = (ch: Pick<Challenge, 'custom' | 'weekly' | 'day'>) =>
  ch.custom ? 'Challenge' : `${ch.weekly ? 'Weekly' : 'Daily'} #${ch.day}`;

/** Today's date key in UTC, e.g. "2026-12-04". */
export function todayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isDateKey(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    !Number.isNaN(Date.parse(v + 'T00:00:00Z'))
  );
}

/** FNV-1a string hash feeding a mulberry32 generator: small, fast and deterministic. */
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dayNumber(date: string): number {
  return (
    Math.round(
      (Date.parse(date + 'T00:00:00Z') -
        Date.parse(LAUNCH_DATE + 'T00:00:00Z')) /
        86400000
    ) + 1
  );
}

/** The map for Daily #N: a fixed rotation, so consecutive days always differ. */
export function dailyMap(day: number): MapDef {
  const n = MAPS.length;
  return MAPS[(((day - 1) % n) + n) % n]!;
}

const baseRules = (): Rules => ({
  startCoins: TUNE.startCoins,
  lives: TUNE.lives,
  hpMul: 1,
  speedMul: 1,
  countMul: 1,
  popCoins: TUNE.popCoins,
  bonusMul: 1,
  costMul: { quack: 1, bread: 1, frost: 1, laser: 1 },
  banned: [],
  bossEvery: 5,
});

export const PRACTICE_TWIST: Twist = {
  id: 'practice',
  name: 'Standard rules',
  desc: 'Standard rules on this world. Your score counts on the leaderboards.',
  apply: () => {},
};

/** A Levels-menu run: standard rules on the chosen map. Waves are seeded per map. */
export function practiceChallenge(map: MapDef): Challenge {
  const rules = baseRules();
  rules.hpMul *= map.hpMul;
  const worldRule = WORLD_RULES[map.id]!;
  worldRule.apply(rules);
  rules.waves = buildWaves(
    map.id,
    'practice',
    1,
    rng('duck-defense:waves:practice:' + map.id),
    false
  );
  return {
    mode: 'practice',
    date: 'practice',
    seed: 'practice:' + map.id,
    day: 0,
    twist: PRACTICE_TWIST,
    worldRule,
    weekly: false,
    custom: false,
    voted: false,
    rules,
    map,
  };
}

/** A moderator's choice for one day: a twist id and/or a map id (anything unset follows the usual rotation), plus an optional note. */
/** A moderator's day, or a player's own challenge post. the variant field marks a challenge post and gives it its own waves, so two posts on one date differ. */
export type DayOverride = { twist?: string; map?: string; note?: string; variant?: string; by?: string; voted?: boolean };

/** Read an override from untrusted data (postData or Redis). Unknown twist or map ids are dropped. */
export function parseOverride(v: unknown): DayOverride | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const { twist, map, note, variant, by, voted } = v as Record<string, unknown>;
  const out: DayOverride = {};
  if (typeof twist === 'string' && TWISTS.some((t) => t.id === twist))
    out.twist = twist;
  if (typeof map === 'string' && mapById(map)) out.map = map;
  if (typeof note === 'string' && note.trim())
    out.note = note.trim().slice(0, 90);
  if (typeof variant === 'string' && /^[a-z0-9]{1,12}$/.test(variant)) out.variant = variant;
  if (typeof by === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(by)) out.by = by;
  if (voted === true && out.twist) out.voted = true; // the community picked this twist by vote
  return out.twist || out.map || out.note || out.variant ? out : undefined;
}

export function dailyChallenge(date: string, over?: DayOverride, alias?: PostIdentity['alias']): Challenge {
  const key = over?.variant ? `${date}:${over.variant}` : date; // a challenge post gets its own seed
  const r = rng('duck-defense:' + key);
  const drawn = TWISTS[Math.floor(r() * TWISTS.length)]!; // always drawn, so an override never shifts the rest of the day
  const event = EVENT_TWISTS.find((e) => e.on === date.slice(5));
  const picked = TWISTS.find((t) => t.id === over?.twist) ?? event ?? drawn;
  const named = alias?.[picked.id]; // the subreddit's own name for it, if moderators gave one
  const twist: Twist = named ? { ...picked, name: named.n, desc: named.d || picked.desc } : picked;
  const rules: Rules = {
    ...baseRules(),
    hpMul: 0.9 + r() * 0.2,
    speedMul: 0.9 + r() * 0.2, // small daily wave-mix shift
  };
  rules.bossEvery = 3 + Math.floor(r() * 2); // 3..4, plus the final round
  twist.apply(rules);
  const day = dayNumber(date),
    map = (over?.map && mapById(over.map)) || dailyMap(day),
    weekly = !over?.variant && isWeekly(day);
  const worldRule = WORLD_RULES[map.id]!;
  worldRule.apply(rules);
  rules.hpMul *= map.hpMul;
  rules.waves = buildWaves(
    map.id,
    twist.id,
    rules.countMul,
    rng('duck-defense:waves:' + key)
  );
  if (weekly) {
    rules.bossEvery = Math.min(rules.bossEvery, 2);
    rules.hpMul *= 1.1;
  }
  return {
    mode: 'daily',
    date,
    seed: key,
    day,
    twist,
    worldRule,
    weekly,
    custom: !!over?.variant,
    voted: !!over?.voted,
    rules,
    map,
    ...(over?.note ? { note: over.note } : {}),
    ...(over?.by ? { by: over.by } : {}),
  };
}

/**
 * The kinds of geese in a round, in spawn order. Seeded by date and round, so every player
 * on a daily post faces the same waves. The count always equals geeseInRound(), which keeps
 * the server's maxKills() bound exact.
 */
export function waveKinds(
  seed: string,
  round: number,
  rules: Rules
): GooseKind[] {
  const r = rng(`duck-defense:wave:${seed}:${round}`);
  const row = rules.waves?.[round - 1];
  const m = TUNE.mix;
  const e = effRound(round);
  const runner = row
    ? row.runner
    : e >= TUNE.runnersFrom
      ? Math.min(
          m.runner.max,
          m.runner.start + m.runner.perRound * (e - TUNE.runnersFrom)
        )
      : 0;
  const armored = row
    ? row.armored
    : e >= TUNE.armoredFrom
      ? Math.min(
          m.armored.max,
          m.armored.start + m.armored.perRound * (e - TUNE.armoredFrom)
        )
      : 0;
  return Array.from({ length: geeseInRound(round, rules) }, () => {
    const v = r();
    return v < runner ? 'runner' : v < runner + armored ? 'armored' : 'normal';
  });
}

/** Power-ups for each goose of a round, aligned with waveKinds(). Seeded, so a daily post has the same ones for everyone. */
export function wavePowers(
  seed: string,
  round: number,
  rules: Rules
): (PowerUp | null)[] {
  const t = TUNE.powers,
    n = geeseInRound(round, rules);
  const e = effRound(round),
    chance =
      e < t.from ? 0 : Math.min(t.max, t.base + t.perRound * (e - t.from));
  const r = rng(`duck-defense:power:${seed}:${round}`);
  return Array.from({ length: n }, () => {
    if (r() >= chance) return null;
    const w = r();
    return w < 0.3 ? 'speed' : w < 0.6 ? 'shield' : w < 0.8 ? 'regen' : 'honk';
  });
}

/** Most geese a player could have popped by the end of `round`. Used to reject impossible scores. */
export function maxKills(round: number, rules: Rules): number {
  let n = 0;
  for (let r = 1; r <= round; r++) n += geeseInRound(r, rules);
  return n;
}

/** "Dec 4" style label for titles and banners. */
export function shortDate(date: string): string {
  return new Date(date + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}
