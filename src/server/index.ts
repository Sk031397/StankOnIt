import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { createServer, getServerPort } from '@devvit/web/server';
import { api } from './routes/api';
import { menu } from './routes/menu';
import { triggers } from './routes/triggers';
import { journeys } from './routes/journeys';
import { forms } from './routes/forms';
const app = new Hono();
const internal = new Hono();

internal.route('/menu', menu);
internal.route('/triggers', triggers);
internal.route('/forms', forms);

app.route('/api', api);
app.route('/internal', internal);
app.route('/api/telemetry', journeys);
serve({
  fetch: app.fetch,
  createServer,
  port: getServerPort(),
});
