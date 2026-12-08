import { context } from '@devvit/web/client';
import {
  dailyChallenge,
  isDateKey,
  parseOverride,
  practiceChallenge,
  todayKey,
  type Challenge,
} from '../shared/daily';
import { mapById } from '../shared/maps';
import { parseIdentity, standLabel, type PostIdentity } from '../shared/community';
import { pendingLevel } from './shared';

/** The daily challenge for the post being viewed: its own date from postData, else today (UTC). */
/** What the moderators set up for this post (boss name, sign text, twist names), captured when it was made. */
export function identityForPost(): PostIdentity | undefined {
  try {
    return parseIdentity(context.postData?.identity);
  } catch {
    return undefined; // not running inside Devvit
  }
}

/** The text for the lemonade stand sign on this post. */
export function standForPost(): string {
  let sub: string | undefined;
  try {
    sub = context.subredditName;
  } catch {
    /* not running inside Devvit */
  }
  return standLabel(identityForPost(), sub);
}

export function dailyForPost(): Challenge {
  let date: unknown, over: unknown;
  try {
    date = context.postData?.date;
    over = context.postData?.override;
  } catch {
    /* not running inside Devvit */
  }
  return dailyChallenge(
    isDateKey(date) ? date : todayKey(),
    parseOverride(over),
    identityForPost()?.alias
  );
}

/**
 * What this page should play. game.html?level=<map id> is a Levels run (standard rules on that map, still on the leaderboards);
 * anything else is the post's daily challenge.
 */
export function currentChallenge(): Challenge {
  const level =
    new URLSearchParams(window.location.search).get('level') ?? pendingLevel();
  const map = level ? mapById(level) : undefined;
  return map ? practiceChallenge(map) : dailyForPost();
}
