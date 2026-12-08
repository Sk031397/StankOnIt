// Server tests: the real routes (scores, sharing, outfits, hall of fame, forms, menus, triggers) run against an in-memory
// Redis and a recording Reddit client (fake-devvit.ts), with the clock under the test's control.
// Run:  npm run test:server
import { test, beforeEach, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { api } from '../../src/server/routes/api.ts';
import { forms } from '../../src/server/routes/forms.ts';
import { menu } from '../../src/server/routes/menu.ts';
import { triggers } from '../../src/server/routes/triggers.ts';
import { keys } from '../../src/server/core/keys.ts';
import { decodeScore } from '../../src/shared/api.ts';
import { TWISTS } from '../../src/shared/daily.ts';
import { context, peek, reddit, redis, reset, state } from './fake-devvit.ts';

const DAY = 86_400_000;
const NOON = Date.parse('2026-12-10T12:00:00Z'); // Daily #10, an ordinary day

type App = { request: (path: string, init?: RequestInit) => Response | Promise<Response> };
async function call(app: App, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.request(path, body === undefined
    ? { method: 'GET', headers }
    : { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}
const as = (user: string | undefined) => { state.user = user; };
const later = (ms: number) => mock.timers.tick(ms);

/** Open a post the app made, the way a player's request would. */
function open(postId: string) {
  const p = state.posts.find((x) => x.id === postId);
  assert.ok(p, `no post ${postId}`);
  context.postId = postId;
  context.postData = p.postData;
}
/** The scheduler's run for the current time; returns the post it made (or found). */
async function dailyPost() {
  const r = await call(triggers, '/daily-post', {});
  assert.equal(r.status, 200);
  return r.body.postId as string | undefined;
}
const loss = (round: number, kills: number) => ({ round, kills, won: false, lives: 0, ducks: 3 });
/** Submit a run, then wait out the 20-second guard so the next one counts. */
async function run(body: unknown) {
  const r = await call(api, '/score', body);
  later(21_000);
  return r;
}

beforeEach(() => {
  reset();
  mock.timers.enable({ apis: ['Date'], now: NOON });
  console.error = () => {}; // routes log expected failures; keep the test output readable
  console.log = () => {};
});
afterEach(() => mock.timers.reset());

/* ----- scores ----- */

test('score submissions: impossible or unauthenticated runs are refused, valid ones are ranked and only the best is kept', async () => {
  assert.equal((await call(api, '/score', loss(2, 5))).status, 400, 'no post open');
  open((await dailyPost())!);
  as(undefined);
  assert.equal((await call(api, '/score', loss(2, 5))).status, 401, 'logged out');
  as('alice');
  for (const bad of [
    loss(2, 100_000), // more geese than the rounds had
    { round: 3, kills: 5, won: true, lives: 4, ducks: 3 }, // a win before the last round
    { round: 2, kills: 5, won: false, lives: 99, ducks: 3 }, // more lives than the rules give
    { round: 2, kills: 5, won: false, lives: 0, ducks: 1000 }, // more ducks than fit
    { round: 2.5, kills: 5, won: false, lives: 0, ducks: 3 },
    'nonsense',
  ]) assert.equal((await call(api, '/score', bad)).status, 400, JSON.stringify(bad));

  const first = await call(api, '/score', loss(2, 5));
  assert.equal(first.status, 200);
  assert.equal(first.body.newDailyBest, true);
  assert.equal(first.body.daily.rank, 1);
  assert.equal((await call(api, '/score', loss(3, 9))).status, 429, 'a second run 0 seconds later is too quick');

  later(21_000);
  const worse = await run(loss(1, 2));
  assert.equal(worse.body.newDailyBest, false, 'a worse run does not replace the best');
  assert.deepEqual(decodeScore((await redis.zScore(keys.board(context.postId!), 'alice'))!), { round: 2, kills: 5, won: false, lives: 0 });

  const win = await run({ round: 5, kills: 5, won: true, lives: 1, ducks: 3 });
  assert.equal(win.body.newDailyBest, true);
  assert.equal(win.body.newAllTimeBest, true);
  assert.equal(win.body.daily.won, true);

  as('bob');
  const bob = await run(loss(4, 30));
  assert.equal(bob.body.daily.rank, 2, 'any win ranks above any loss');
  const board = await call(api, '/leaderboard');
  assert.deepEqual(board.body.daily.map((e: { username: string }) => e.username), ['alice', 'bob']);
  assert.equal(board.body.me.daily.rank, 2);
});

test('a failed save frees the 20-second guard so the player can retry straight away', async () => {
  open((await dailyPost())!);
  const original = redis.zAdd;
  redis.zAdd = async () => { throw new Error('storage hiccup'); };
  assert.equal((await call(api, '/score', loss(2, 5))).status, 500);
  redis.zAdd = original;
  assert.equal((await call(api, '/score', loss(2, 5))).status, 200, 'retrying at once must not hit "too quick"');
});

/* ----- streaks ----- */

test("streaks build on today's daily, carry into the next day, and never on challenge posts or old posts", async () => {
  const day1 = (await dailyPost())!;
  open(day1);
  const a = await run(loss(2, 5));
  assert.equal(a.body.streak.count, 1);
  assert.equal(a.body.streak.extended, true);
  const again = await run(loss(2, 6));
  assert.equal(again.body.streak.extended, false, 'a second run the same day changes nothing');

  later(DAY);
  const day2 = (await dailyPost())!;
  open(day1);
  assert.equal((await run(loss(2, 7))).body.streak.extended, false, "replaying yesterday's post does not count");
  open(day2);
  const b = await run(loss(2, 5));
  assert.equal(b.body.streak.count, 2);

  // a challenge post on the same day: scores count, the streak does not move
  await call(forms, '/challenge', { map: ['pond-park'], twist: ['goose-rush'] });
  open(state.posts.at(-1)!.id);
  as('carol');
  const c = await run(loss(2, 5));
  assert.equal(c.status, 200);
  assert.equal(c.body.streak.extended, false);
  assert.equal(c.body.streak.count, 0);
  assert.notEqual(await redis.zScore(keys.allTime, 'carol'), undefined, 'challenge scores still reach the all-time board');
});

/* ----- community boss ----- */

test('every goose damages the community boss; the run that brings it down is the slayer, and helpers earn the Comet duck', async () => {
  const id = (await dailyPost())!;
  open(id);
  await redis.hSet(keys.community(id), { goal: '8' });
  const a = await run(loss(2, 5));
  assert.equal(a.body.community.geese, 5);
  assert.equal(a.body.community.slayer, null);
  assert.deepEqual(a.body.bossUnlocks, []);

  as('bob');
  const b = await run(loss(2, 5));
  assert.equal(b.body.community.geese, 10);
  assert.equal(b.body.community.slayer, 'bob');
  assert.deepEqual(b.body.bossUnlocks, ['comet']);
  assert.deepEqual(b.body.community.topDamage.map((t: { username: string }) => t.username).sort(), ['alice', 'bob']);

  as('alice');
  const st = await call(api, '/status');
  assert.ok(st.body.loadout.unlocked.includes('comet'), 'alice helped, so she gets it the next time the server sees her');
  as('dave');
  await call(api, '/status');
  assert.equal(await redis.hGet(keys.unlocks('dave'), 'comet'), undefined, 'no damage, no reward');
});

test('the weekly boss also gives the halo, and is named after the subreddit', async () => {
  context.postId = 't3_weekly';
  context.postData = { date: '2026-12-07', goal: 6 };
  await redis.hSet(keys.community('t3_weekly'), { goal: '6' });
  const r = await run(loss(2, 6));
  assert.deepEqual(r.body.bossUnlocks.sort(), ['comet', 'halo']);
  assert.equal(r.body.community.bossName, 'The Great r/testsub Goose');
  assert.equal(r.body.community.weekly, true);
});

/* ----- sharing a score ----- */

test('sharing: only after a run, posted as the player in reply to the stickied thread, once per post, and free again if deleted', async () => {
  const id = (await dailyPost())!;
  open(id);
  assert.equal((await call(api, '/share', {})).body.message, 'Play a run first');
  await run(loss(3, 12));
  const s = await call(api, '/share', { text: 'I am the best (ignored: the server writes the text)' });
  assert.equal(s.status, 200);
  const thread = state.comments.find((c) => c.stickied)!;
  assert.ok(thread, 'the score thread is stickied');
  assert.equal(thread.runAs, 'APP');
  const mine = state.comments.find((c) => c.id === s.body.commentId)!;
  assert.equal(mine.runAs, 'USER', 'the score is posted from the player account');
  assert.equal(mine.parent, thread.id, 'as a reply to the score thread');
  assert.match(mine.text, /round 3 and popped 12 geese/);
  assert.doesNotMatch(mine.text, /ignored/);
  assert.equal((await call(api, '/share', {})).status, 429, 'not again straight away');

  await call(triggers, '/on-comment-delete', { commentId: mine.id, postId: id });
  assert.equal(await redis.get(keys.shared(id, 'alice')), undefined, 'deleting the comment forgets it');
  later(61_000);
  assert.equal((await call(api, '/share', {})).status, 200, 'a minute later the player can comment again');
  as(undefined);
  assert.equal((await call(api, '/share', {})).status, 401);
});

/* ----- outfits ----- */

test('outfits: locked ones are refused, streak and boss rewards unlock them, and the old Snoo id still works', async () => {
  open((await dailyPost())!);
  assert.equal((await call(api, '/loadout', { outfit: 'crown', main: 'all' })).status, 403);
  assert.equal((await call(api, '/loadout', { outfit: 'cape', main: 'all' })).status, 400);
  assert.equal((await call(api, '/loadout', { outfit: 'none', main: 'goose' })).status, 400);
  await redis.hSet(keys.streak('alice'), { last: '2026-12-09', count: '4', best: '4' });
  const ok = await call(api, '/loadout', { outfit: 'crown', main: 'bread' });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.outfit, 'crown');
  assert.equal(ok.body.main, 'bread');
  await redis.hSet(keys.unlocks('alice'), { snoo: '1' }); // saved before the rename
  assert.equal((await call(api, '/loadout', { outfit: 'comet', main: 'all' })).status, 200);
  const st = await call(api, '/status');
  assert.equal(st.body.loadout.outfit, 'comet');
  as(undefined);
  assert.equal((await call(api, '/loadout', { outfit: 'none', main: 'all' })).status, 401);
});

/* ----- daily posts, the vote and the hall of fame ----- */

test('the scheduler makes one post per day once its hour has come, with a score thread and three vote comments', async () => {
  mock.timers.setTime(Date.parse('2026-12-10T05:00:00Z'));
  const early = await call(triggers, '/daily-post', {});
  assert.match(early.body.waiting, /9:00 UTC/);
  assert.equal(state.posts.length, 0, 'nothing before 09:00');

  mock.timers.setTime(NOON);
  const id = (await dailyPost())!;
  assert.equal((await dailyPost()), id, 'running again finds the same post');
  assert.equal(state.posts.length, 1);
  const post = state.posts[0]!;
  assert.match(post.title, /^Duck Defense Daily #10 \(Dec 10\): /);
  assert.equal(post.postData.date, '2026-12-10');
  assert.equal(await redis.get(keys.postDate(id)), '2026-12-10');
  assert.notEqual(await redis.zScore(keys.posts, id), undefined);
  assert.equal(await redis.hGet(keys.community(id), 'goal'), '5000');
  const votes = state.comments.filter((c) => /Vote for tomorrow/.test(c.text));
  assert.equal(votes.length, 3);
  assert.equal(new Set(votes.map((v) => v.text)).size, 3, 'three different twists');
  assert.equal(JSON.parse((await redis.get(keys.vote('2026-12-11')))!).length, 3);
});

test("the most upvoted twist becomes tomorrow's, but a tie, no votes, or a moderator's choice keep it from winning", async () => {
  await dailyPost();
  const saved = JSON.parse((await redis.get(keys.vote('2026-12-11')))!) as { twist: string; comment: string }[];
  state.scores.set(saved[1]!.comment, 7);
  later(DAY);
  await dailyPost();
  const next = state.posts.at(-1)!;
  assert.deepEqual(next.postData.override, { twist: saved[1]!.twist, voted: true });
  assert.ok(next.title.includes(TWISTS.find((t) => t.id === saved[1]!.twist)!.name));

  const saved2 = JSON.parse((await redis.get(keys.vote('2026-12-12')))!) as { comment: string }[];
  state.scores.set(saved2[0]!.comment, 4);
  state.scores.set(saved2[2]!.comment, 4);
  later(DAY);
  await dailyPost();
  assert.equal(state.posts.at(-1)!.postData.override, undefined, 'a tie picks nothing');

  // a moderator's choice for the day wins over the vote
  const saved3 = JSON.parse((await redis.get(keys.vote('2026-12-13')))!) as { twist: string; comment: string }[];
  state.scores.set(saved3[0]!.comment, 9);
  const other = TWISTS.find((t) => !saved3.some((s) => s.twist === t.id))!;
  await call(forms, '/schedule', { date: '2026-12-13', twist: [other.id], map: ['auto'], hour: ['9'] });
  later(DAY);
  await dailyPost();
  assert.equal((state.posts.at(-1)!.postData.override as { twist: string }).twist, other.id);
});

test("a twist with only the app's own upvote does not win the vote", async () => {
  await dailyPost();
  const saved = JSON.parse((await redis.get(keys.vote('2026-12-11')))!) as { comment: string }[];
  state.scores.set(saved[0]!.comment, 1); // just the app's own vote
  state.scores.set(saved[1]!.comment, 0);
  state.scores.set(saved[2]!.comment, 0);
  later(DAY);
  await dailyPost();
  assert.equal(state.posts.at(-1)!.postData.override, undefined);
});
test("yesterday's champion goes into the hall of fame and names today's boss", async () => {
  open((await dailyPost())!);
  await run({ round: 5, kills: 5, won: true, lives: 1, ducks: 3 });
  as('bob');
  await run(loss(3, 9));
  later(DAY);
  const today = (await dailyPost())!;
  const hall = await call(api, '/hall');
  assert.equal(hall.body.recent.length, 1);
  assert.equal(hall.body.recent[0].username, 'alice');
  assert.equal(hall.body.recent[0].date, '2026-12-10');
  assert.deepEqual(hall.body.wins, [{ username: 'alice', wins: 1 }]);
  open(today);
  assert.equal((await call(api, '/status')).body.community.bossName, "u/alice's Goose");
  assert.equal(state.posts.at(-1)!.postData.yesterday && (state.posts.at(-1)!.postData.yesterday as { champions: { username: string }[] }).champions[0]!.username, 'alice');
});

/* ----- moderator forms and menus ----- */

test('the schedule form refuses bad dates and days that already have a post, and saves the twist, world, note and hour', async () => {
  const toast = async (body: unknown) => (await call(forms, '/schedule', body)).body.showToast as string;
  assert.match(await toast({ date: 'tomorrow' }), /YYYY-MM-DD/);
  assert.match(await toast({ date: '2026-12-01' }), /already passed/);
  assert.match(await toast({ date: '2027-06-01' }), /within the next 60 days/);
  await dailyPost();
  assert.match(await toast({ date: '2026-12-10', twist: ['goose-rush'] }), /already has a post/);
  assert.match(await toast({ date: '2026-12-11', twist: ['goose-rush'], map: ['frosty-fen'], note: 'Be nice', hour: ['25'] }), /Pick a time/);

  const ok = await toast({ date: '2026-12-11', twist: ['goose-rush'], map: ['frosty-fen'], note: 'Be nice', hour: ['15'] });
  assert.match(ok, /go up at 3:00 PM UTC/);
  assert.deepEqual(await redis.hGetAll(keys.override('2026-12-11')), { twist: 'goose-rush', map: 'frosty-fen', note: 'Be nice' });
  // in the moderator's own timezone, the confirmation reads on their clock
  const ny = (await call(forms, '/schedule', { date: '2026-12-12', twist: ['auto'], map: ['pond-park'], hour: ['15'] }, { 'devvit-accept-timezone': 'America/New_York' })).body.showToast;
  assert.match(ny, /10:00 AM EST/);

  // the chosen hour holds the post back, and the choices are used
  mock.timers.setTime(Date.parse('2026-12-11T12:00:00Z'));
  assert.ok((await call(triggers, '/daily-post', {})).body.waiting);
  mock.timers.setTime(Date.parse('2026-12-11T15:00:00Z'));
  await dailyPost();
  const post = state.posts.at(-1)!;
  assert.match(post.title, /Front Page Rush on Frosty Fen/);
  assert.equal((post.postData.override as { note: string }).note, 'Be nice');
});

test('the schedule form lists post times on the moderator\'s clock', async () => {
  const r = await call(menu, '/schedule', {}, { 'devvit-accept-timezone': 'Asia/Kolkata' });
  const field = r.body.showForm.form.fields.find((f: { name: string }) => f.name === 'hour');
  assert.equal(field.type, 'select');
  assert.equal(field.options.length, 24);
  assert.ok(field.options.some((o: { label: string; value: string }) => o.value === '9' && o.label.startsWith('2:30 PM')));
  assert.doesNotMatch(JSON.stringify(field.options), /UTC/);
});

test('challenge posts: any logged-in member, lists only, own seed, and a daily limit that a failed post does not use up', async () => {
  as(undefined);
  assert.match((await call(forms, '/challenge', { map: ['pond-park'] })).body.showToast, /Log in/);
  as('alice');
  const made: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await call(forms, '/challenge', { map: ['desert-oasis'], twist: ['auto'], note: 'free text is ignored' });
    assert.match(r.body.navigateTo, /\/r\/testsub\/comments\/p\d+/);
    made.push(state.posts.at(-1)!.id);
  }
  const posts = made.map((id) => state.posts.find((p) => p.id === id)!);
  for (const p of posts) {
    assert.match(p.title, /^Duck Defense Challenge by u\/alice: .* on Desert Oasis$/);
    const o = p.postData.override as { by: string; variant: string; note?: string };
    assert.equal(o.by, 'alice');
    assert.equal(o.note, undefined, 'no free text on member posts');
  }
  assert.equal(new Set(posts.map((p) => (p.postData.override as { variant: string }).variant)).size, 3, 'each has its own waves');
  assert.match((await call(forms, '/challenge', { map: ['pond-park'] })).body.showToast, /3 challenges a day/);

  as('bob');
  const original = reddit.submitCustomPost;
  reddit.submitCustomPost = async () => { throw new Error('Reddit is down'); };
  assert.match((await call(forms, '/challenge', { map: ['pond-park'] })).body.showToast, /Could not create/);
  reddit.submitCustomPost = original;
  assert.equal(await redis.get(keys.challengesBy('bob', '2026-12-10')), '0', 'the failed attempt is given back');
});

test('the customize form changes how new posts look: boss, sign, theme and renamed twists', async () => {
  const saved = await call(forms, '/customize', {
    boss: 'Big Honk', stand: 'Cat Cola', theme: 'Welcome to the pond', aliasTwist0: ['goose-rush'], aliasName0: 'Zoomies', aliasDesc0: 'They zoom.',
    aliasTwist1: ['none'], aliasName1: 'ignored',
  });
  assert.match(saved.body.showToast, /Saved/);
  await call(forms, '/schedule', { date: '2026-12-10', twist: ['goose-rush'], map: ['auto'], hour: ['9'] });
  const post = state.posts.at(-1)!;
  assert.deepEqual(post.postData.identity, {
    boss: 'Big Honk', stand: 'Cat Cola', theme: 'Welcome to the pond', alias: { 'goose-rush': { n: 'Zoomies', d: 'They zoom.' } },
  });
  assert.match(post.title, /Zoomies/);
  open(post.id);
  assert.equal((await call(api, '/status')).body.community.bossName, 'Big Honk');

  await call(forms, '/customize', {}); // clearing every field goes back to the defaults
  assert.deepEqual(await redis.hGetAll(keys.identity), {});
});

test('the example posts menu makes a weekly, a daily and a challenge once, then reuses them', async () => {
  const r = await call(menu, '/examples', {});
  assert.match(r.body.showToast, /Weekly \(2026-12-07\), Daily \(2026-12-10\), Challenge/);
  assert.equal(state.posts.length, 3);
  await call(menu, '/examples', {});
  assert.equal(state.posts.length, 3, 'pressing it again makes nothing new');
});

/* ----- deletions and removed accounts ----- */

test('deleting a post removes everything stored about it, frees its date and takes its day out of the hall of fame', async () => {
  const id = (await dailyPost())!;
  open(id);
  await run(loss(3, 9));
  await call(api, '/share', {});
  later(DAY);
  await dailyPost(); // records alice as yesterday's champion
  assert.equal((await call(api, '/hall')).body.recent.length, 1);

  await call(triggers, '/on-post-delete', { postId: id });
  for (const k of [keys.board(id), keys.damage(id), keys.community(id)]) {
    assert.ok(!peek.zsets.get(k)?.size && !peek.hashes.get(k)?.size, `${k} should be gone`);
  }
  for (const k of [keys.scoreThread(id), keys.postDate(id), keys.dailyPost('2026-12-10'), keys.shared(id, 'alice')]) {
    assert.equal(await redis.get(k), undefined, `${k} should be gone`);
  }
  const hall = await call(api, '/hall');
  assert.equal(hall.body.recent.length, 0);
  assert.equal(await redis.zScore(keys.hofWins, 'alice'), 0);
  assert.notEqual(await redis.zScore(keys.allTime, 'alice'), undefined, "a player's own best result stays");
});

test('removed accounts: cleared after two misses a day apart, kept if they exist, and never cleared because of an error', async () => {
  const id = (await dailyPost())!;
  open(id);
  for (const user of ['alice', 'bob', 'carol']) {
    as(user);
    await run(loss(2, 5));
  }
  await redis.hSet(keys.streak('bob'), { last: '2026-12-10', count: '1', best: '1' });
  state.accounts.add('alice');
  state.lookupFails.add('carol');

  const first = await call(triggers, '/account-cleanup', {});
  assert.deepEqual({ removed: first.body.removed, waiting: first.body.waiting }, { removed: 0, waiting: 1 });
  assert.notEqual(await redis.zScore(keys.board(id), 'bob'), undefined, 'one miss is not enough');

  later(DAY + 1000);
  const second = await call(triggers, '/account-cleanup', {});
  assert.equal(second.body.removed, 1);
  assert.equal(await redis.zScore(keys.board(id), 'bob'), undefined);
  assert.equal(await redis.zScore(keys.allTime, 'bob'), undefined);
  assert.equal(await redis.zScore(keys.damage(id), 'bob'), undefined);
  assert.deepEqual(await redis.hGetAll(keys.streak('bob')), {});
  assert.equal(await redis.zScore(keys.players, 'bob'), undefined);

  assert.notEqual(await redis.zScore(keys.board(id), 'alice'), undefined, 'an existing account keeps everything');
  assert.notEqual(await redis.zScore(keys.board(id), 'carol'), undefined, 'a failed lookup is never treated as deleted');
  later(DAY + 1000);
  await call(triggers, '/account-cleanup', {});
  assert.notEqual(await redis.zScore(keys.allTime, 'carol'), undefined);
});
