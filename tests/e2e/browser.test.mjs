// Browser tests for the client and the 3D scene: the built game runs in a real Chrome (software WebGL), and the tests play it
// through the same scene methods the buttons call. They check that nothing throws, that the 3D canvas draws, and that the
// rules the player sees work: rounds clear, the map changes, ducks that the new road covers are marked and refunded, the stand
// breaks and can be repaired, and a lost round can be retried.
//
// Run:  npm run test:e2e      (builds first; needs Google Chrome or Edge installed)
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { chromium } from 'playwright-core';

const ROOT = path.resolve('dist/client');
const HOST = (src) => `<!doctype html><body style="margin:0;background:#ddd"><div style="height:600px">feed</div>` +
  `<iframe id="f" src="${src}" style="width:420px;height:560px;border:0;display:block"></iframe><div style="height:3000px">more feed</div></body>`;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.map': 'application/json' };
let server, base, browser;

before(async () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'game.html')), 'dist/client is missing: run `npm run build` first');
  server = http.createServer((req, res) => {
    const url = decodeURIComponent((req.url ?? '/').split('?')[0]);
    if (url === '/feed.html') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end(HOST(new URL(req.url, 'http://x').searchParams.get('src'))); }
    const file = path.join(ROOT, url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const channel = process.env.E2E_BROWSER ?? 'chrome';
  browser = await chromium.launch({ channel, headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
});

after(async () => {
  await browser?.close();
  await new Promise((r) => (server ? server.close(r) : r()));
});

/** Open a page of the game with the test handle, stop its own frame loop and give the test a manual `step`. */
async function open(url) {
  const page = await browser.newPage({ viewport: { width: 1100, height: 640 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    // the static test server has no /api, so those failed requests are expected; anything else logged as an error is a bug
    if (m.type() === 'error' && !/Failed to load resource|404/.test(m.text())) errors.push(m.text());
  });
  await page.goto(`${base}/${url}`);
  await page.waitForFunction(() => window.__duck, null, { timeout: 30_000 });
  await page.evaluate(() => {
    const { game } = window.__duck;
    game.loop.sleep(); // the test advances time itself, so runs are the same every time
    let t = 1000;
    window.__step = (n, ms = 50) => { for (let i = 0; i < n; i++) game.step((t += ms), ms); };
    window.__texts = (scene) => {
      const out = [];
      const walk = (list) => list.forEach((o) => { if (typeof o.text === 'string') out.push(o.text); if (o.list) walk(o.list); });
      walk(scene.children.list);
      return out;
    };
    window.__step(5);
  });
  return { page, errors };
}

/** A legal duck spot at a given distance from this round's road. */
const SPOT = `(scene, world, min, max) => {
  for (let x = 40; x < 780; x += 20) for (let y = 40; y < 520; y += 20) {
    if (scene.spotOk(x, y) && !world.nearPath(x, y, min) && world.nearPath(x, y, max)) return { x, y };
  }
  return null;
}`;

test('the title screen draws, shows its buttons and survives having no server', async () => {
  const { page, errors } = await open('splash.html?e2e');
  const texts = await page.evaluate(() => { window.__step(40); return window.__texts(window.__duck.game.scene.getScene('splash')); });
  for (const label of ['PLAY', 'Levels', 'Locker', 'Hall']) assert.ok(texts.includes(label), `missing the "${label}" button; found ${texts.join(' | ')}`);
  assert.ok(texts.some((t) => /Can't reach Reddit/.test(t)), 'with no server it should say so, not stay blank');
  // Locker, Hall and sound sit in a bar pinned to the top, clear of the title sign, and stay there
  const top = await page.evaluate(() => {
    const sc = window.__duck.game.scene.getScene('splash');
    const at = (o) => { const b = o.getBounds(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) }; };
    const label = (txt) => sc.bar.list.find((o) => o.list?.some((x) => x.text === txt));
    const sound = sc.bar.list.find((o) => o.list?.some((x) => x.type === 'Arc'));
    return { locker: at(label('Locker')), hall: at(label('Hall')), sound: at(sound), sign: at(sc.ui.list[0]), width: sc.scale.width, inUi: sc.ui.list.includes(label('Locker')) };
  });
  for (const k of ['locker', 'hall', 'sound']) assert.ok(top[k].top >= 0 && top[k].bottom <= 60, `${k} should be in the top bar: ${JSON.stringify(top[k])}`);
  assert.ok(top.sign.top >= 60, `the title sign must start below the bar (${top.sign.top})`);
  assert.ok(top.locker.left < top.width / 2 && top.hall.left < top.width / 2 && top.sound.left > top.width / 2, 'Locker and Hall on the left, sound on the right');
  assert.equal(top.inUi, false, 'the bar is not part of the screen that fades in and out');
  assert.equal(await page.locator('canvas').count(), 2, 'one canvas for the HUD and one for the 3D island');
  const shot = await page.screenshot({ type: 'jpeg', quality: 80 });
  assert.ok(shot.length > 20_000, `the page looks blank (screenshot only ${shot.length} bytes)`);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a full first round: ducks placed, geese spawn, the round clears and the island changes', async () => {
  const { page, errors } = await open('game.html?e2e');
  const r = await page.evaluate(`(() => {
    const { game, world } = window.__duck, scene = game.scene.getScene('game');
    const spot = (${SPOT})(scene, world, 44, 80);
    const before = { round: scene.round, layout: world.layoutNow, label: window.__texts(scene).find((t) => /Round \\d/.test(t)) };
    scene.coins = 5000; scene.sel = 'quack';
    const v = world.dyn.position.clone().set((spot.x - 400) / 40, 0, (spot.y - 270) / 40);
    scene.place({ x: spot.x, y: spot.y, v });
    scene.sel = null;
    const placed = scene.towers.length;
    scene.startRound();
    let peak = 0, steps = 0;
    while (scene.running && steps < 4000) { window.__step(1, 50); peak = Math.max(peak, scene.enemies.length); steps++; }
    window.__step(20);
    return { before, placed, peak, steps, running: scene.running, round: scene.round, layout: world.layoutNow, lives: scene.lives,
      kills: scene.kills, towers: scene.towers.length, label: window.__texts(scene).find((t) => /Round \\d/.test(t)) };
  })()`);
  assert.equal(r.before.label, 'Round 1 / 5', 'the counter starts at 1');
  assert.equal(r.placed, 1);
  assert.ok(r.peak > 0, 'geese should have appeared');
  assert.equal(r.running, false, 'the round should end');
  assert.equal(r.round, 1);
  assert.equal(r.layout, 1, 'clearing a round moves on to the next map layout');
  assert.ok(r.lives > 0, 'a duck and a fresh stand should survive round 1');
  assert.equal(r.towers, 1);
  assert.equal(r.label, 'Round 2 / 5', 'between rounds the counter shows the round about to be played');
  assert.deepEqual(errors, []);
  await page.close();
});

test('geese that reach the stand cost lives and break it, and repairing rebuilds only last round\'s damage', async () => {
  const { page, errors } = await open('game.html?e2e');
  const r = await page.evaluate(`(() => {
    const { game, world } = window.__duck, scene = game.scene.getScene('game');
    const broken = () => world.standParts.filter((p) => p.broken).length;
    const start = { lives: scene.lives, broken: broken() };
    scene.startRound();                                       // no ducks at all: every goose gets through
    let steps = 0;
    while (scene.running && steps < 4000) { window.__step(1, 50); steps++; }
    window.__step(60);
    const hurt = { lives: scene.lives, broken: broken(), repairable: scene.repairable, coins: scene.coins, leaked: scene.leaked };
    scene.coins = 99999;
    scene.repairStand();
    window.__step(60);
    const fixed = { lives: scene.lives, broken: broken(), repairable: scene.repairable };
    return { start, hurt, fixed };
  })()`);
  assert.deepEqual(r.start, { lives: 20, broken: 0 });
  assert.ok(r.hurt.leaked > 0 && r.hurt.lives < 20, 'unopposed geese should get through');
  assert.ok(r.hurt.broken > 0, 'pieces of the stand should be on the ground');
  assert.equal(r.hurt.repairable, 20 - r.hurt.lives, 'the repair is exactly what the round broke');
  assert.equal(r.fixed.lives, 20);
  assert.equal(r.fixed.broken, 0, 'a full repair puts every piece back');
  assert.equal(r.fixed.repairable, 0);
  assert.deepEqual(errors, []);
  await page.close();
});

test('a duck the next map\'s road covers is marked, moves for free with a tap, and is refunded if left there', async () => {
  const { page, errors } = await open('game.html?e2e');
  const r = await page.evaluate(`(() => {
    const { game, world } = window.__duck, scene = game.scene.getScene('game');
    const at = (x, y) => world.dyn.position.clone().set((x - 400) / 40, 0, (y - 270) / 40);
    // open ground on map 1 that map 2's road runs over
    let spot = null;
    for (const [px, py] of window.__duck.world.map.layouts[1].path.slice(1, -1)) {
      const x = Math.round(px), y = Math.round(py);
      if (x > 30 && x < 770 && y > 30 && y < 510 && scene.spotOk(x, y)) { spot = { x, y }; break; }
    }
    if (!spot) return { found: false };
    scene.coins = 5000; scene.sel = 'quack';
    scene.place({ x: spot.x, y: spot.y, v: at(spot.x, spot.y) });
    scene.sel = null;
    const duck = scene.towers[0], spent = duck.spent;
    scene.startRound();
    let steps = 0;
    while (scene.running && steps < 4000) { window.__step(1, 50); steps++; }
    window.__step(20);
    const marked = duck.displaced === true && scene.towers.includes(duck);

    // move it with a real tap on the screen: pick a free spot, project it to screen pixels, tap there
    let free = null;
    for (let x = 60; x < 740 && !free; x += 20) for (let y = 60; y < 480 && !free; y += 20) {
      if (!scene.spotOk(x, y, duck) || !world.nearPath(x, y, 120) || world.nearPath(x, y, 60)) continue;
      const s = world.toScreen(at(x, y)), g = world.pick(s.x, s.y);
      if (g && Math.hypot(g.x - x, g.y - y) < 8 && scene.spotOk(g.x, g.y, duck) && !scene.mini.contains(s.x, s.y)) free = { x, y, s };
    }
    const coins = scene.coins;
    scene.intro?.c.destroy(); scene.intro = null;          // the round banner would catch the tap, as it does for a player
    scene.selectTower(duck);
    scene.startMove();
    scene.tap({ x: free.s.x, y: free.s.y });
    const moved = { away: Math.hypot(duck.x - spot.x, duck.y - spot.y) > 30, cleared: duck.displaced === false, free: scene.coins === coins, stillMoving: scene.moving !== null };

    // a duck still marked when Start is pressed is picked up and refunded in full
    duck.displaced = true;
    const before = scene.coins;
    scene.startRound();
    return { found: true, marked, moved, refunded: scene.coins - before === spent && !scene.towers.includes(duck) };
  })()`);
  assert.equal(r.found, true, 'pond-park layouts 1 and 2 should have such a spot');
  assert.equal(r.marked, true, 'a duck on the new road should be marked');
  assert.deepEqual(r.moved, { away: true, cleared: true, free: true, stillMoving: false });
  assert.equal(r.refunded, true, 'an unmoved duck is refunded what was spent on it');
  assert.deepEqual(errors, []);
  await page.close();
});
test('losing a round offers a retry that restores coins, ducks and the round', async () => {
  const { page, errors } = await open('game.html?e2e');
  const r = await page.evaluate(`(() => {
    const { game, world } = window.__duck, scene = game.scene.getScene('game');
    const spot = (${SPOT})(scene, world, 44, 80);
    scene.coins = 700; scene.sel = 'quack';
    scene.place({ x: spot.x, y: spot.y, v: world.dyn.position.clone().set((spot.x - 400) / 40, 0, (spot.y - 270) / 40) });
    scene.sel = null;
    const coinsBefore = scene.coins, towersBefore = scene.towers.length;
    scene.lives = 1;                                           // one more goose through and the stand falls
    scene.startRound();
    const snap = scene.checkpoint;
    scene.towers.forEach((t) => { t.hp = 0.001; });            // and no ducks left to stop them
    let steps = 0;
    while (scene.running && steps < 4000) { window.__step(1, 50); steps++; }
    window.__step(60);                                         // past the short pause before the Game Over screen
    const overActive = game.scene.isActive('over');
    const overTexts = overActive ? window.__texts(game.scene.getScene('over')) : [];
    return { coinsBefore, towersBefore, snap: { coins: snap.coins, ducks: snap.towers.length, round: snap.round, lives: snap.lives }, overActive, overTexts };
  })()`);
  assert.equal(r.overActive, true, 'the Game Over screen should open');
  assert.ok(r.overTexts.includes('Retry Round 1'), `no retry button; found ${r.overTexts.join(' | ')}`);
  assert.deepEqual(r.snap, { coins: r.coinsBefore, ducks: r.towersBefore, round: 0, lives: 1 });

  // press the real button, then check the restored game
  const after = await page.evaluate(`(() => {
    const { game } = window.__duck, over = game.scene.getScene('over');
    const find = (list) => { for (const o of list) { if (o.list) { const t = o.list.find((x) => x.text === 'Retry Round 1'); if (t) return o; } } return null; };
    find(over.children.list).list[0].emit('pointerup');
    window.__step(30);
    const scene = game.scene.getScene('game');
    return { active: game.scene.isActive('game'), round: scene.round, coins: scene.coins, lives: scene.lives, towers: scene.towers.length,
      banner: window.__texts(scene).find((t) => /RETRY/.test(t)), label: window.__texts(scene).find((t) => /Round \\d/.test(t)) };
  })()`);
  assert.equal(after.active, true);
  assert.equal(after.round, 0);
  assert.equal(after.coins, r.coinsBefore);
  assert.equal(after.lives, 1);
  assert.equal(after.towers, r.towersBefore);
  assert.match(after.banner ?? '', /RETRY: ROUND 1 OF 5/);
  assert.equal(after.label, 'Round 1 / 5');
  assert.deepEqual(errors, []);
  await page.close();
});

test('inline in a feed: the screens load centred and then never move, however the page scrolls or the frame changes height', async () => {
  for (const src of ['/splash.html?e2e', '/game.html?e2e']) {
    const id = src.startsWith('/splash') ? 'splash' : 'game';
    const page = await browser.newPage({ viewport: { width: 500, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(`${base}/feed.html?src=${encodeURIComponent(src)}`);
    const frame = () => page.frames().find((f) => f.url().includes(src.split('?')[0]));
    await page.waitForFunction(() => document.getElementById('f').contentWindow.__duck, null, { timeout: 30_000 });
    // where the screen is inside the frame: its container, the HUD canvas, and where the island is drawn
    const where = () => frame().evaluate((id) => {
      const r = (el) => { const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round); };
      const { world } = window.__duck, box = document.getElementById(id);
      const s = world.toScreen(world.standTop()); // the lemonade stand, in the HUD's coordinates
      return { box: r(box), hud: box.querySelectorAll('canvas').length === 1 ? r(box.querySelector('canvas')) : null, stand: [Math.round(s.x), Math.round(s.y)] };
    }, id);
    // the 3D scene reaches past the bottom of the frame, so a taller frame never shows an empty strip
    const fills = () => frame().evaluate(() => { const b = document.getElementById('world').getBoundingClientRect(); return b.top <= 0 && b.left <= 0 && b.bottom >= innerHeight && b.right >= innerWidth; });
    await frame().evaluate(() => window.__duck.game.loop.sleep()); // stop the title screen's slow camera spin, so only layout could move things
    const start = await where();
    assert.ok(start.hud, `${src}: the HUD canvas sits in the container`);
    assert.equal(await fills(), true, `${src}: the 3D scene should fill the frame`);
    // centred when it loads: the container fills the frame evenly
    const gaps = await frame().evaluate((id) => { const b = document.getElementById(id).getBoundingClientRect(); return [b.left, innerWidth - b.right, b.top, innerHeight - b.bottom].map(Math.round); }, id);
    assert.ok(Math.abs(gaps[0] - gaps[1]) <= 1 && Math.abs(gaps[2] - gaps[3]) <= 1, `${src}: not centred at load (${gaps})`);

    const still = async (what) => assert.deepEqual(await where(), start, `${src}: the screen moved when ${what}`);
    await page.mouse.move(250, 780);
    for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 150);
    await page.waitForTimeout(400);
    await still('the feed scrolled');
    for (const [h, what] of [[610, 'a toolbar slid away'], [560, 'it slid back'], [640, 'the frame grew more'], [560, 'and back again']]) {
      await page.evaluate((h) => { document.getElementById('f').style.height = `${h}px`; }, h);
      await page.waitForTimeout(1200);
      await still(what);
      assert.equal(await fills(), true, `${src}: no empty strip when ${what}`);
    }
    // shorter than when it loaded: it fits itself to the frame once, so nothing is cut off, and is centred again
    await page.evaluate(() => { document.getElementById('f').style.height = '520px'; });
    await page.waitForTimeout(1200);
    const shrunk = await where();
    assert.ok(shrunk.box[1] >= 0 && shrunk.box[1] + shrunk.box[3] <= 520, `${src}: the screen must fit a shorter frame`);
    assert.deepEqual(errors, []);
    await page.close();
  }
});
test('the daily title shrinks to fit inside its banner on a narrow phone', async () => {
  const page = await browser.newPage({ viewport: { width: 360, height: 740 } });
  await page.goto(`${base}/splash.html?e2e`);
  await page.waitForFunction(() => window.__duck, null, { timeout: 30_000 });
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const ui = window.__duck.game.scene.getScene('splash').ui.list;
    const banner = ui[4].getBounds(), title = ui[5].getBounds();
    return { banner: [banner.left, banner.right], title: [title.left, title.right], size: parseInt(ui[5].style.fontSize, 10) };
  });
  assert.ok(r.title[0] >= r.banner[0] && r.title[1] <= r.banner[1], `the title runs outside the banner: ${JSON.stringify(r)}`);
  assert.ok(r.size >= 12, 'and stays readable');
  await page.close();
});
test('ducks at 0 health are deleted, shields take the pecks first, and power-up geese drop free shields', async () => {
  const { page, errors } = await open('game.html?e2e');
  const r = await page.evaluate(`(() => {
    const { game, world } = window.__duck, scene = game.scene.getScene('game');
    const at = (x, y) => world.dyn.position.clone().set((x - 400) / 40, 0, (y - 270) / 40);
    const spots = [];
    for (const [px, py] of world.pathMap().filter((_, i) => i % 12 === 0)) {
      for (const [dx, dy] of [[0, 46], [0, -46], [46, 0], [-46, 0]]) {
        const x = Math.round(px + dx), y = Math.round(py + dy);
        if (scene.spotOk(x, y) && world.nearPath(x, y, 54) && !spots.some((s) => Math.hypot(s.x - x, s.y - y) < 90)) { spots.push({ x, y }); break; }
      }
    }
    const put = (key, s) => { scene.coins = 99999; scene.sel = key; scene.place({ x: s.x, y: s.y, v: at(s.x, s.y) }); scene.sel = null; return scene.towers.at(-1); };
    const guarded = put('bread', spots[0]);                  // first beside the road, so every goose passes it
    const doomed = put('quack', spots[1]);
    doomed.hp = 0.01;                                         // one peck and it is gone
    scene.selectTower(guarded); scene.buyShield(); scene.selectTower(null);
    const bought = guarded.shield;
    guarded.shield = 1000;                                     // more than a round of pecking
    scene.startRound();
    scene.powers = scene.powers.map(() => 'shield');          // every goose this round carries a power-up
    let steps = 0;
    while (scene.running && steps < 5000) { window.__step(1, 50); steps++; }
    return {
      spots: spots.length, bought, doomedGone: !scene.towers.includes(doomed), doomedInScene: world.dyn.children.includes(doomed.m),
      guardedHp: guarded.hp, guardedShield: guarded.shield, charges: scene.shieldCharges,
    };
  })()`);
  assert.ok(r.spots >= 3, 'the map should have room beside the road');
  assert.equal(r.doomedGone, true, 'a duck pecked to 0 health is removed from the game');
  assert.equal(r.doomedInScene, false, 'and from the island');
  assert.ok(r.bought > 0, 'buying a shield gives the duck a shield');
  assert.ok(r.guardedShield < 1000, 'the shield took pecks');
  assert.equal(r.guardedHp, 16, "so the duck's own health was untouched");
  assert.ok(r.charges > 0, 'popping power-up geese gives free shield charges');
  assert.deepEqual(errors, []);
  await page.close();
});

test('blast: tap a duck, press blast, and every goose in that duck\'s range takes big damage, then it recharges', async () => {
  const { page, errors } = await open('game.html?e2e');
  const r = await page.evaluate(`(() => {
    const { game, world } = window.__duck, scene = game.scene.getScene('game');
    const at = (x, y) => world.dyn.position.clone().set((x - 400) / 40, 0, (y - 270) / 40);
    let spot = null;
    for (let x = 60; x < 740 && !spot; x += 20) for (let y = 60; y < 480 && !spot; y += 20) if (scene.spotOk(x, y) && world.nearPath(x, y, 60)) spot = { x, y };
    scene.coins = 99999; scene.sel = 'quack'; scene.place({ x: spot.x, y: spot.y, v: at(spot.x, spot.y) }); scene.sel = null;
    const duck = scene.towers[0];
    duck.cool = 1e9;                                           // it never fires on its own here, so only the blast does damage
    scene.selectTower(duck);
    const before = scene.blastBest;
    scene.blastNow();                                          // between rounds: refused, no cooldown spent
    const idle = { cool: duck.blastCool ?? 0, msg: scene.msg.text };
    scene.startRound();
    const range = 100 / 40;
    let steps = 0, inRange = [];
    while (steps < 4000) {                                     // wait until at least two geese are within the duck's range
      window.__step(1, 50); steps++;
      inRange = scene.enemies.filter((e) => !e.dead && e.biting === undefined && e.m.position.distanceTo(at(duck.x, duck.y)) <= range);
      if (inRange.length >= 2) break;
    }
    const hpBefore = inRange.map((e) => e.hp), outside = scene.enemies.filter((e) => !inRange.includes(e)), outHp = outside.map((e) => e.hp);
    scene.blastNow();
    const hit = inRange.map((e, i) => (e.dead ? hpBefore[i] : hpBefore[i] - e.hp));
    const cool = duck.blastCool;
    scene.blastNow();                                          // again straight away: still recharging
    const again = { cool: duck.blastCool, msg: scene.msg.text };
    window.__step(320, 50);                                    // 16 seconds of game time
    return { idle, hits: inRange.length, hit, outsideSame: outside.every((e, i) => e.dead || e.hp === outHp[i]), cool, again, ready: duck.blastCool, best: scene.blastBest, before };
  })()`);
  assert.equal(r.idle.cool, 0, 'no blast between rounds');
  assert.match(r.idle.msg, /press Start/);
  assert.ok(r.hits >= 2, 'two or more geese were in range');
  assert.ok(r.hit.every((d) => d >= 3), `every goose in range took big damage: ${r.hit}`);
  assert.equal(r.outsideSame, true, 'geese outside the range were not touched');
  assert.equal(r.best, r.hits);
  assert.equal(r.cool, 15000, 'then it recharges');
  assert.equal(r.again.cool, 15000, 'a second press right away does nothing');
  assert.match(r.again.msg, /can blast again in 15s/);
  assert.equal(r.ready, 0, 'ready again after 15 seconds of play');
  assert.deepEqual(errors, []);
  await page.close();
});

test('after losing: Retry, Home and Comment my score are all offered, and commenting posts the score', async () => {
  const page = await browser.newPage({ viewport: { width: 1100, height: 640 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  let shared = 0;
  // a stand-in for the game's server: the run saves, then the player can share it
  const reply = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/score', (route) => reply(route, {
    type: 'score', username: 'alice', newDailyBest: true, newAllTimeBest: true,
    daily: { rank: 1, round: 1, kills: 3, won: false, lives: 0 }, allTime: { rank: 1, round: 1, kills: 3, won: false, lives: 0 },
    shared: false, community: { geese: 3, ducks: 0, runs: 1, players: 1, goal: 5000, subreddit: 'test', bossName: 'Honkzilla', weekly: false, slayer: null, topDamage: [] },
    loadout: { unlocked: ['none'], outfit: 'none', main: 'all' }, bossUnlocks: [],
    streak: { count: 1, best: 1, playedToday: true, reward: 'none', next: null, extended: true, unlocked: null },
  }));
  await page.route('**/api/share', (route) => { shared++; reply(route, { type: 'share', commentId: 't1_x' }); });
  await page.goto(`${base}/game.html?e2e`);
  await page.waitForFunction(() => window.__duck, null, { timeout: 30_000 });
  await page.evaluate(() => {
    const { game } = window.__duck;
    game.loop.sleep();
    let t = 1000;
    window.__step = (n, ms = 50) => { for (let i = 0; i < n; i++) game.step((t += ms), ms); };
    const scene = game.scene.getScene('game');
    scene.lives = 1;
    scene.startRound();
    let steps = 0;
    while (scene.running && steps < 4000) { window.__step(1, 50); steps++; }
    window.__step(60);
  });
  await page.waitForFunction(() => window.__duck.game.scene.getScene('over').shareBtn?.visible, null, { timeout: 10_000 }); // the score is saved
  const labels = await page.evaluate(() => {
    const { game } = window.__duck;
    game.loop.wake();
    const over = game.scene.getScene('over'), out = [];
    const walk = (list) => list.forEach((o) => { if (o.visible === false) return; if (typeof o.text === 'string') out.push(o.text); if (o.list) walk(o.list); });
    walk(over.children.list);
    return out;
  });
  for (const want of ['Retry Round 1', 'Home', 'Comment my score', 'Leaderboard']) assert.ok(labels.includes(want), `missing "${want}": ${labels.join(' | ')}`);
  await page.evaluate(() => {
    const over = window.__duck.game.scene.getScene('over');
    const btn = over.children.list.find((o) => o.list?.some((x) => x.text === 'Comment my score'));
    btn.list[0].emit('pointerup');
  });
  await page.waitForTimeout(500);
  assert.equal(shared, 1, 'pressing it posts the score');
  assert.deepEqual(errors, []);
  await page.close();
});
test('How to Play fits inside its window, in landscape and on phones', async () => {
  for (const vp of [{ width: 1100, height: 640 }, { width: 420, height: 800 }, { width: 360, height: 640 }]) {
    const page = await browser.newPage({ viewport: vp });
    await page.goto(`${base}/splash.html?e2e`);
    await page.waitForFunction(() => window.__duck, null, { timeout: 30_000 });
    await page.waitForTimeout(400);
    const r = await page.evaluate(() => {
      const sc = window.__duck.game.scene.getScene('splash');
      const how = sc.ui.list.find((o) => o.list?.some((x) => x.text === 'How to Play'));
      how.list[0].emit('pointerup');
      const modal = sc.children.list.at(-1), [, panel, title, body, close] = modal.list;
      const b = (o) => { const r = o.getBounds(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; };
      return { panel: b(panel), title: b(title), body: b(body), close: b(close), size: parseInt(body.style.fontSize, 10) };
    });
    const at = JSON.stringify(vp);
    assert.ok(r.body.top >= r.title.bottom, `${at}: the text runs into the title`);
    assert.ok(r.body.bottom <= r.close.top, `${at}: the text runs into the Close button`);
    assert.ok(r.body.left >= r.panel.left && r.body.right <= r.panel.right, `${at}: the text is wider than the window`);
    assert.ok(r.size >= 11, `${at}: and stays readable (${r.size}px)`);
    await page.close();
  }
});