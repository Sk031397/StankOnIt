// Lets Node's built-in test runner import the game's TypeScript files, which import each other without a file extension
// (the way the bundler wants). Used by `npm run test:unit` through `--import`.
import { register } from 'node:module';

register(
  'data:text/javascript,' +
    encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    try { return await next(spec, ctx); }
    catch (e) { if (spec.startsWith('.') && !/\\.[a-z]+$/.test(spec)) return next(spec + '.ts', ctx); throw e; }
  }`)
);
