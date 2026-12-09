/**
 * Every gameplay number in one place, shared by the game (client), the score validation (server)
 * and the balance simulator (tools/balance-sim.mjs). Tune here, then re-run the simulator.
 */
import type { Rules } from './daily';

export type DuckKey = 'quack' | 'bread' | 'frost' | 'laser';
export type GooseKind = 'normal' | 'runner' | 'armored';

/** Power-ups a goose can carry. A glowing ring and an icon show which one, so players can focus them. */
export type PowerUp = 'speed' | 'shield' | 'regen' | 'honk';
export const POWER: Record<
  PowerUp,
  { name: string; emoji: string; color: number; blurb: string }
> = {
  speed: {
    name: 'Sprint',
    emoji: '⚡',
    color: 0xffd34d,
    blurb: 'runs 50% faster',
  },
  shield: {
    name: 'Shield',
    emoji: '🛡️',
    color: 0x5aa8ff,
    blurb: 'absorbs the first 1.5 damage',
  },
  regen: {
    name: 'Regen',
    emoji: '💚',
    color: 0x5ed25e,
    blurb: 'heals itself over time',
  },
  honk: {
    name: 'Honk',
    emoji: '📣',
    color: 0xb06bff,
    blurb: 'speeds up geese around it',
  },
};
/** Power-up numbers. Honk range is in world units (40 map pixels each). */
export const POWER_TUNE = {
  speedMul: 1.5,
  shield: 1.5,
  regenPerSec: 0.08,
  honkMul: 1.25,
  honkRange: 1.6,
};

/** Tunable constants. The simulator overrides these to compare variants. */
export const TUNE = {
  rounds: 5, // rounds per world; each round is played on its own map layout
  lives: 20,
  startCoins: 1000, // a bit more to start with, since the easier first rounds pay out less
  spawnMs: 650, // gap between geese
  // gentle start, steep finish: value = base + perRound * r + quad * r^2 (early rounds eased so new players get a few rounds in;
  // the last round is as hard as before)
  // Tuned with tools/balance-sim.mjs: an optimising bot wins every map (20/18/17/8 lives left across the
  // unlock order); a random-placement bot reaches round 6 on Pond Park ~60% of the time but rarely wins.
  count: { base: 5, perRound: 1.6, quad: 0.15 },
  hp: { base: 1.4, perRound: 0.5, quad: 0.16 },
  speed: { base: 60, perRound: 5 }, // map pixels per second
  popCoins: 20, // doubled for the 5-round game: half as many rounds to earn in
  bonus: { base: 45, perRound: 10 },
  boss: { hp: 5, speed: 0.7, coins: 5, leak: 5 },
  runnersFrom: 3,
  armoredFrom: 6,
  mix: {
    runner: { start: 0.15, perRound: 0.03, max: 0.35 },
    armored: { start: 0.1, perRound: 0.025, max: 0.3 },
  },
  upgrade: { costLv2: 0.75, costLv3: 1.25, dmg: 1, range: 0.15, rate: 0.85 },
  sell: 0.6,
  repairPerLife: 35, // coins to rebuild one life of stand damage, offered at the start of the next round
  // some geese carry a power-up from round 2 on: chance = base + perRound for each later round, capped at max
  powers: { from: 3, base: 0.04, perRound: 0.015, max: 0.18 },
  // geese peck ducks that stand close to the path. Pecks add up per goose in range; a destroyed duck is gone for good, with no refund.
  peck: {
    range: 56,
    dps: { normal: 0.15, runner: 0.08, armored: 0.22 },
    boss: 0.6,
    hpPerLevel: 0.4,
  }, // range in map pixels, dps = hit points per second
};

export const ROUNDS = TUNE.rounds;

/** The difficulty curves below were tuned for 10 rounds; this stretches round 1..ROUNDS over that 1..10 curve, so a 5-round world ends as hard as the old round 10. */
export const effRound = (round: number) => (round * 10) / TUNE.rounds;

/** Base duck stats. range in map pixels, rate in ms between shots. */
export const DUCK_STATS: Record<
  DuckKey,
  { c: number; r: number; dmg: number; rate: number }
> = {
  quack: { c: 200, r: 100, dmg: 1, rate: 500 },
  bread: { c: 450, r: 130, dmg: 2, rate: 800 },
  frost: { c: 300, r: 110, dmg: 1, rate: 350 },
  laser: { c: 600, r: 160, dmg: 3, rate: 300 },

};

/** Per-kind multipliers. `armor` comes off every hit (min 0.25 damage). */
export const GOOSE: Record<
  GooseKind,
  {
    name: string;
    hp: number;
    speed: number;
    armor: number;
    scale: number;
    coins: number;
  }
> = {
  normal: { name: 'Goose', hp: 1, speed: 1, armor: 0, scale: 1, coins: 1 },
  runner: {
    name: 'Runner',
    hp: 0.6,
    speed: 1.6,
    armor: 0,
    scale: 0.8,
    coins: 1,
  },
  armored: {
    name: 'Armored',
    hp: 1.6,
    speed: 0.75,
    armor: 0.5,
    scale: 1.1,
    coins: 1.5,
  },
};

/* ----- waves ----- */
export function geeseInRound(round: number, rules: Rules): number {
  const planned = rules.waves?.[round - 1];
  if (planned) return planned.count; // map and twist plan (waves.ts); countMul is already baked in
  const c = TUNE.count;
  const e = effRound(round);
  return Math.round(
    (c.base + e * c.perRound + e * e * c.quad) * rules.countMul
  );
}
/** Boss rounds: every bossEvery-th round, and always the final round. */
export const isBossRound = (round: number, rules: Rules) =>
  round === TUNE.rounds || round % rules.bossEvery === 0;

export function gooseHp(
  round: number,
  rules: Rules,
  kind: GooseKind,
  boss: boolean
): number {
  const h = TUNE.hp;
  const e = effRound(round);
  const base = Math.max(
    1,
    Math.round((h.base + e * h.perRound + e * e * h.quad) * rules.hpMul)
  );
  return boss
    ? base * TUNE.boss.hp
    : Math.max(1, Math.round(base * GOOSE[kind].hp));
}
/** Map pixels per second. */
export function gooseSpeed(
  round: number,
  rules: Rules,
  kind: GooseKind,
  boss: boolean
): number {
  const base =
    (TUNE.speed.base + effRound(round) * TUNE.speed.perRound) * rules.speedMul;
  return boss ? base * TUNE.boss.speed : base * GOOSE[kind].speed;
}
export const hitDamage = (dmg: number, kind: GooseKind) =>
  Math.max(0.25, dmg - GOOSE[kind].armor);
export const popReward = (kind: GooseKind, boss: boolean, rules: Rules) =>
  boss
    ? rules.popCoins * TUNE.boss.coins
    : Math.round(rules.popCoins * GOOSE[kind].coins);
export const roundBonus = (round: number, rules: Rules) =>
  Math.round(
    (TUNE.bonus.base + effRound(round) * TUNE.bonus.perRound) *
      rules.bonusMul *
      (10 / TUNE.rounds)
  ); // fewer rounds, so each pays more
/** Lives lost when a goose reaches the end. */
export const leakCost = (boss: boolean) => (boss ? TUNE.boss.leak : 1);

/* ----- ducks ----- */
export const MAX_LV = 3;

/* ----- duck health ----- */
const DUCK_HP: Record<DuckKey, number> = {
  quack: 10,
  bread: 16,
  frost: 10,
  laser: 12,
};
/** Most health a duck can have at upgrade level `lv`. An upgrade also heals it to full. */
export const duckMaxHp = (k: DuckKey, lv: number) =>
  Math.round(DUCK_HP[k] * (1 + TUNE.peck.hpPerLevel * (lv - 1)) * 10) / 10;
/** Damage per second one goose deals to a duck within TUNE.peck.range. */
/**
 * Duck shields: a bubble that soaks up pecks before the duck's own health. Bought from a duck's bar (or free with a
 * shield charge, earned by popping a goose that carries a power-up). It holds `share` of the duck's full health, and
 * buying again tops it back up.
 */
export const SHIELD = { cost: 120, share: 0.6 };

/**
 * Blast: tap any duck and press the blast button, and every goose within that duck's range takes `dmg` at once
 * (more for upgraded ducks). Then that duck has to wait `cooldownMs` of game time before it can blast again.
 */
export const BLAST = { dmg: 6, perLevel: 3, cooldownMs: 15_000 };
export const blastDamage = (lv: number) => BLAST.dmg + BLAST.perLevel * (lv - 1);
export const shieldHp = (k: DuckKey, lv: number) => Math.round(duckMaxHp(k, lv) * SHIELD.share * 10) / 10;

export const peckDps = (kind: GooseKind, boss: boolean) =>
  boss ? TUNE.peck.boss : TUNE.peck.dps[kind];
export const duckCost = (k: DuckKey, rules: Rules) =>
  Math.round(DUCK_STATS[k].c * rules.costMul[k]);
export function towerStats(k: DuckKey, lv: number) {
  const d = DUCK_STATS[k],
    u = TUNE.upgrade;
  return {
    dmg: d.dmg + u.dmg * (lv - 1),
    r: d.r * (1 + u.range * (lv - 1)),
    rate: d.rate * Math.pow(u.rate, lv - 1),
  };
}
/** Cost to go from lv to lv + 1, or null at max level. */
export const upgradeCost = (k: DuckKey, lv: number, rules: Rules) =>
  lv >= MAX_LV
    ? null
    : Math.round(
        duckCost(k, rules) *
          (lv === 1 ? TUNE.upgrade.costLv2 : TUNE.upgrade.costLv3)
      );
export const sellValue = (spent: number) => Math.round(spent * TUNE.sell);
