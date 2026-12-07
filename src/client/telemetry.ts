import { telemetry } from '@devvit/analytics/client/reddit';
import type { JourneyReceipt } from '@devvit/analytics/shared/reddit';

/**
 * Devvit Journeys for Duck Defense. One journey = one run, from pressing Play to win/loss/quit.
 * The SDK keeps the journey id in sessionStorage, so it survives splash.html -> game.html.
 * Telemetry must never break the game: every call is fire-and-forget and swallows errors.
 * Receipts that are not VALID (e.g. "not allowlisted yet" before review) are logged for debugging.
 * No personal data goes into action / actionDetails.
 */
function track(name: string, call: () => Promise<{ receipt: JourneyReceipt }>) {
  void call()
    .then((r) => {
      if (r?.receipt?.status !== 'JOURNEY_RECEIPT_VALID')
        console.debug(
          `[journeys] ${name}: ${r?.receipt?.message ?? 'no receipt (request failed)'}`
        );
    })
    .catch((e) => console.debug(`[journeys] ${name} failed`, e));
}

export const journey = {
  /** Game finished loading and is interactive. */
  ready: () => track('app_ready', () => telemetry.appReady()),
  /** Player explicitly started a run (Play / Play Again). Ends any stale journey first. */
  start: () =>
    track('start', async () => {
      if (telemetry.getActiveJourneyId())
        await telemetry.endJourney({ complete: false });
      return telemetry.startJourney();
    }),
  /** Round cleared: progress through the run's rounds. */
  roundCleared: (round: number, total: number) =>
    track('progress', () =>
      telemetry.progress({
        progress: Math.min(1, round / total),
        action: 'round_cleared',
        actionDetails: `round_${round}`,
      })
    ),
  /** A committed, stateless action, e.g. duck_placed / view_toggled / leaderboard_opened. */
  action: (action: string, actionDetails?: string) =>
    track(action, () =>
      telemetry.interaction(
        actionDetails === undefined ? { action } : { action, actionDetails }
      )
    ),
  /** Run is over. complete = played to the end (won); quitting or losing is incomplete. */
  end: (won: boolean, score: number, complete = won) =>
    track('end', () =>
      telemetry.endJourney({ complete, game: { win: won, score } })
    ),
  /** Player left mid-run. */
  quit: () => {
    if (telemetry.getActiveJourneyId())
      track('quit', () => telemetry.endJourney({ complete: false }));
  },
};
