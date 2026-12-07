/** Redis key layout, in one place so the scheduler and the API can't drift apart. */
export const keys = {
  dailyPost: (date: string) => `daily:${date}:post`, // date -> post id
  scoreThread: (postId: string) => `daily:thread:${postId}`, // post id -> stickied comment id
  board: (postId: string) => `lb:post:${postId}`, // zset: username -> best score on that post
  allTime: 'lb:all', // zset: username -> best score anywhere
  shared: (postId: string, user: string) => `lb:shared:${postId}:${user}`,
  lastRun: (postId: string, user: string) => `lb:last:${postId}:${user}`,
  community: (postId: string) => `community:${postId}`, // hash: geese, ducks, runs, goal
  damage: (postId: string) => `boss:dmg:${postId}`, // zset: username -> geese popped on that post (boss damage)
  unlocks: (user: string) => `unlocks:${user}`, // hash: cosmetic id -> '1' (earned from bosses)
  loadout: (user: string) => `loadout:${user}`, // hash: outfit, main
  hour: (date: string) => `daily:${date}:hour`,           // UTC hour a moderator chose for that day's post (default 9)
  challengesBy: (user: string, date: string) => `challenge:user:${user}:${date}`, // how many challenge posts a player made that day
  challengesAll: (date: string) => `challenge:all:${date}`,                         // and how many the whole subreddit did
  exampleChallenge: 'examples:challenge',                                         // post id of the showcase challenge post
  identity: 'identity',                                                          // hash: the moderators' boss name, sign text, theme line, flair switch, twist names
  hof: 'hof:days',                                                               // hash: date -> that day's champion (JSON)
  hofWins: 'hof:wins',                                                           // zset: username -> days won
  vote: (date: string) => `vote:${date}`,                                         // JSON: the twist candidates voted on for that date
  override: (date: string) => `daily:${date}:override`, // hash: twist, map, note set by a moderator
  streak: (user: string) => `streak:${user}`, // hash: last, count, best
};
