import { Hono } from 'hono';
import { telemetry } from '@devvit/analytics/server/reddit';

/**
 * Server-side transport for the Devvit Journeys client SDK.
 *
 * The SDK posts browser requests to the /api/telemetry/journey/* paths.
 * server/index.ts mounts this router at /api/telemetry, so /journey/start
 * becomes /api/telemetry/journey/start. Each handler checks its JSON boundary,
 * then forwards a small event to Devvit's telemetry plugin. Game APIs stay in a
 * separate router, making this whole file the transport layer for Journeys.
 *
 * The client SDK owns Journey ID creation and storage. The browser sends the
 * ID with progress and end events, and includes it with interactions when it
 * is available. Devvit returns a receipt for each event. A denied receipt can
 * mean the app is not allowlisted yet; it does not mean gameplay failed.
 */
export const journeys = new Hono();

/** Narrow arbitrary parsed JSON to an object before reading its properties. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Require a text value containing something other than whitespace. */
function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/** Start a Journey. The client SDK creates or reuses its active Journey ID. */
journeys.post('/journey/start', async (c) => {
  return c.json(await telemetry.startJourney());
});

/**
 * Report progress as a number between zero and one. Checking the range here
 * protects the telemetry contract even if a future client sends bad data.
 */
journeys.post('/journey/progress', async (c) => {
  const body: unknown = await c.req.json();
  if (
    !isRecord(body) ||
    !nonEmptyString(body.journeyId) ||
    typeof body.progress !== 'number'
  ) {
    return c.json(
      { error: 'journeyId and a numeric progress value are required.' },
      400
    );
  }
  if (
    !Number.isFinite(body.progress) ||
    body.progress < 0 ||
    body.progress > 1
  ) {
    return c.json({ error: 'progress must be between 0 and 1.' }, 400);
  }

  // Forward only the fields the telemetry API understands. Optional labels
  // help describe this event but carry no guesses or personal information.
  return c.json(
    await telemetry.journeyProgress({
      journeyId: body.journeyId,
      progress: body.progress,
      ...(typeof body.action === 'string' ? { action: body.action } : {}),
      ...(typeof body.actionDetails === 'string'
        ? { actionDetails: body.actionDetails }
        : {}),
    })
  );
});

/**
 * Report a named, discrete action such as `guess_submitted` or `help_opened`.
 * The SDK can emit an interaction while a start request is still settling, so
 * journeyId is optional at this boundary. The telemetry plugin receives an
 * empty string in that rare case, matching Devvit's standard router behavior.
 */
journeys.post('/journey/interaction', async (c) => {
  const body: unknown = await c.req.json();
  if (!isRecord(body) || !nonEmptyString(body.action)) {
    return c.json({ error: 'A non-empty action is required.' }, 400);
  }
  return c.json(
    await telemetry.journeyInteraction({
      journeyId: nonEmptyString(body.journeyId) ? body.journeyId : '',
      action: body.action,
      actionDetails:
        typeof body.actionDetails === 'string' ? body.actionDetails : '',
    })
  );
});

/**
 * Close a Journey and attach the small game outcome, if supplied. The route
 * accepts only a boolean win and numeric score, never an answer or guess list.
 */
journeys.post('/journey/end', async (c) => {
  const body: unknown = await c.req.json();
  if (!isRecord(body) || !nonEmptyString(body.journeyId)) {
    return c.json({ error: 'journeyId is required.' }, 400);
  }
  if (body.complete !== undefined && typeof body.complete !== 'boolean') {
    return c.json({ error: 'complete must be a boolean.' }, 400);
  }

  const game = body.game;
  if (
    game !== undefined &&
    (!isRecord(game) ||
      typeof game.win !== 'boolean' ||
      typeof game.score !== 'number')
  ) {
    return c.json(
      { error: 'game must contain a boolean win and numeric score.' },
      400
    );
  }

  // Build an allowlisted payload instead of forwarding the whole request body.
  return c.json(
    await telemetry.endJourney({
      journeyId: body.journeyId,
      complete: typeof body.complete === 'boolean' ? body.complete : false,
      ...(isRecord(game) &&
      typeof game.win === 'boolean' &&
      typeof game.score === 'number'
        ? { game: { win: game.win, score: game.score } }
        : {}),
    })
  );
});

/**
 * Report that the expanded game is ready. Devvit measures startup time for
 * App.Ready automatically, so the browser does not need to send a duration.
 */
journeys.post('/journey/app-ready', async (c) => {
  return c.json(await telemetry.appReady());
});
