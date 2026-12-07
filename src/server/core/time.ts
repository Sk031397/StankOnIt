/**
 * Showing UTC post hours in the moderator's own timezone. Devvit sends the viewer's IANA timezone
 * (for example "America/New_York") in the `devvit-accept-timezone` request header; without it we fall back to UTC.
 */

export const TIMEZONE_HEADER = 'devvit-accept-timezone';

/** A usable IANA timezone name, or "UTC" when the header is missing or not recognised. */
export function userTimezone(header: string | undefined | null): string {
  if (!header) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: header });
    return header;
  } catch {
    return 'UTC';
  }
}

/** The moment `utcHour`:00 UTC on `date` (YYYY-MM-DD). */
const at = (date: string, utcHour: number) => new Date(`${date}T${String(utcHour).padStart(2, '0')}:00:00Z`);

/** Sort key: the local calendar day and clock time of that moment, so options list in the order the moderator's clock shows. */
export function localSortKey(date: string, utcHour: number, tz: string): string {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(at(date, utcHour));
  return p;
}

/**
 * "4:00 AM" in the moderator's timezone, with "(previous day)" or "(next day)" when that clock time
 * falls on a different calendar day than the game day (which is the UTC date).
 */
export function localLabel(date: string, utcHour: number, tz: string): string {
  const when = at(date, utcHour);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(when);
  const localDay = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(when);
  const note = localDay < date ? ' (previous day)' : localDay > date ? ' (next day)' : '';
  return time + note;
}

/** Short zone name for help text, e.g. "EST" or "GMT+5:30". */
export function zoneName(date: string, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(at(date, 12));
  return parts.find(p => p.type === 'timeZoneName')?.value ?? tz;
}
