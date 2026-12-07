// Sanity-check every round layout of every world (src/shared/maps.ts) with the same curve maths the game uses.
// Run after adding or editing a layout:  node --experimental-strip-types tools/check-maps.mjs
import * as THREE from 'three';
import { MAPS, STAND_T } from '../src/shared/maps.ts';
import { ROUNDS } from '../src/shared/balance.ts';

const S = 40,
  w2 = (x, y) => new THREE.Vector3((x - 400) / S, 0, (y - 270) / S);
const toMap = (v) => [v.x * S + 400, v.z * S + 270];
let failed = 0;
const fail = (id, msg) => {
  failed++;
  console.log(`  FAIL ${id}: ${msg}`);
};

for (const world of MAPS) {
  if (world.layouts.length !== ROUNDS)
    fail(
      world.id,
      `has ${world.layouts.length} layouts, needs one per round (${ROUNDS})`
    );
  world.layouts.forEach((m, n) => {
    const id = `${world.id} #${n + 1} ${m.name}`;
    const curve = new THREE.CatmullRomCurve3(m.path.map((p) => w2(p[0], p[1])));
    const pts = curve.getPoints(400).map(toMap);
    const len = curve.getLength() * S;
    const distPath = (x, y) =>
      Math.min(...pts.map(([px, py]) => Math.hypot(px - x, py - y)));
    const inPond = (x, y, pad = 0) =>
      ((x - m.pond.x) / (m.pond.rx + pad)) ** 2 +
        ((y - m.pond.y) / (m.pond.ry + pad)) ** 2 <
      1;

    // the path starts and ends off the island, and stays on it in between
    const [sx, sy] = pts[0],
      [ex, ey] = pts.at(-1),
      off = (x, y) => x <= 0 || x >= 800 || y <= 0 || y >= 540;
    if (!off(sx, sy))
      fail(id, `starts on the island at ${sx.toFixed(0)},${sy.toFixed(0)}`);
    if (!off(ex, ey))
      fail(id, `ends on the island at ${ex.toFixed(0)},${ey.toFixed(0)}`);
    pts.slice(20, -20).forEach(([x, y]) => {
      if (x < 8 || x > 792 || y < 8 || y > 532)
        fail(id, `path leaves the island at ${x.toFixed(0)},${y.toFixed(0)}`);
    });
    // path keeps clear of the pond (road half-width ~29px plus the rock ring)
    const pondClear = Math.min(
      ...pts.map(([x, y]) => {
        const a = Math.atan2(y - m.pond.y, x - m.pond.x);
        const edge = Math.hypot(
          Math.cos(a) * m.pond.rx,
          Math.sin(a) * m.pond.ry
        );
        return Math.hypot(x - m.pond.x, y - m.pond.y) - edge;
      })
    );
    if (pondClear < 35)
      fail(id, `path only ${pondClear.toFixed(0)}px from the pond`);
    // trees and decor sit off the road and out of the water
    m.trees.forEach(([x, y]) => {
      if (distPath(x, y) < 45)
        fail(
          id,
          `tree at ${x},${y} is ${distPath(x, y).toFixed(0)}px from the path`
        );
      if (inPond(x, y, 30)) fail(id, `tree at ${x},${y} is in the pond`);
    });
    m.decor
      .filter((d) => d.at)
      .forEach(({ at: [x, y], kind }) => {
        if (distPath(x, y) < 55)
          fail(
            id,
            `${kind} at ${x},${y} is ${distPath(x, y).toFixed(0)}px from the path`
          );
        if (inPond(x, y, 30)) fail(id, `${kind} is in the pond`);
      });
    // the path must not cross itself (would let geese shortcut visually and confuse placement)
    let selfTouch = Infinity;
    for (let i = 0; i < pts.length; i += 2)
      for (let j = i + 60; j < pts.length; j += 2) {
        selfTouch = Math.min(
          selfTouch,
          Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1])
        );
      }
    if (selfTouch < 70)
      fail(id, `path comes within ${selfTouch.toFixed(0)}px of itself`);
    // buildable share of the placement area (same rule as GameScene.valid: >= 38px from the path)
    let ok = 0,
      all = 0;
    for (let x = 12; x < 792; x += 12)
      for (let y = 12; y < 532; y += 12) {
        all++;
        if (distPath(x, y) >= 38) ok++;
      }
    const build = ok / all;
    if (build < 0.6)
      fail(id, `only ${(build * 100).toFixed(0)}% of the island is buildable`);
    // the lemonade stand sits beside the road near its end: make sure that corner is on the island
    const end = curve.getPointAt(STAND_T),
      [stx, sty] = toMap(end);
    if (stx < 30 || stx > 770 || sty < 30 || sty > 510)
      fail(
        id,
        `the lemonade stand would sit at ${stx.toFixed(0)},${sty.toFixed(0)}, too close to the edge`
      );
    console.log(
      `${id.padEnd(46)} length ${len.toFixed(0).padStart(5)}px  pond clearance ${pondClear.toFixed(0).padStart(4)}px  self-gap ${selfTouch.toFixed(0).padStart(4)}px  buildable ${(build * 100).toFixed(0)}%`
    );
  });
}
console.log(failed ? `${failed} problem(s)` : 'all maps ok');
process.exitCode = failed ? 1 : 0;
