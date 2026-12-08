/**
 * A stand-in for `@devvit/web/server` in the server tests (tests/server/register.mjs swaps it in): an in-memory Redis with
 * the commands the app uses, a Reddit client that records what it was asked to post, and a request context the tests set.
 * Behaviour follows Devvit's own: missing keys read as undefined, sorted sets return { member, score }, zRank is ascending.
 */

type Z = Map<string, number>;
const strings = new Map<string, string>();
const hashes = new Map<string, Map<string, string>>();
const zsets = new Map<string, Z>();
const expiries = new Map<string, number>();

const alive = (k: string) => {
  const at = expiries.get(k);
  if (at !== undefined && at <= Date.now()) {
    strings.delete(k); hashes.delete(k); zsets.delete(k); expiries.delete(k);
  }
};
const hash = (k: string) => { alive(k); let h = hashes.get(k); if (!h) hashes.set(k, (h = new Map())); return h; };
const zset = (k: string) => { alive(k); let z = zsets.get(k); if (!z) zsets.set(k, (z = new Map())); return z; };
const sorted = (z: Z) => [...z.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]));

export const redis = {
  async get(k: string) { alive(k); return strings.get(k); },
  async set(k: string, v: string, o?: { expiration?: Date }) {
    strings.set(k, String(v));
    if (o?.expiration) expiries.set(k, o.expiration.getTime()); else expiries.delete(k);
    return 'OK';
  },
  async del(...ks: string[]) { for (const k of ks) { strings.delete(k); hashes.delete(k); zsets.delete(k); expiries.delete(k); } },
  async expire(k: string, seconds: number) { expiries.set(k, Date.now() + seconds * 1000); },
  async incrBy(k: string, n: number) { alive(k); const v = Number(strings.get(k) ?? 0) + n; strings.set(k, String(v)); return v; },

  async hGet(k: string, f: string) { return hash(k).get(f); },
  async hGetAll(k: string) { return Object.fromEntries(hash(k)); },
  async hSet(k: string, o: Record<string, string>) {
    const h = hash(k); let added = 0;
    for (const [f, v] of Object.entries(o)) { if (!h.has(f)) added++; h.set(f, String(v)); }
    return added;
  },
  async hDel(k: string, fs: string[]) { const h = hash(k); let n = 0; for (const f of fs) if (h.delete(f)) n++; return n; },
  async hIncrBy(k: string, f: string, n: number) { const h = hash(k); const v = Number(h.get(f) ?? 0) + n; h.set(f, String(v)); return v; },

  async zAdd(k: string, ...ms: { member: string; score: number }[]) { const z = zset(k); for (const m of ms) z.set(m.member, m.score); return ms.length; },
  async zScore(k: string, m: string) { return zset(k).get(m); },
  async zRank(k: string, m: string) { const i = sorted(zset(k)).findIndex(([x]) => x === m); return i < 0 ? undefined : i; },
  async zCard(k: string) { return zset(k).size; },
  async zIncrBy(k: string, m: string, n: number) { const z = zset(k); const v = (z.get(m) ?? 0) + n; z.set(m, v); return v; },
  async zRem(k: string, ms: string[]) { const z = zset(k); let n = 0; for (const m of ms) if (z.delete(m)) n++; return n; },
  async zRange(k: string, start: number, stop: number, o?: { by?: 'rank' | 'score'; reverse?: boolean }) {
    let rows = sorted(zset(k));
    if (o?.by === 'score') rows = rows.filter(([, s]) => s >= start && s <= stop);
    else {
      if (o?.reverse) rows.reverse();
      const n = rows.length, a = start < 0 ? n + start : start, b = stop < 0 ? n + stop : stop;
      rows = rows.slice(a, b + 1);
    }
    return rows.map(([member, score]) => ({ member, score }));
  },
};

/* ----- Reddit: records every post and comment, and answers lookups from what the test set up ----- */

export type Posted = { kind: 'post'; id: string; title: string; postData: Record<string, unknown> };
export type Commented = { kind: 'comment'; id: string; parent: string; text: string; runAs: string; stickied: boolean };

let ids = 0;
export const state = {
  user: 'alice' as string | undefined, // who is making the request (undefined = logged out)
  posts: [] as Posted[],
  comments: [] as Commented[],
  scores: new Map<string, number>(), // comment id -> upvote score, for the twist vote
  accounts: new Set<string>(), // accounts that exist; others are reported as not found
  lookupFails: new Set<string>(), // usernames whose lookup throws (a Reddit hiccup)
};

export const reddit = {
  async getCurrentUsername() { return state.user; },
  async submitCustomPost(o: { title: string; postData?: Record<string, unknown> }) {
    const id = `t3_p${++ids}`;
    state.posts.push({ kind: 'post', id, title: o.title, postData: o.postData ?? {} });
    return { id };
  },
  async submitComment(o: { id: string; text: string; runAs?: string }) {
    const c: Commented = { kind: 'comment', id: `t1_c${++ids}`, parent: o.id, text: o.text, runAs: o.runAs ?? 'APP', stickied: false };
    state.comments.push(c);
    return { id: c.id, distinguish: async (sticky: boolean) => { c.stickied = sticky; } };
  },
  async getCommentById(id: string) { return { id, score: state.scores.get(id) ?? 1 }; },
  async getUserByUsername(name: string) {
    if (state.lookupFails.has(name)) throw new Error('Reddit is having trouble');
    return state.accounts.has(name) ? { username: name } : undefined;
  },
};

/** The request context: which post is open, its data, and the subreddit. Tests set these directly. */
export const context: { postId?: string | undefined; postData?: Record<string, unknown> | undefined; subredditName?: string | undefined } = {
  subredditName: 'testsub',
};

/** Start each test from an empty world. */
export function reset() {
  strings.clear(); hashes.clear(); zsets.clear(); expiries.clear();
  state.user = 'alice'; state.posts = []; state.comments = []; state.scores.clear(); state.accounts.clear(); state.lookupFails.clear();
  context.postId = undefined; context.postData = undefined; context.subredditName = 'testsub';
  ids = 0;
}

/** Peek at storage from a test. */
export const peek = { strings, hashes, zsets };
