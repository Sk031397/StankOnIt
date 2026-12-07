import { context } from '@devvit/web/client';
import { dailyChallenge, isDateKey, parseOverride, practiceChallenge, todayKey, type Challenge } from '../shared/daily';
import { mapById } from '../shared/maps';
import { pendingLevel } from './shared';

/** The daily challenge for the post being viewed: its own date from postData, else today (UTC). */
export function dailyForPost(): Challenge {
  let date: unknown, over: unknown;
  try { date = context.postData?.date; over = context.postData?.override; } catch { /* not running inside Devvit */ }
  return dailyChallenge(isDateKey(date) ? date : todayKey(), parseOverride(over));
}

/**
 * What this page should play. game.html?level=<map id> is a practice run from the Levels menu;
 * anything else is the post's daily challenge.
 */
export function currentChallenge(): Challenge {
  const level = new URLSearchParams(window.location.search).get('level') ?? pendingLevel();
  const map = level ? mapById(level) : undefined;
  return map ? practiceChallenge(map) : dailyForPost();
}
