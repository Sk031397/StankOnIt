import { context } from '@devvit/web/client';
import { dailyChallenge, isDateKey, todayKey, type Challenge } from '../shared/daily';

/**
 * The challenge for the post being viewed. Daily posts carry their date in postData,
 * so an old post keeps its own day's rules. Anything else falls back to today (UTC).
 */
export function currentChallenge(): Challenge {
  let date: unknown;
  try { date = context.postData?.date; } catch { /* not running inside Devvit */ }
  return dailyChallenge(isDateKey(date) ? date : todayKey());
}
