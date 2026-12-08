// Unit tests for the rules every player and the server must agree on: waves, scores, streaks, challenge seeds,
// map data and the text cleaners for anything moderators or players type in.
// Run:  npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENT_TWISTS, LAUNCH_DATE, TWISTS, WORLD_RULES, challengeTag, dailyChallenge, dayNumber, maxKills,
  parseOverride, practiceChallenge, waveKinds, wavePowers,
} from '../src/shared/daily.ts';
import { ROUNDS, TUNE, duckMaxHp, effRound, geeseInRound, hitDamage, roundBonus } from '../src/shared/balance.ts';
import { MAPS, GATE_T, STAND_T, UNLOCK_ROUND, samplePath } from '../src/shared/maps.ts';
import { MAX_ROUND, decodeScore, encodeScore } from '../src/shared/api.ts';
import {
  activeStreak, bossHp, bossTitle, dueForCheck, isCosmetic, isWeekly, legacyOutfit, nextGoal, nextStreak, parseIdentity, prevDay, rewardFor, standLabel,
} from '../src/shared/community.ts';
import { localLabel, userTimezone } from '../src/server/core/time.ts';
import { resizeDecision } from '../src/shared/layout.ts';

const dates = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 11, 1 + i)).toISOString().slice(0, 10));

/* ----- waves: client, server and the round preview all read the same plan ----- */

test('every round has one kind and one power-up slot per goose, and the server bound matches', () => {
  for (const date of dates) {
    const ch = dailyChallenge(date);
    let total = 0;
    for (let r = 1; r <= ROUNDS; r++) {
      const n = geeseInRound(r, ch.rules);
      assert.ok(n >= 3, `${date} round ${r} has only ${n} geese`);
      assert.equal(waveKinds(ch.seed, r, ch.rules).length, n);
      assert.equal(wavePowers(ch.seed, r, ch.rules).length, n);
      total += n;
      assert.equal(maxKills(r, ch.rules), total);
    }
  }
});

test('wave plans never ask for more runners and armored geese than geese', () => {
  for (const map of MAPS) {
    const ch = practiceChallenge(map);
    for (const row of ch.rules.waves ?? []) assert.ok(row.runner + row.armored <= 0.9 && row.runner >= 0 && row.armored >= 0);
    assert.equal(ch.rules.waves?.length, ROUNDS);
  }
});

test('difficulty ramps up over the rounds', () => {
  const ch = practiceChallenge(MAPS[0]!);
  assert.ok(geeseInRound(ROUNDS, ch.rules) > geeseInRound(1, ch.rules));
  assert.ok(roundBonus(ROUNDS, ch.rules) > roundBonus(1, ch.rules));
  assert.equal(effRound(ROUNDS), 10);
});

test('power-ups never appear before the round they start in, and bosses are left alone by the plan size', () => {
  const ch = dailyChallenge(dates[3]!);
  assert.ok(wavePowers(ch.seed, 1, ch.rules).every((p) => p === null));
  const seen = new Set(wavePowers(ch.seed, ROUNDS, ch.rules).filter(Boolean));
  for (const p of seen) assert.ok(['speed', 'shield', 'regen', 'honk'].includes(p as string));
});

/* ----- daily challenges and their seeds ----- */

test('a day always produces the same challenge', () => {
  for (const date of dates) {
    const a = dailyChallenge(date), b = dailyChallenge(date);
    assert.equal(a.twist.id, b.twist.id);
    assert.equal(a.map.id, b.map.id);
    assert.deepEqual(a.rules, b.rules);
  }
});

test('Daily numbers count from launch, and every 7th day is a weekly', () => {
  assert.equal(dayNumber(LAUNCH_DATE), 1);
  assert.equal(dayNumber('2026-12-07'), 7);
  assert.equal(dailyChallenge('2026-12-07').weekly, true);
  assert.equal(dailyChallenge('2026-12-06').weekly, false);
  assert.ok(isWeekly(14) && !isWeekly(0) && !isWeekly(8));
  assert.equal(challengeTag(dailyChallenge('2026-12-07')), 'Weekly #7');
  assert.equal(challengeTag(dailyChallenge('2026-12-06')), 'Daily #6');
});

test('a moderator override picks the twist and map, and a variant gives a challenge its own seed', () => {
  const date = '2026-12-10', auto = dailyChallenge(date);
  const other = TWISTS.find((t) => t.id !== auto.twist.id)!;
  const picked = dailyChallenge(date, parseOverride({ twist: other.id, map: 'frosty-fen' }));
  assert.equal(picked.twist.id, other.id);
  assert.equal(picked.map.id, 'frosty-fen');
  const a = dailyChallenge(date, parseOverride({ variant: 'abc123', by: 'sam', map: 'pond-park', twist: 'goose-rush' }));
  const b = dailyChallenge(date, parseOverride({ variant: 'zzz999', by: 'sam', map: 'pond-park', twist: 'goose-rush' }));
  assert.equal(a.custom, true);
  assert.equal(a.weekly, false);
  assert.notEqual(a.seed, b.seed);
  assert.equal(a.seed, dailyChallenge(date, parseOverride({ variant: 'abc123', by: 'sam', map: 'pond-park', twist: 'goose-rush' })).seed);
  assert.equal(challengeTag(a), 'Challenge');
});

test('holiday twists replace the random one, but a moderator choice still wins', () => {
  for (const e of EVENT_TWISTS) {
    const date = `2027-${e.on}`;
    assert.equal(dailyChallenge(date).twist.id, e.id);
  }
  assert.equal(dailyChallenge('2027-12-25', parseOverride({ twist: 'goose-rush' })).twist.id, 'goose-rush');
});

test("a subreddit's own twist names show up but keep the twist's effect", () => {
  const plain = dailyChallenge('2026-12-09'), named = dailyChallenge('2026-12-09', undefined, { [plain.twist.id]: { n: 'Soggy Bottom', d: 'Wet.' } });
  assert.equal(named.twist.name, 'Soggy Bottom');
  assert.equal(named.twist.desc, 'Wet.');
  assert.deepEqual(named.rules, plain.rules);
});

test('every world has a rule and every twist id is unique', () => {
  for (const m of MAPS) assert.ok(WORLD_RULES[m.id], m.id);
  const ids = [...TWISTS, ...EVENT_TWISTS].map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
});

/* ----- scores ----- */

test('score encoding round-trips and ranks wins above losses, then by lives or round', () => {
  const win = { round: MAX_ROUND, kills: 120, won: true, lives: 12 };
  assert.deepEqual(decodeScore(encodeScore(win)), win);
  const loss = { round: 4, kills: 90, won: false, lives: 0 };
  assert.deepEqual(decodeScore(encodeScore(loss)), loss);
  assert.ok(encodeScore(win) > encodeScore({ round: 4, kills: 999, won: false, lives: 0 }));
  assert.ok(encodeScore({ ...win, lives: 13 }) > encodeScore(win));
  assert.ok(encodeScore({ ...loss, round: 5 }) > encodeScore({ ...loss, kills: 900 }));
  assert.ok(encodeScore({ ...loss, kills: 91 }) > encodeScore(loss));
});

/* ----- streaks, goals, bosses ----- */

test('streaks extend on consecutive days, reset after a gap, and ignore replays and old posts', () => {
  assert.deepEqual(nextStreak(null, '2026-12-05', '2026-12-05'), { last: '2026-12-05', count: 1, best: 1 });
  assert.deepEqual(nextStreak({ last: '2026-12-04', count: 3, best: 3 }, '2026-12-05', '2026-12-05'), { last: '2026-12-05', count: 4, best: 4 });
  assert.deepEqual(nextStreak({ last: '2026-12-01', count: 5, best: 5 }, '2026-12-05', '2026-12-05'), { last: '2026-12-05', count: 1, best: 5 });
  assert.equal(nextStreak({ last: '2026-12-05', count: 2, best: 2 }, '2026-12-05', '2026-12-05'), null);
  assert.equal(nextStreak(null, '2026-12-04', '2026-12-05'), null);
  assert.equal(activeStreak({ last: '2026-12-04', count: 3, best: 3 }, '2026-12-05'), 3);
  assert.equal(activeStreak({ last: '2026-12-01', count: 3, best: 3 }, '2026-12-05'), 0);
  assert.equal(prevDay('2026-12-01'), '2026-11-30');
  assert.equal(rewardFor(1), null);
  assert.equal(rewardFor(7)?.id, 'gold');
  assert.equal(rewardFor(14)?.id, 'comet');
});

test('community goals scale with yesterday, never below the minimum, and the weekly boss is bigger', () => {
  assert.equal(nextGoal(null), 5000);
  assert.equal(nextGoal(10), 2000);
  assert.ok(nextGoal(8000) > 8000);
  assert.equal(bossHp(3000, 7), 6000);
  assert.equal(bossHp(3000, 6), 3000);
});

test('boss names: moderators first, then the subreddit on weekly days, then the champion', () => {
  assert.equal(bossTitle({ boss: 'Big Honk' }, 'cats', 3, false), 'Big Honk');
  assert.equal(bossTitle(undefined, 'cats', 7, true), 'The Great r/cats Goose');
  assert.equal(bossTitle({ honor: 'sam' }, 'cats', 3, false), "u/sam's Goose");
  assert.ok(bossTitle(undefined, 'cats', 3, false).length > 0);
  assert.equal(standLabel(undefined, 'cats'), 'r/cats Lemonade');
  assert.equal(standLabel({ stand: 'Cat Cola' }, 'cats'), 'Cat Cola');
  assert.equal(standLabel(undefined, undefined), 'LEMONADE');
});

/* ----- text that moderators and players can type: it must come out short and plain ----- */

test('overrides drop unknown twists and maps, bad variants and names, and cut long notes', () => {
  assert.equal(parseOverride({ twist: 'nope', map: 'nowhere' }), undefined);
  assert.equal(parseOverride('x'), undefined);
  const o = parseOverride({ twist: 'goose-rush', map: 'pond-park', note: 'x'.repeat(300), variant: 'BAD!', by: 'bad name' })!;
  assert.equal(o.note?.length, 90);
  assert.equal(o.variant, undefined);
  assert.equal(o.by, undefined);
  assert.equal(parseOverride({ twist: 'goose-rush', voted: true })?.voted, true);
  assert.equal(parseOverride({ map: 'pond-park', voted: true })?.voted, undefined);
});

test('identity settings are trimmed, capped and cleaned', () => {
  const id = parseIdentity({
    boss: '  Big\n\tHonk  ' + 'x'.repeat(100), stand: 's'.repeat(80), theme: 't'.repeat(200), honor: 'sam_1',
    alias: { 'goose-rush': { n: 'Soggy Bottom', d: 'd'.repeat(300) }, 'BAD ID': { n: 'x', d: 'y' }, 'snow-day': { n: '', d: 'no name' } },
  })!;
  assert.ok(id.boss!.length <= 28 && !/[\n\t]/.test(id.boss!));
  assert.ok(id.stand!.length <= 26);
  assert.ok(id.theme!.length <= 80);
  assert.equal(id.honor, 'sam_1');
  assert.deepEqual(Object.keys(id.alias!), ['goose-rush']);
  assert.ok(id.alias!['goose-rush']!.d.length <= 100);
  assert.equal(parseIdentity({ honor: 'not ok!' }), undefined);
  assert.equal(parseIdentity(null), undefined);
});

/* ----- maps ----- */

test('every world has one layout per round, and every path starts and ends off the island', () => {
  assert.ok(UNLOCK_ROUND <= ROUNDS && GATE_T < STAND_T);
  for (const m of MAPS) {
    assert.equal(m.layouts.length, ROUNDS, m.id);
    for (const l of m.layouts) {
      const pts = samplePath(l.path);
      const off = ([x, y]: [number, number]) => x <= 0 || x >= 800 || y <= 0 || y >= 540;
      assert.ok(off(pts[0]!), `${m.id} ${l.name} starts on the island`);
      assert.ok(off(pts.at(-1)!), `${m.id} ${l.name} ends on the island`);
      assert.ok(l.trees.length > 0 && l.pond.rx > 0);
    }
  }
});

/* ----- balance helpers ----- */

test('upgrades add health, armor never drops a hit below the floor, and fewer rounds keep the curve length', () => {
  assert.ok(duckMaxHp('quack', 3) > duckMaxHp('quack', 1));
  assert.equal(hitDamage(1, 'armored'), 0.5);
  assert.equal(hitDamage(0.1, 'armored'), 0.25);
  assert.equal(TUNE.rounds, ROUNDS);
});

/* ----- the moderator form's local times ----- */

test('post times show on the moderator\'s own clock, and a bad timezone falls back to UTC', () => {
  assert.equal(userTimezone('Nope/Zone'), 'UTC');
  assert.equal(userTimezone(undefined), 'UTC');
  assert.equal(userTimezone('Asia/Kolkata'), 'Asia/Kolkata');
  assert.equal(localLabel('2026-12-14', 9, 'UTC'), '9:00 AM');
  assert.equal(localLabel('2026-12-14', 9, 'America/New_York'), '4:00 AM');
  assert.equal(localLabel('2026-12-14', 1, 'America/New_York'), '8:00 PM (previous day)');
  assert.equal(localLabel('2026-12-14', 23, 'Asia/Kolkata'), '4:30 AM (next day)');
});

test('the old Snoo outfit id keeps working as the Comet duck, and unknown outfits are rejected', () => {
  assert.equal(legacyOutfit('snoo'), 'comet');
  assert.equal(legacyOutfit('crown'), 'crown');
  assert.ok(isCosmetic('comet') && isCosmetic('none'));
  assert.ok(!isCosmetic('snoo') && !isCosmetic('anything-else'));
});
test('account checks pick the players not checked for 14 days, oldest first, a batch at a time', () => {
  const day = 86_400_000, now = 100 * day;
  const rows = [
    { member: 'new', score: 0 },
    { member: 'recent', score: now - 2 * day },
    { member: 'old', score: now - 20 * day },
    { member: 'edge', score: now - 14 * day },
    { member: 'tomorrow', score: now - 14 * day + day }, // marked missing: due again one day later
  ];
  assert.deepEqual(dueForCheck(rows, now), ['new', 'old', 'edge']);
  assert.deepEqual(dueForCheck(rows, now, 14 * day, 2), ['new', 'old']);
  assert.deepEqual(dueForCheck(rows, now + day), ['new', 'old', 'edge', 'tomorrow']);
  assert.deepEqual(dueForCheck([], now), []);
});
test('frame resizes: toolbar-sized changes keep the layout still, real changes reload or refit', () => {
  const was = { w: 420, h: 700 };
  assert.equal(resizeDecision(was, { w: 420, h: 756 }, true), 'keep', 'a toolbar sliding away');
  assert.equal(resizeDecision(was, { w: 420, h: 700 }, true), 'keep');
  assert.equal(resizeDecision(was, { w: 421, h: 701 }, false), 'keep');
  assert.equal(resizeDecision(was, { w: 420, h: 650 }, true), 'shrink', 'never cut the bottom off');
  assert.equal(resizeDecision(was, { w: 700, h: 420 }, true), 'reload', 'rotated, nothing to lose');
  assert.equal(resizeDecision(was, { w: 700, h: 420 }, false), 'refit', 'rotated mid-run');
  assert.equal(resizeDecision(was, { w: 420, h: 1000 }, false), 'refit', 'expanded to full screen');
});