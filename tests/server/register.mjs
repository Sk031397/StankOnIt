// Loader for the server tests: imports of `@devvit/web/server` get the in-memory fake (fake-devvit.ts), and the app's
// extension-less TypeScript imports resolve to their .ts files. Used by `npm run test:server` through `--import`.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const fake = pathToFileURL(path.resolve('tests/server/fake-devvit.ts')).href;

register(
  'data:text/javascript,' +
    encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec === '@devvit/web/server') return { url: ${JSON.stringify(fake)}, shortCircuit: true };
    try { return await next(spec, ctx); }
    catch (e) { if (spec.startsWith('.') && !/\\.[a-z]+$/.test(spec)) return next(spec + '.ts', ctx); throw e; }
  }`)
);
