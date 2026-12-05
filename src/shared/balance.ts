/**
 * Every gameplay number in one place, shared by the game (client), the score validation (server)
 * and the balance simulator (tools/balance-sim.mjs). Tune here, then re-run the simulator.
 */
import type { Rules } from './daily';

export type DuckKey = 'quack' | 'bread' | 'frost' | 'laser';
export type GooseKind = 'normal' | 'runner' | 'armored';

/** Tunable constants. The simulator overrides these to compare variants. */
export const TUNE = {
  rounds: 10,
  lives: 20,
  startCoins: 650,
  spawnMs: 650,                 // gap between geese
  // gentle start, steep finish: value = base + perRound * r + quad * r^2
  // Tuned with tools/balance-sim.mjs: an optimising bot wins every map (20/18/17/8 lives left across the
  // unlock order); a random-placement bot reaches round 6 on Pond Park ~60% of the time but rarely wins.
  count: { base: 5, perRound: 2.2, quad: 0.09 },
  hp: { base: 1.5, perRound: 0.8, quad: 0.13 },
  speed: { base: 60, perRound: 5 },   // map pixels per second
  popCoins: 10,
  bonus: { base: 45, perRound: 10 },
  boss: { hp: 5, speed: 0.7, coins: 5, leak: 5 },
  runnersFrom: 3, armoredFrom: 6,
  mix: { runner: { start: 0.15, perRound: 0.03, max: 0.35 }, armored: { start: 0.1, perRound: 0.025, max: 0.3 } },
  upgrade: { costLv2: 0.75, costLv3: 1.25, dmg: 1, range: 0.15, rate: 0.85 },
  sell: 0.6,
};

export const ROUNDS = TUNE.rounds;

/** Base duck stats. range in map pixels, rate in ms between shots. */
export const DUCK_STATS: Record<DuckKey, { c: number; r: number; dmg: number; rate: number }> = {
  quack: { c: 200, r: 100, dmg: 1, rate: 500 },
  bread: { c: 450, r: 130, dmg: 2, rate: 800 },
  frost: { c: 300, r: 110, dmg: 1, rate: 350 },
  laser: { c: 600, r: 160, dmg: 3, rate: 300 },
};

/** Per-kind multipliers. `armor` comes off every hit (min 0.25 damage). */
export const GOOSE: Record<GooseKind, { name: string; hp: number; speed: number; armor: number; scale: number; coins: number }> = {
  normal: { name: 'Goose', hp: 1, speed: 1, armor: 0, scale: 1, coins: 1 },
  runner: { name: 'Runner', hp: 0.6, speed: 1.6, armor: 0, scale: 0.8, coins: 1 },
  armored: { name: 'Armored', hp: 1.6, speed: 0.75, armor: 0.5, scale: 1.1, coins: 1.5 },
};

/* ----- waves ----- */
export function geeseInRound(round: number, rules: Rules): number {
  const c = TUNE.count;
  return Math.round((c.base + round * c.perRound + round * round * c.quad) * rules.countMul);
}
/** Boss rounds: every bossEvery-th round, and always the final round. */
export const isBossRound = (round: number, rules: Rules) => round === TUNE.rounds || round % rules.bossEvery === 0;

export function gooseHp(round: number, rules: Rules, kind: GooseKind, boss: boolean): number {
  const h = TUNE.hp;
  const base = Math.max(1, Math.round((h.base + round * h.perRound + round * round * h.quad) * rules.hpMul));
  return boss ? base * TUNE.boss.hp : Math.max(1, Math.round(base * GOOSE[kind].hp));
}
/** Map pixels per second. */
export function gooseSpeed(round: number, rules: Rules, kind: GooseKind, boss: boolean): number {
  const base = (TUNE.speed.base + round * TUNE.speed.perRound) * rules.speedMul;
  return boss ? base * TUNE.boss.speed : base * GOOSE[kind].speed;
}
export const hitDamage = (dmg: number, kind: GooseKind) => Math.max(0.25, dmg - GOOSE[kind].armor);
export const popReward = (kind: GooseKind, boss: boolean, rules: Rules) =>
  boss ? rules.popCoins * TUNE.boss.coins : Math.round(rules.popCoins * GOOSE[kind].coins);
export const roundBonus = (round: number, rules: Rules) => Math.round((TUNE.bonus.base + round * TUNE.bonus.perRound) * rules.bonusMul);
/** Lives lost when a goose reaches the end. */
export const leakCost = (boss: boolean) => (boss ? TUNE.boss.leak : 1);

/* ----- ducks ----- */
export const MAX_LV = 3;
export const duckCost = (k: DuckKey, rules: Rules) => Math.round(DUCK_STATS[k].c * rules.costMul[k]);
export function towerStats(k: DuckKey, lv: number) {
  const d = DUCK_STATS[k], u = TUNE.upgrade;
  return { dmg: d.dmg + u.dmg * (lv - 1), r: d.r * (1 + u.range * (lv - 1)), rate: d.rate * Math.pow(u.rate, lv - 1) };
}
/** Cost to go from lv to lv + 1, or null at max level. */
export const upgradeCost = (k: DuckKey, lv: number, rules: Rules) =>
  lv >= MAX_LV ? null : Math.round(duckCost(k, rules) * (lv === 1 ? TUNE.upgrade.costLv2 : TUNE.upgrade.costLv3));
export const sellValue = (spent: number) => Math.round(spent * TUNE.sell);
