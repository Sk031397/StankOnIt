/** Redis key layout, in one place so the scheduler and the API can't drift apart. */
export const keys = {
  dailyPost: (date: string) => `daily:${date}:post`, // date -> post id
  scoreThread: (postId: string) => `daily:thread:${postId}`, // post id -> stickied comment id
  board: (postId: string) => `lb:post:${postId}`, // zset: username -> best score on that post
  allTime: 'lb:all', // zset: username -> best score anywhere
  worlds: (board: string) => `${board}:world`, // hash: username -> world (map id) of their best score on that board
  shared: (postId: string, user: string) => `lb:shared:${postId}:${user}`,
  lastRun: (postId: string, user: string) => `lb:last:${postId}:${user}`,
  runSeen: (postId: string, user: string, runId: string) => `lb:run:${postId}:${user}:${runId}`, // hash: kills, ducks already counted for this run
  lastSave: (postId: string, user: string) => `lb:lastsave:${postId}:${user}`, // hash: the player's latest saved run here (round, kills, won, lives, world)
  scoreComment: (commentId: string) => `lb:comment:${commentId}`, // hash: the run a score comment describes (user, round, kills, won, lives, world)
  accepted: (user: string) => `rival:${user}`, // JSON: the score comment this player replied 'yes' to (lasts a day)
  shareAt: (postId: string, user: string) => `lb:shareat:${postId}:${user}`, // when the player last commented their score here
  community: (postId: string) => `community:${postId}`, // hash: geese, ducks, runs, goal
  damage: (postId: string) => `boss:dmg:${postId}`, // zset: username -> geese popped on that post (boss damage)
  unlocks: (user: string) => `unlocks:${user}`, // hash: cosmetic id -> '1' (earned from bosses)
  loadout: (user: string) => `loadout:${user}`, // hash: outfit, main
  hour: (date: string) => `daily:${date}:hour`,           // UTC hour a moderator chose for that day's post (default 9)
  challengesBy: (user: string, date: string) => `challenge:user:${user}:${date}`, // how many challenge posts a player made that day
  challengesAll: (date: string) => `challenge:all:${date}`,                         // and how many the whole subreddit did
  exampleChallenge: 'examples:challenge',                                         // post id of the showcase challenge post
  identity: 'identity',                                                          // hash: the moderators' boss name, sign text, theme line, twist names
  hof: 'hof:days',                                                               // hash: date -> that day's champion (JSON)
  hofWins: 'hof:wins',                                                           // zset: username -> days won
  vote: (date: string) => `vote:${date}`,                                         // JSON: the twist candidates voted on for that date
  postDate: (postId: string) => `post:date:${postId}`,                          // post id -> the game day it was made for
  sharedBy: (commentId: string) => `lb:sharedby:${commentId}`,                     // score comment id -> "postId|username", so deleting the comment frees the share
  players: 'players',                                                            // zset: every username the app has stored data for -> when its account was last checked (ms, 0 = never)
  playersMissed: 'players:missed',                                               // hash: username -> '1' once the account was not found (it must be missing twice in a row before data is removed)
  posts: 'posts',                                                                // zset: every post the app made -> when (ms), so a removed account can be cleared from each post's records
  override: (date: string) => `daily:${date}:override`, // hash: twist, map, note set by a moderator
  streak: (user: string) => `streak:${user}`, // hash: last, count, best
};
