import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { devvit } from '@devvit/start/vite';

// The game's page uses a trimmed-down Phaser (see tools/phaser-lite.js): the full build carries physics, tilemaps and other
// parts the game never touches, which made the first load about 30% heavier. Types still come from the real package.
// Phaser's package "exports" only allow its main entry, so the deep imports in phaser-lite.js are pointed at the files directly.
const phaserLite = fileURLToPath(new URL('./tools/phaser-lite.js', import.meta.url));
// Phaser optionally loads a WebGL debugging tool; it is only used with a debug flag, so it gets an empty stand-in.
const empty = fileURLToPath(new URL('./tools/empty-module.js', import.meta.url));
const phaserSrc = fileURLToPath(new URL('./node_modules/phaser/src/', import.meta.url));

/**
 * Phaser's source expects the build flags its own webpack build sets (renderers and sound on, WebGL debugging off) and a
 * `global` object. Apply the same replacements to Phaser's files only, so the trimmed build behaves like the official one.
 */
function phaserFlags(): Plugin {
  const flags: [RegExp, string][] = [
    [/typeof CANVAS_RENDERER/g, 'true'],
    [/typeof WEBGL_RENDERER/g, 'true'],
    [/typeof WEBGL_DEBUG/g, 'false'],
    [/typeof FEATURE_SOUND/g, 'true'],
    [/\bglobal\.Phaser\b/g, 'globalThis.Phaser'],
  ];
  return {
    name: 'phaser-flags',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').includes('/node_modules/phaser/src/')) return null;
      let out = code;
      for (const [re, to] of flags) out = out.replace(re, to);
      return out === code ? null : { code: out, map: null };
    },
  };
}

export default defineConfig({
  resolve: {
    alias: [
      { find: /^phaser3spectorjs$/, replacement: empty },
      { find: /^phaser\/src\//, replacement: phaserSrc },
      { find: /^phaser$/, replacement: phaserLite },
    ],
  },
  plugins: [
    phaserFlags(),
    devvit({
      client: {
        build: {
          chunkSizeWarningLimit: 2000,
        },
      },
      // the server must be one file for Devvit to run, so it cannot be split; the size warning does not apply to it
      server: {
        build: {
          chunkSizeWarningLimit: 3000,
        },
      },
    }),
  ],
});