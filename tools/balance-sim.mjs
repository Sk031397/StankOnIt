// Headless balance simulator: plays every map with a strong and a casual bot using the game's own
// formulas (src/shared/balance.ts) and path geometry (src/shared/maps.ts).
// Run:  node --experimental-strip-types --no-warnings tools/balance-sim.mjs [--json]
import { register } from 'node:module';
register(
  'data:text/javascript,' +
    encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    try { return await next(spec, ctx); }
    catch (e) { if (spec.startsWith('.') && !/\\.[a-z]+$/.test(spec)) return next(spec + '.ts', ctx); throw e; }
  }`)
);
const THREE = await import('three');
const B = await import('../src/shared/balance.ts');
// SIM_TUNE='{"hp":{"perRound":2}}' deep-merges into TUNE, to try variants without editing balance.ts
const merge = (t, o) => {
  for (const [k, v] of Object.entries(o)) {
    if (v && typeof v === 'object') merge(t[k], v);
    else t[k] = v;
  }
};
if (process.env.SIM_TUNE) merge(B.TUNE, JSON.parse(process.env.SIM_TUNE));
const { MAPS, STAND_T, GATE_T } = await import('../src/shared/maps.ts');
const { dailyChallenge, practiceChallenge, waveKinds, wavePowers } =
  await import('../src/shared/daily.ts');

const S = 40,
  w2 = (x, y) => new THREE.Vector3((x - 400) / S, 0, (y - 270) / S);
const KEYS = ['quack', 'bread', 'frost', 'laser'];

/** Path geometry, sampled by arc length, in map pixels. */
function geometry(map) {
  const curve = new THREE.CatmullRomCurve3(map.path.map((p) => w2(p[0], p[1])));
  const N = 1200,
    pts = curve.getSpacedPoints(N).map((v) => [v.x * S + 400, v.z * S + 270]);
  const len = curve.getLength() * S;
  const dense = curve.getPoints(400).map((v) => [v.x * S + 400, v.z * S + 270]);
  const distPath = (x, y) => {
    let m = Infinity;
    for (const [px, py] of dense)
      m = Math.min(m, (px - x) ** 2 + (py - y) ** 2);
    return Math.sqrt(m);
  };
  // buildable spots on a 20px grid, with how much path each covers at a given range
  const spots = [];
  for (let x = 12; x < 792; x += 20)
    for (let y = 12; y < 532; y += 20)
      if (distPath(x, y) >= 38) spots.push({ x, y, near: distPath(x, y) });
  const cover = (x, y, r) => {
    let c = 0;
    for (let i = 0; i < pts.length; i += 3)
      if ((pts[i][0] - x) ** 2 + (pts[i][1] - y) ** 2 <= r * r) c++;
    return c;
  };
  return { pts, len, spots, cover, distPath };
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ----- bots: spend coins between rounds ----- */
const dps = (k, lv) => {
  const s = B.towerStats(k, lv);
  return (Math.max(0.25, s.dmg - 0.2) * 1000) / s.rate;
};
const free = (st, x, y) =>
  !st.towers.some((t) => Math.hypot(t.x - x, t.y - y) < 34);

function strongBot(st, g, rules) {
  for (;;) {
    let best = null;
    for (const k of KEYS) {
      if (rules.banned.includes(k)) continue;
      const c = B.duckCost(k, rules);
      if (c > st.coins) continue;
      const r = B.towerStats(k, 1).r;
      let top = null;
      for (const s of g.spots) {
        if (!free(st, s.x, s.y)) continue;
        const cov = s.cov?.[r] ?? ((s.cov ??= {})[r] = g.cover(s.x, s.y, r));
        if (!top || cov > top.cov) top = { s, cov };
      }
      if (!top) continue;
      const v = (dps(k, 1) * top.cov) / c;
      if (!best || v > best.v)
        best = {
          v,
          act: () => {
            st.coins -= c;
            st.towers.push({
              x: top.s.x,
              y: top.s.y,
              key: k,
              lv: 1,
              spent: c,
              cool: 0,
            });
          },
        };
    }
    for (const t of st.towers) {
      const c = B.upgradeCost(t.key, t.lv, rules);
      if (c === null || c > st.coins) continue;
      const r0 = B.towerStats(t.key, t.lv).r,
        r1 = B.towerStats(t.key, t.lv + 1).r;
      const v =
        (dps(t.key, t.lv + 1) * g.cover(t.x, t.y, r1) -
          dps(t.key, t.lv) * g.cover(t.x, t.y, r0)) /
        c;
      if (!best || v > best.v)
        best = {
          v,
          act: () => {
            st.coins -= c;
            t.lv++;
            t.spent += c;
          },
        };
    }
    if (!best) return;
    best.act();
  }
}

function casualBot(st, g, rules, rnd) {
  for (let tries = 0; tries < 8; tries++) {
    if (rnd() < 0.25) return; // stops early, keeps some coins
    const affordable = KEYS.filter(
      (k) => !rules.banned.includes(k) && B.duckCost(k, rules) <= st.coins
    );
    if (rnd() < 0.2 && st.towers.length) {
      // occasionally upgrades a random duck
      const t = st.towers[Math.floor(rnd() * st.towers.length)],
        c = B.upgradeCost(t.key, t.lv, rules);
      if (c !== null && c <= st.coins) {
        st.coins -= c;
        t.lv++;
        t.spent += c;
      }
      continue;
    }
    if (!affordable.length) return;
    const k = affordable[Math.floor(rnd() * affordable.length)];
    const near = g.spots.filter((s) => s.near < 110 && free(st, s.x, s.y));
    if (!near.length) return;
    const s = near[Math.floor(rnd() * near.length)],
      c = B.duckCost(k, rules);
    st.coins -= c;
    st.towers.push({ x: s.x, y: s.y, key: k, lv: 1, spent: c, cool: 0 });
  }
}

/* ----- one run, same rules as GameScene.update ----- */
function play(ch, bot, rnd) {
  const R = ch.rules,
    st = { lives: R.lives, coins: R.startCoins, towers: [], kills: 0, lost: 0 };
  let g = geo.get(ch.map.id + ':0');
  const at = (d) =>
    g.pts[
      Math.min(
        g.pts.length - 1,
        Math.max(0, Math.round((d / g.len) * (g.pts.length - 1)))
      )
    ];
  for (let round = 1; round <= B.ROUNDS; round++) {
    g = geo.get(ch.map.id + ':' + (round - 1)); // each round is played on its own map layout
    if (round > 1) {
      // ducks the new road covers are picked up and refunded in full
      const keep = [];
      for (const t of st.towers) {
        if (g.distPath(t.x, t.y) < 38) st.coins += t.spent;
        else keep.push(t);
      }
      st.towers = keep;
    }
    bot(st, g, R, rnd);
    const kinds = waveKinds(ch.seed, round, R),
      powers = wavePowers(ch.seed, round, R),
      boss = B.isBossRound(round, R);
    let toSpawn = kinds.length,
      spawnT = 0,
      now = 0;
    const enemies = [],
      hits = [];
    st.towers.forEach((t) => {
      t.cool = 0;
    });
    while (toSpawn > 0 || enemies.length) {
      const dt = 20;
      now += dt;
      if (toSpawn > 0 && (spawnT -= dt) <= 0) {
        const idx = kinds.length - toSpawn,
          kindAt = kinds[idx];
        spawnT = B.TUNE.spawnMs;
        toSpawn--;
        const isBoss = boss && toSpawn === 0,
          kind = isBoss ? 'normal' : kindAt;
        const power = isBoss ? null : powers[idx],
          hp = B.gooseHp(round, R, kind, isBoss);
        enemies.push({
          d: g.len * GATE_T,
          hp,
          max: hp,
          kind,
          boss: isBoss,
          power,
          shield: power === 'shield' ? B.POWER_TUNE.shield : 0,
          v: B.gooseSpeed(round, R, kind, isBoss),
        });
      }
      const PT = B.POWER_TUNE,
        honkers = enemies.filter((o) => o.power === 'honk' && !o.dead);
      for (const e of enemies) {
        if (e.power === 'regen' && e.hp < e.max)
          e.hp = Math.min(e.max, e.hp + (e.max * PT.regenPerSec * dt) / 1000);
        const boosted = honkers.some(
          (o) => o !== e && Math.abs(o.d - e.d) <= PT.honkRange * 40
        );
        e.d +=
          (e.v *
            (e.power === 'speed' ? PT.speedMul : 1) *
            (boosted ? PT.honkMul : 1) *
            dt) /
          1000;
        if (e.d >= g.len * STAND_T && !e.dead) {
          e.dead = true;
          st.lives -= B.leakCost(e.boss);
        }
      }
      // geese peck ducks beside the path; a duck at 0 health is gone for good (no refund), and an upgrade heals
      for (const t of st.towers) {
        if (t.hpLv !== t.lv) {
          t.hp = B.duckMaxHp(t.key, t.lv);
          t.hpLv = t.lv;
        }
        for (const e of enemies) {
          if (e.dead) continue;
          const [x, y] = at(e.d);
          if ((x - t.x) ** 2 + (y - t.y) ** 2 <= B.TUNE.peck.range ** 2)
            t.hp -= (B.peckDps(e.kind, e.boss) * dt) / 1000;
        }
      }
      const before = st.towers.length;
      st.towers = st.towers.filter((t) => t.hp > 0);
      st.lost += before - st.towers.length;
      for (const t of st.towers) {
        t.cool -= dt;
        if (t.cool > 0) continue;
        const s = B.towerStats(t.key, t.lv);
        let tgt = null;
        for (const e of enemies) {
          if (e.dead) continue;
          const [x, y] = at(e.d);
          if (
            (x - t.x) ** 2 + (y - t.y) ** 2 <= s.r * s.r &&
            (!tgt || e.d > tgt.d)
          )
            tgt = e;
        }
        if (tgt) {
          t.cool = s.rate;
          hits.push({ when: now + 160, e: tgt, dmg: s.dmg });
        }
      }
      for (let i = hits.length - 1; i >= 0; i--) {
        const h = hits[i];
        if (h.when > now) continue;
        hits.splice(i, 1);
        if (h.e.dead) continue;
        let dmg = B.hitDamage(h.dmg, h.e.kind);
        if (h.e.shield > 0) {
          const a = Math.min(h.e.shield, dmg);
          h.e.shield -= a;
          dmg -= a;
        }
        h.e.hp -= dmg;
        if (h.e.hp <= 0) {
          h.e.dead = true;
          st.kills++;
          st.coins += B.popReward(h.e.kind, h.e.boss, R);
        }
      }
      for (let i = enemies.length - 1; i >= 0; i--)
        if (enemies[i].dead) enemies.splice(i, 1);
      if (st.lives <= 0)
        return { won: false, round, lives: 0, kills: st.kills, lost: st.lost };
    }
    st.coins += B.roundBonus(round, R);
  }
  return {
    won: true,
    round: B.ROUNDS,
    lives: st.lives,
    kills: st.kills,
    lost: st.lost,
  };
}

/* ----- report ----- */
const geo = new Map(
  MAPS.flatMap((m) => m.layouts.map((l, i) => [m.id + ':' + i, geometry(l)]))
);
const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const out = { practice: [], daily: {} };

console.log(
  `rounds ${B.ROUNDS}, lives ${B.TUNE.lives}, start coins ${B.TUNE.startCoins}\n`
);
console.log(
  'PRACTICE (standard rules)        strong bot              casual bot (40 runs)'
);
for (const m of MAPS) {
  const ch = practiceChallenge(m);
  const s = play(ch, strongBot, mulberry(1));
  const cas = Array.from({ length: 40 }, (_, i) =>
    play(ch, casualBot, mulberry(100 + i))
  );
  const row = {
    map: m.name,
    strong: s,
    casualWin: cas.filter((r) => r.won).length / cas.length,
    casualRound: avg(cas.map((r) => r.round)),
    casualReach6: cas.filter((r) => r.round >= 4).length / cas.length,
  };
  out.practice.push(row);
  console.log(
    `  ${m.name.padEnd(15)} ${(s.won ? `WON, ${s.lives} lives left, ${s.lost} ducks lost` : `lost at round ${s.round}, ${s.lost} ducks lost`).padEnd(34)} wins ${(row.casualWin * 100).toFixed(0).padStart(3)}%  avg round ${row.casualRound.toFixed(1)}  reach round 4: ${(row.casualReach6 * 100).toFixed(0)}%`
  );
}

console.log('\nDAILY (56 days, rotating map + twist)');
const byTwist = {};
let strongWins = 0,
  days = 0;
for (let i = 0; i < 56; i++) {
  const date = new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10),
    ch = dailyChallenge(date);
  const s = play(ch, strongBot, mulberry(7));
  const cas = Array.from({ length: 12 }, (_, j) =>
    play(ch, casualBot, mulberry(500 + j))
  );
  (byTwist[ch.twist.name] ??= []).push({
    s,
    casual: avg(cas.map((r) => r.round)),
  });
  strongWins += s.won ? 1 : 0;
  days++;
}
for (const [t, rs] of Object.entries(byTwist)) {
  const w = rs.filter((r) => r.s.won).length;
  console.log(
    `  ${t.padEnd(15)} strong wins ${w}/${rs.length}  avg lives left ${avg(
      rs.map((r) => r.s.lives)
    )
      .toFixed(1)
      .padStart(
        4
      )}  casual avg round ${avg(rs.map((r) => r.casual)).toFixed(1)}`
  );
}
console.log(
  `  overall strong win rate ${((strongWins / days) * 100).toFixed(0)}%`
);
out.daily = { strongWinRate: strongWins / days, byTwist };
if (process.argv.includes('--json')) console.log(JSON.stringify(out));
