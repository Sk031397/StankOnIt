/** Redis key layout, in one place so the scheduler and the API can't drift apart. */
export const keys = {
  dailyPost: (date: string) => `daily:${date}:post`,          // date -> post id
  scoreThread: (postId: string) => `daily:thread:${postId}`,  // post id -> stickied comment id
  board: (postId: string) => `lb:post:${postId}`,              // zset: username -> best score on that post
  allTime: 'lb:all',                                           // zset: username -> best score anywhere
  shared: (postId: string, user: string) => `lb:shared:${postId}:${user}`,
  lastRun: (postId: string, user: string) => `lb:last:${postId}:${user}`,
  community: (postId: string) => `community:${postId}`,       // hash: geese, ducks, runs, goal
  damage: (postId: string) => `boss:dmg:${postId}`,      // zset: username -> geese popped on that post (boss damage)
  unlocks: (user: string) => `unlocks:${user}`,          // hash: cosmetic id -> '1' (earned from bosses)
  loadout: (user: string) => `loadout:${user}`,          // hash: outfit, main
  override: (date: string) => `daily:${date}:override`,   // hash: twist, map, note set by a moderator
  streak: (user: string) => `streak:${user}`,                  // hash: last, count, best
};
