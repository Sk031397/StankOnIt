import Phaser from 'phaser';
import * as THREE from 'three';
import {
  W, H, MAP, PANEL, PORTRAIT, TOUCH, inRect, FONT, DUCKS, px, relayoutOnRotate, woodButton, soundButton, SFX, type Rect,
} from './shared';
import { World, w2, PROJECTILE_COLORS } from './world';
import { currentChallenge } from './daily';
import { showLeaderboard, submitScore, shareScore, saveLocal, fmtRun } from './leaderboard';
import { journey } from './telemetry';
import { bestRound, recordRun } from './progress';
import { Minimap } from './minimap';
import { Hint, tutorialDone, finishTutorial, type Point } from './tutorial';
import { fetchStatus, cachedCosmetic, rememberCosmetic } from './status';
import { fmtNum } from '../shared/community';
import { geeseInRound, waveKinds } from '../shared/daily';
import {
  ROUNDS, TUNE, MAX_LV, GOOSE, duckCost, towerStats, upgradeCost, sellValue, gooseHp, gooseSpeed, hitDamage,
  popReward, roundBonus, leakCost, isBossRound, type GooseKind,
} from '../shared/balance';

// Today's challenge (or this post's day): one rule twist plus a seeded wave mix
const CH = currentChallenge(), R = CH.rules;
const PRACTICE = CH.mode === 'practice';
const MODE_LABEL = PRACTICE ? `Practice · ${CH.map.name}` : `Daily #${CH.day} · ${CH.map.name} · ${CH.twist.name}`;
const cost = (k: DuckKey) => duckCost(k, R);
const banned = (k: DuckKey) => R.banned.includes(k);

type DuckKey = keyof typeof DUCKS;
type Enemy = {
  t: number; hp: number; max: number; ph: number; dead?: boolean; boss?: boolean; kind: GooseKind;
  m: THREE.Group; inner: THREE.Group; bar: THREE.Sprite;
};
type Tower = {
  x: number; y: number; d: (typeof DUCKS)[DuckKey]; key: DuckKey; m: THREE.Group; cool: number; kick: number;
  lv: number; spent: number;           // upgrade level (1..MAX_LV) and coins put in, for the sell refund
};
type Shot = { m: THREE.Object3D; e: Enemy; dmg: number; t: number; done?: boolean };

/* ----- duck upgrades (numbers in shared/balance.ts) ----- */
const stats = (tw: Tower) => towerStats(tw.key, tw.lv);
const upCost = (tw: Tower) => upgradeCost(tw.key, tw.lv, R);
const refund = (tw: Tower) => sellValue(tw.spent);
const sizeOf = (lv: number) => 1 + 0.12 * (lv - 1);

// 3D world lives in its own canvas under Phaser's transparent canvas
const world = new World(document.getElementById('game')!, CH.map);
world.setRegion(MAP);                                // keep the island inside the map area, clear of the HUD
world.setCosmetic(cachedCosmetic());
void fetchStatus().then(st => { if (st?.streak) world.setCosmetic(st.streak.reward); });

// Rotating the phone reloads into the matching layout, but only before the run has started
let canRelayout = true;
relayoutOnRotate(() => canRelayout);

/** HUD placement per orientation: side panel in landscape, bottom panel in portrait. */
const HUD = PORTRAIT ? {
  card: (i: number) => ({ x: 192 + i * 88, y: PANEL.y + 78 }), cardW: 80, cardH: 110,
  view: { x: 92, y: PANEL.y + 195, w: 150, h: 56 }, start: { x: 272, y: PANEL.y + 195, w: 170, h: 64 },
  home: { x: 420, y: PANEL.y + 195, w: 64, h: 56 }, sound: { x: 496, y: PANEL.y + 195 },
} : {
  card: (i: number) => ({ x: PANEL.x + 42 + (i % 2) * 76, y: 160 + Math.floor(i / 2) * 110 }), cardW: 68, cardH: 96,
  view: { x: PANEL.x + 80, y: 395, w: 140, h: 40 }, start: { x: PANEL.x + 80, y: 460, w: 140, h: 48 },
  home: { x: PANEL.x + 32, y: 510, w: 44, h: 30 }, sound: { x: PANEL.x + 128, y: 510 },
};

/** The bar that opens when a placed duck is tapped: upgrade / sell / close, along the bottom of the map. */
const BAR = (() => {
  const w = Math.min(MAP.w - 20, 540), h = PORTRAIT ? 84 : 64;
  const btn = PORTRAIT ? { up: 140, sell: 130, close: 52, h: 50 } : { up: 150, sell: 124, close: 44, h: 40 };
  const close = w / 2 - btn.close / 2 - 10, sell = close - btn.close / 2 - 8 - btn.sell / 2, up = sell - btn.sell / 2 - 8 - btn.up / 2;
  const rect: Rect = { x: MAP.x + MAP.w / 2 - w / 2, y: MAP.y + MAP.h - h - 10, w, h };
  return { w, h, btn, x: { close, sell, up }, rect };
})();

/** Minimap in the map's top-right corner (island aspect 840:580). Portrait drops it below the labels. */
const MINI: Rect = (() => {
  const w = PORTRAIT ? 156 : 186, h = Math.round(w * 580 / 840);
  return { x: MAP.x + MAP.w - w - 10, y: MAP.y + (PORTRAIT ? 92 : 10), w, h };
})();

/** First-run hint bubble: under the round labels, left of the minimap in landscape. */
const HINT = PORTRAIT ? { at: { x: W / 2, y: MINI.y + MINI.h + 62 }, w: W - 40 } : { at: { x: MAP.w / 2 - 70, y: 145 }, w: 440 };
type TutStep = 'off' | 'pick' | 'place' | 'start' | 'watch' | 'upgrade' | 'wrap';

const NEW_KIND_MSG: Partial<Record<GooseKind, string>> = {
  runner: 'Runner geese! Fast but fragile.',
  armored: 'Armored geese! Every hit does half a point less. Bread and Laser punch through.',
};

/* ================= GameScene (rules + HUD) ================= */
class GameScene extends Phaser.Scene {
  private lives = R.lives; private coins = R.startCoins; private round = 0; private kills = 0;
  private running = false; private toSpawn = 0; private spawnT = 0; private bossRound = false;
  private enemies: Enemy[] = []; private towers: Tower[] = []; private shots: Shot[] = [];
  private wave: GooseKind[] = [];
  private ducksPlaced = 0;
  private seen = new Set<GooseKind>();
  private sel: DuckKey | null = null;
  private selTower: Tower | null = null;
  private cards: Partial<Record<DuckKey, Phaser.GameObjects.Rectangle>> = {};
  private down: { x: number; y: number; lx: number; ly: number; moved: boolean } | null = null;
  private pinch: number | null = null;          // finger distance while pinch-zooming
  private roundTxt!: Phaser.GameObjects.Text;
  private hud!: Phaser.GameObjects.Text;
  private msg!: Phaser.GameObjects.Text;
  private bar!: Phaser.GameObjects.Container;
  private barLabel!: Phaser.GameObjects.Text;
  private barUp!: Phaser.GameObjects.Container;
  private barSell!: Phaser.GameObjects.Container;
  private mini!: Minimap;
  private hint!: Hint;
  private tut: TutStep = 'off';
  private tipSpot: { x: number; y: number; v: THREE.Vector3 } | null = null;

  constructor() { super('game'); }

  create() {
    this.lives = R.lives; this.coins = R.startCoins; this.round = 0; this.kills = 0; this.running = false;
    canRelayout = true;
    this.enemies = []; this.towers = []; this.shots = []; this.sel = null; this.selTower = null;
    this.down = null; this.pinch = null; this.wave = []; this.seen = new Set(); this.ducksPlaced = 0;
    world.clearDynamic(); world.hideRing();

    this.roundTxt = this.add.text(14, 8, '', {
      fontFamily: FONT, fontSize: '34px', fontStyle: 'bold', color: '#fff', stroke: '#1d3d14', strokeThickness: 6,
    });
    this.add.text(16, 50, MODE_LABEL, {
      fontFamily: FONT, fontSize: px(17), fontStyle: 'bold', color: '#ffd34d', stroke: '#1d3d14', strokeThickness: 4,
    });
    this.add.rectangle(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 0x5a3a1e).setOrigin(0);
    this.hud = this.add.text(PANEL.x + 16, PANEL.y + 14, '', { fontFamily: FONT, fontSize: px(20), color: '#fff3d6', lineSpacing: 6 });
    if (!PORTRAIT) this.add.text(PANEL.x + 16, 80, 'Ducks', { fontFamily: FONT, fontSize: '26px', fontStyle: 'bold', color: '#fff3d6' });

    (Object.keys(DUCKS) as DuckKey[]).forEach((k, i) => {
      const d = DUCKS[k], { x, y } = HUD.card(i);
      const r = this.add.rectangle(x, y, HUD.cardW, HUD.cardH, 0xf1e7d0).setStrokeStyle(4, 0x2c1a0b).setInteractive({ useHandCursor: true });
      const u = HUD.cardH / 96;                                  // card scale, for text placement
      this.add.text(x, y - 20 * u, d.e, { fontSize: PORTRAIT ? '36px' : '32px' }).setOrigin(0.5);
      this.add.text(x, y + 16 * u, d.n, { fontFamily: FONT, fontSize: PORTRAIT ? '17px' : '14px', fontStyle: 'bold', color: '#3b2410' }).setOrigin(0.5);
      const price = this.add.text(x, y + 34 * u, banned(k) ? 'Banned' : '🪙' + cost(k), {
        fontFamily: FONT, fontSize: PORTRAIT ? '16px' : '13px', fontStyle: banned(k) ? 'bold' : 'normal',
        color: banned(k) ? '#a02020' : cost(k) < d.c ? '#1d7a1d' : '#3b2410',
      }).setOrigin(0.5);
      if (banned(k)) { r.setFillStyle(0x9a9080); price.setDepth(1); }
      r.on('pointerup', () => {
        SFX.click();
        if (banned(k)) return void this.msg.setText(`No ${d.n} ducks today: ${CH.twist.name}!`);
        this.select(k);
      });
      this.cards[k] = r;
    });

    const viewBtn = woodButton(this, HUD.view.x, HUD.view.y, HUD.view.w, HUD.view.h, 'View: 3D', () => {
      SFX.click();
      const top = world.toggleTop();
      journey.action('view_toggled', top ? 'top' : 'orbit');
      (viewBtn.list[1] as Phaser.GameObjects.Text).setText(top ? 'View: 2D' : 'View: 3D');
    });
    woodButton(this, HUD.start.x, HUD.start.y, HUD.start.w, HUD.start.h, 'Start', () => this.startRound());
    woodButton(this, HUD.home.x, HUD.home.y, HUD.home.w, HUD.home.h, '⌂', () => { journey.quit(); window.location.href = 'splash.html'; });
    soundButton(this, HUD.sound.x, HUD.sound.y);

    this.msg = this.add.text(MAP.x + MAP.w / 2, MAP.y + MAP.h - 8, `${CH.twist.desc} Pick a duck, ${TOUCH ? 'tap' : 'click'} the grass.`, {
      fontFamily: FONT, fontSize: px(18), color: '#fff', stroke: '#1d3d14', strokeThickness: 4,
      align: 'center', wordWrap: { width: MAP.w - 30 },
    }).setOrigin(0.5, 1);

    this.buildTowerBar();
    this.mini = new Minimap(this, MINI, CH.map, world.pathMap());
    this.hint = new Hint(this, HINT.at, HINT.w, () => this.endTutorial());
    this.tipSpot = null;
    this.tut = 'off';
    if (!tutorialDone()) this.tutorial('pick');

    this.input.addPointer(1);                                    // allow a second finger for pinch
    const fingers = () => [this.input.pointer1, this.input.pointer2] as const;
    const gap = () => { const [a, b] = fingers(); return Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y); };
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const [a, b] = fingers();
      if (a.isDown && b.isDown) {                                // second finger: pinch, never a tap or orbit
        this.pinch = gap();
        if (this.down) this.down.moved = true;
        return;
      }
      if (inRect(MAP, p.x, p.y) && !this.overBar(p)) { this.down = { x: p.x, y: p.y, lx: p.x, ly: p.y, moved: false }; world.stopAuto(); }
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.pinch !== null) {
        const [a, b] = fingers();
        if (a.isDown && b.isDown) { const g = gap(); world.zoom((this.pinch - g) * 4); this.pinch = g; }
        return;
      }
      const d = this.down;
      if (d && p.isDown) {
        if (Math.hypot(p.x - d.x, p.y - d.y) > 6) d.moved = true;
        if (d.moved) world.orbit(p.x - d.lx, p.y - d.ly);
        d.lx = p.x; d.ly = p.y;
      } else this.hover(p);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (this.pinch !== null) {                                 // finish the pinch once every finger is up
        const [a, b] = fingers();
        if (!a.isDown && !b.isDown) this.pinch = null;
        this.down = null;
        return;
      }
      const d = this.down; this.down = null;
      if (d && !d.moved && inRect(MAP, p.x, p.y) && !this.overBar(p)) this.tap(p);
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => world.zoom(dy));
    this.refresh();
  }

  /* ----- first-run tutorial: each step advances only when the player does the real action ----- */
  private tutorial(step: TutStep) {
    this.tut = step;
    this.msg.setVisible(!['pick', 'place', 'start'].includes(step));   // the hint says it; avoid saying it twice
    const card = HUD.card(0), act = TOUCH ? 'Tap' : 'Click';
    const above = (p: Point, h: number): Point => ({ x: p.x, y: p.y - h / 2 - 4 });
    if (step === 'pick') this.hint.show(`Welcome to Duck Defense! ${act} the Quack card to pick your first duck.`, () => above(card, HUD.cardH));
    if (step === 'place') {
      this.tipSpot ??= this.goodSpot();
      if (this.tipSpot) world.showRing(this.tipSpot.v, DUCKS.quack.r, true);
      this.hint.show(`Now ${act.toLowerCase()} the grass to place it. The green ring is a good spot: near the path, not on it.`,
        () => (this.tipSpot ? world.toScreen(this.tipSpot.v) : null));
    }
    if (step === 'start') this.hint.show('Press Start to send the first geese!', () => above(HUD.start, HUD.start.h));
    if (step === 'watch') this.hint.show('Your duck pops geese in range, and every pop earns coins. Each goose that reaches the end costs a life.');
    if (step === 'upgrade') {
      const tw = this.towers[0];
      this.hint.show(`Round clear! ${act} your duck to upgrade it.`, () => (tw && this.towers.includes(tw) ? world.toScreen(tw.m.position) : null));
    }
    if (step === 'wrap') {
      this.hint.show('Upgrades add damage, range and speed. Build up between rounds, then press Start. Good luck!');
      this.time.delayedCall(6000, () => { if (this.tut === 'wrap') this.endTutorial(); });
    }
  }

  private endTutorial() {
    if (this.tut === 'off') return;
    this.tut = 'off'; this.hint.hide(); finishTutorial(); this.msg.setVisible(true);
  }

  /** The visible, buildable spot covering the most path at Quack range: where the tutorial points. */
  private goodSpot() {
    const path = world.pathMap(), r = DUCKS.quack.r;
    let best: { x: number; y: number; v: THREE.Vector3; cov: number } | null = null;
    for (let x = 30; x < 780; x += 20) for (let y = 30; y < 520; y += 20) {
      if (world.nearPath(x, y, 48)) continue;
      const v = w2(x, y), sp = world.toScreen(v);
      if (!inRect(MAP, sp.x, sp.y) || sp.y > BAR.rect.y - 40 || this.mini.contains(sp.x, sp.y) || this.hint.contains(sp.x, sp.y)) continue;
      let cov = 0;
      for (const [px, py] of path) if ((px - x) ** 2 + (py - y) ** 2 <= r * r) cov++;
      if (!best || cov > best.cov) best = { x, y, v, cov };
    }
    return best;
  }

  /* ----- tower bar (upgrade / sell) ----- */
  private buildTowerBar() {
    const { w, h, btn, x } = BAR, r = BAR.rect;
    this.bar = this.add.container(r.x + w / 2, r.y + h / 2).setDepth(20).setVisible(false);
    const bg = this.add.rectangle(0, 0, w, h, 0x2c1a0b, 0.92).setStrokeStyle(3, 0xf2b632);
    this.barLabel = this.add.text(-w / 2 + 14, 0, '', {
      fontFamily: FONT, fontSize: px(15), fontStyle: 'bold', color: '#fff3d6', lineSpacing: 2,
    }).setOrigin(0, 0.5);
    this.barUp = woodButton(this, x.up, 0, btn.up, btn.h, '', () => this.upgrade());
    this.barSell = woodButton(this, x.sell, 0, btn.sell, btn.h, '', () => this.sell());
    const close = woodButton(this, x.close, 0, btn.close, btn.h, '✕', () => { SFX.click(); this.selectTower(null); });
    this.bar.add([bg, this.barLabel, this.barUp, this.barSell, close]);
  }

  private overBar(p: Phaser.Input.Pointer) {
    return (this.bar.visible && inRect(BAR.rect, p.x, p.y)) || this.mini.contains(p.x, p.y) || this.hint.contains(p.x, p.y);
  }

  private updateBar() {
    const tw = this.selTower;
    if (!tw) return;
    const s = stats(tw), up = upCost(tw);
    this.barLabel.setText(`${tw.d.e} ${tw.d.n} Lv ${tw.lv}\nDmg ${s.dmg} · Rng ${Math.round(s.r)}`);
    (this.barUp.list[1] as Phaser.GameObjects.Text).setText(up === null ? 'Max Lv' : 'Up 🪙' + up);
    this.barUp.setAlpha(up !== null && this.coins >= up ? 1 : 0.55);
    (this.barSell.list[1] as Phaser.GameObjects.Text).setText('Sell 🪙' + refund(tw));
  }

  private selectTower(tw: Tower | null) {
    this.selTower = tw;
    if (!tw) {
      this.bar.setVisible(false);
      this.msg.setY(MAP.y + MAP.h - 8);
      world.hideRing();
      return;
    }
    if (this.sel) this.select(this.sel);                         // deselect the card
    this.bar.setVisible(true);
    this.msg.setY(BAR.rect.y - 6);                               // keep messages readable above the bar
    world.showRing(w2(tw.x, tw.y), stats(tw).r, true);
    this.updateBar();
    if (this.tut === 'upgrade') this.tutorial('wrap');
  }

  private upgrade() {
    const tw = this.selTower;
    if (!tw) return;
    const c = upCost(tw);
    if (c === null || tw.lv >= MAX_LV) return void this.msg.setText(`${tw.d.n} is already at max level.`);
    if (this.coins < c) { SFX.click(); return void this.msg.setText('Not enough coins to upgrade!'); }
    this.coins -= c; tw.lv++; tw.spent += c; canRelayout = false;
    world.setDuckLevel(tw.m, tw.lv);
    SFX.place();
    journey.action('duck_upgraded', `${tw.key}_lv${tw.lv}`);
    this.msg.setText(`${tw.d.n} upgraded to Lv ${tw.lv}!`);
    world.showRing(w2(tw.x, tw.y), stats(tw).r, true);
    this.refresh();
  }

  private sell() {
    const tw = this.selTower;
    if (!tw) return;
    const v = refund(tw);
    this.coins += v;
    world.remove(tw.m);
    this.towers = this.towers.filter(t => t !== tw);
    SFX.click();
    journey.action('duck_sold', tw.key);
    this.msg.setText(`Sold ${tw.d.n} for 🪙${v}.`);
    this.selectTower(null);
    this.refresh();
  }

  /* ----- placing ----- */
  private select(k: DuckKey) {
    this.sel = this.sel === k ? null : k;
    (Object.keys(this.cards) as DuckKey[]).forEach(c =>
      this.cards[c]!.setStrokeStyle(4, c === this.sel ? 0xf2b632 : 0x2c1a0b));
    if (this.sel && this.selTower) this.selectTower(null);
    world.hideRing();
    if (this.tut === 'pick' && this.sel) this.tutorial('place');
    else if (this.tut === 'place' && !this.sel) this.tutorial('pick');
  }

  private valid(x: number, y: number) {
    return this.sel !== null && this.coins >= cost(this.sel) && !world.nearPath(x, y, 38) &&
      x > 8 && x < 792 && y > 8 && y < 532 &&
      !this.towers.some(t => Math.hypot(t.x - x, t.y - y) < 34);
  }

  private hover(p: Phaser.Input.Pointer) {
    if (this.selTower) return;                                   // keep the selected duck's range ring
    if (!this.sel || !inRect(MAP, p.x, p.y) || this.overBar(p)) { world.hideRing(); return; }
    const g = world.pick(p.x, p.y);
    if (!g) { world.hideRing(); return; }
    world.showRing(g.v, DUCKS[this.sel].r, this.valid(g.x, g.y));
  }

  /** A committed tap/click on the map: select a placed duck, place a new one, or clear the selection. */
  private tap(p: Phaser.Input.Pointer) {
    const g = world.pick(p.x, p.y);
    if (!g) return;
    const hit = this.towers
      .map(t => ({ t, d: Math.hypot(t.x - g.x, t.y - g.y) }))
      .filter(o => o.d < 30).sort((a, b) => a.d - b.d)[0];
    if (hit) { SFX.click(); return this.selectTower(hit.t === this.selTower ? null : hit.t); }
    if (this.sel) return this.place(g);
    if (this.selTower) this.selectTower(null);
  }

  private place(g: { x: number; y: number; v: THREE.Vector3 }) {
    if (!this.sel) return;
    const d = DUCKS[this.sel], c = cost(this.sel);
    if (this.coins < c) return void this.msg.setText('Not enough coins!');
    if (!this.valid(g.x, g.y)) { world.showRing(g.v, d.r, false); return void this.msg.setText("Can't build there!"); }
    this.coins -= c; SFX.place(); canRelayout = false; this.ducksPlaced++;
    journey.action('duck_placed', this.sel);
    const m = world.addDuck(this.sel, g.v.x, g.v.z);
    this.towers.push({ x: g.x, y: g.y, d, key: this.sel, m, cool: 0, kick: 0, lv: 1, spent: c });
    if (TOUCH) world.showRing(g.v, d.r, true);
    this.refresh();
    if (this.tut === 'place') this.tutorial('start');
  }

  /* ----- rounds ----- */
  private startRound() {
    if (this.running || this.round >= ROUNDS) return;
    SFX.click();
    canRelayout = false;
    this.round++; this.running = true; this.toSpawn = geeseInRound(this.round, R); this.spawnT = 0;
    this.wave = waveKinds(CH.seed, this.round, R);
    this.bossRound = isBossRound(this.round, R);
    const fresh = (['runner', 'armored'] as const).find(k => this.wave.includes(k) && !this.seen.has(k));
    this.wave.forEach(k => this.seen.add(k));
    const head = 'Round ' + this.round + (this.bossRound ? ' - a BOSS GOOSE is coming!' : ' - defend the pond!');
    this.msg.setText(fresh ? `${head} ${NEW_KIND_MSG[fresh]}` : head);
    this.refresh();
    if (this.tut === 'start') this.tutorial('watch');
    else if (this.tut !== 'off' && this.tut !== 'watch') this.endTutorial();   // they've got the hang of it
  }

  private refresh() {
    this.roundTxt.setText('Round ' + this.round + ' / ' + ROUNDS);
    this.hud.setText('❤️ ' + this.lives + '\n🪙 ' + this.coins);
    this.updateBar();
  }

  private finish(won: boolean) {
    this.running = false;
    if (won) SFX.win(); else SFX.lose();
    journey.end(won, this.kills);
    this.endTutorial();
    this.msg.setText(won ? 'You win!' : 'Game over!');
    this.time.delayedCall(1200, () => this.scene.start('over', { round: this.round, kills: this.kills, won, ducks: this.ducksPlaced, lives: this.lives }));
  }

  override update(time: number, dt: number) {
    // spawn geese, in this round's seeded order
    if (this.running && this.toSpawn > 0) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        const kindAt = this.wave[this.wave.length - this.toSpawn] ?? 'normal';
        this.spawnT = TUNE.spawnMs; this.toSpawn--;
        const boss = this.bossRound && this.toSpawn === 0;
        const kind: GooseKind = boss ? 'normal' : kindAt, K = GOOSE[kind];
        const hp = gooseHp(this.round, R, kind, boss), g = world.makeGoose(kind);
        g.group.scale.setScalar(boss ? 1.7 : K.scale);
        world.dyn.add(g.group);
        this.enemies.push({ t: 0, hp, max: hp, ph: Math.random() * 6, m: g.group, inner: g.inner, bar: g.bar, boss, kind });
      }
    }
    // move geese
    this.enemies.forEach(e => {
      e.t += ((gooseSpeed(this.round, R, e.kind, !!e.boss) / 40) * dt) / 1000 / world.pathLen;   // px/s -> world units
      const p = world.pointAt(e.t), tg = world.tangentAt(e.t);
      e.m.position.copy(p); e.m.rotation.y = Math.atan2(tg.x, tg.z);
      const hop = e.kind === 'runner' ? 70 : 120;                // runners waddle faster
      e.inner.position.y = Math.abs(Math.sin(time / hop + e.ph)) * 0.07;
      e.inner.rotation.z = Math.sin(time / hop + e.ph) * 0.08;
      if (e.t >= 1) { e.dead = true; this.lives = Math.max(0, this.lives - leakCost(!!e.boss)); this.refresh(); }
    });
    // ducks aim and fire
    this.towers.forEach(tw => {
      const size = sizeOf(tw.lv), st = stats(tw);
      if (tw.m.scale.x < size) tw.m.scale.setScalar(Math.min(size, tw.m.scale.x + dt / 200));
      tw.cool -= dt; tw.kick = Math.max(0, tw.kick - dt / 200);
      const tp = w2(tw.x, tw.y);
      const tgt = this.enemies.filter(e => !e.dead && e.m.position.distanceTo(tp) <= st.r / 40)
        .sort((a, b) => b.t - a.t)[0];
      if (tgt) {
        tw.m.rotation.y = Math.atan2(tgt.m.position.x - tp.x, tgt.m.position.z - tp.z);
        if (tw.cool <= 0) {
          tw.cool = st.rate; tw.kick = 1; SFX.shoot();
          const pm = world.addProjectile(PROJECTILE_COLORS[tw.key]!, tw.key === 'bread' ? 0.14 : 0.09, tp);
          this.shots.push({ m: pm, e: tgt, dmg: st.dmg, t: 0 });
        }
      }
      tw.m.scale.y = Math.min(tw.m.scale.x, size * (1 - 0.14 * tw.kick));
    });
    // projectiles
    this.shots.forEach(s => {
      s.t += dt / 160;
      const to = s.e.m.position;
      s.m.position.lerp(new THREE.Vector3(to.x, 0.8, to.z), Math.min(1, s.t * 0.6 + 0.1));
      if (s.t >= 1) {
        s.done = true; world.remove(s.m);
        if (!s.e.dead) {
          s.e.hp -= hitDamage(s.dmg, s.e.kind);
          s.e.bar.scale.x = Math.max(0.001, (0.66 * s.e.hp) / s.e.max);
          if (s.e.hp <= 0) {
            s.e.dead = true; this.kills++; SFX.pop();
            this.coins += popReward(s.e.kind, !!s.e.boss, R);
            this.refresh();
          }
        }
      }
    });
    this.shots = this.shots.filter(s => !s.done);
    this.enemies = this.enemies.filter(e => { if (e.dead) world.remove(e.m); return !e.dead; });

    if (this.running && this.lives <= 0) this.finish(false);
    else if (this.running && this.toSpawn === 0 && this.enemies.length === 0) {
      this.coins += roundBonus(this.round, R); this.refresh();
      if (this.round >= ROUNDS) this.finish(true);
      else {
        this.running = false; journey.roundCleared(this.round, ROUNDS);
        if (this.tut === 'watch') this.tutorial('upgrade');
        this.msg.setText(`Round clear! ${TOUCH ? 'Tap' : 'Click'} a duck to upgrade it, or place more, then press Start.`);
      }
    }
    this.hint.update(time);
    this.mini.update({
      ducks: this.towers.map(t => ({ x: t.x, y: t.y, key: t.key, lv: t.lv, selected: t === this.selTower })),
      geese: this.enemies.map(e => ({ x: e.m.position.x * 40 + 400, y: e.m.position.z * 40 + 270, kind: e.kind, boss: !!e.boss })),
      ring: this.selTower ? { x: this.selTower.x, y: this.selTower.y, r: stats(this.selTower).r } : null,
      camAngle: world.cameraAngle(),
      topView: world.topView,
    });
    world.render(dt, time);
  }
}

/* ================= OverScene (score + leaderboard) ================= */
type Run = { round: number; kills: number; won: boolean; ducks: number; lives: number };

class OverScene extends Phaser.Scene {
  private status!: Phaser.GameObjects.Text;
  private detail!: Phaser.GameObjects.Text;
  private shareBtn!: Phaser.GameObjects.Container;
  private shareNote!: Phaser.GameObjects.Text;
  private shareState: 'hidden' | 'ready' | 'busy' | 'done' = 'hidden';
  constructor() { super('over'); }

  create(d: Run) {
    this.shareState = 'hidden'; canRelayout = false;
    const dy = PORTRAIT ? (H - 960) / 2 : 0;
    const L = PORTRAIT
      ? { title: 180 + dy, stats: 265 + dy, daily: 305 + dy, status: 370 + dy, detail: 404 + dy, bw: 330, bh: 64,
          share: { x: W / 2, y: 640 + dy }, note: 684 + dy, board: { x: W / 2, y: 750 + dy }, again: { x: W / 2, y: 850 + dy } }
      : { title: 78, stats: 150, daily: 186, status: 236, detail: 262, bw: 250, bh: 56,
          share: { x: W / 2, y: 418 }, note: 458, board: { x: W / 2 - 270, y: 418 }, again: { x: W / 2 + 270, y: 418 } };
    this.add.rectangle(0, 0, W, H, 0x1f4a22).setOrigin(0);
    this.add.text(W / 2, L.title, d.won ? 'You Win! 🏆' : 'Game Over', {
      fontFamily: FONT, fontSize: '64px', fontStyle: 'bold', color: '#ffd34d', stroke: '#2c1a0b', strokeThickness: 8,
    }).setOrigin(0.5);
    this.add.text(W / 2, L.stats, `Reached round ${d.round}  •  ${d.kills} geese popped`, {
      fontFamily: FONT, fontSize: '26px', color: '#fff3d6',
    }).setOrigin(0.5);
    this.add.text(W / 2, L.daily, MODE_LABEL, {
      fontFamily: FONT, fontSize: '20px', fontStyle: 'bold', color: '#ffd34d',
    }).setOrigin(0.5);
    this.status = this.add.text(W / 2, L.status, 'Saving your score…', {
      fontFamily: FONT, fontSize: '24px', fontStyle: 'bold', color: '#fff', align: 'center', wordWrap: { width: W - 40 },
    }).setOrigin(0.5);
    this.detail = this.add.text(W / 2, L.detail, '', {
      fontFamily: FONT, fontSize: px(18), color: '#cfe8c8', align: 'center', wordWrap: { width: W - 40 }, lineSpacing: 6,
    }).setOrigin(0.5, 0);

    woodButton(this, L.board.x, L.board.y, L.bw, L.bh, 'Leaderboard', () => { SFX.click(); journey.action('leaderboard_opened', 'game_over'); showLeaderboard(this); });
    this.shareBtn = woodButton(this, L.share.x, L.share.y, L.bw, L.bh, 'Comment my score', () => this.share());
    this.shareNote = this.add.text(W / 2, L.note, 'Posts a reply in the score thread from your account', {
      fontFamily: FONT, fontSize: px(13), color: '#cfe8c8',
    }).setOrigin(0.5);
    this.shareBtn.setVisible(false); this.shareNote.setVisible(false);
    woodButton(this, L.again.x, L.again.y, L.bw, L.bh, 'Play Again', () => { SFX.click(); journey.start(); this.scene.start('game'); });
    soundButton(this, W - 40, 40);

    this.unlocked = recordRun(CH.map, d.round);
    if (PRACTICE) {
      this.status.setText('Practice run: not on the leaderboard');
      this.detail.setText(this.unlockNote() ?? `Best on ${CH.map.name}: round ${bestRound(CH.map.id)}`);
      return;
    }
    void this.submit(d);
  }

  private unlocked: ReturnType<typeof recordRun> = null;
  private unlockNote() { return this.unlocked ? `🔓 New level unlocked: ${this.unlocked.name}!` : null; }

  private async submit(d: Run) {
    const res = await submitScore(d);
    if (!this.scene.isActive()) return;
    if (!res.ok) {
      saveLocal(d);
      this.status.setText(res.status === 401 ? 'Log in to Reddit to join the leaderboard' : 'Leaderboard unavailable');
      this.detail.setText(['Your run was saved on this device.', this.unlockNote()].filter(Boolean).join('\n'));
      return;
    }
    const r = res.data;
    this.status.setText(`u/${r.username}: #${r.daily.rank} today  •  #${r.allTime.rank} all-time`);
    const best = r.newAllTimeBest ? 'New all-time best! 🏆'
      : r.newDailyBest ? 'New best for today!'
      : `Your best today: ${fmtRun(r.daily)} with ${r.daily.kills} geese`;
    // streak: a newly unlocked reward beats a plain streak update
    const st = r.streak;
    let streak = '';
    if (st.unlocked) {
      streak = `${st.unlocked.emoji} ${st.count}-day streak! You unlocked ${st.unlocked.name} for your ducks.`;
      world.setCosmetic(st.reward); rememberCosmetic(st.reward);
    } else if (st.extended) {
      streak = `🔥 ${st.count}-day streak!` + (st.next ? ` ${st.next.emoji} ${st.next.name} at ${st.next.days} days.` : '');
    } else if (st.count) {
      streak = `🔥 ${st.count}-day streak. Come back tomorrow to keep it going.`;
    }
    // community goal: what this run added
    const cm = r.community, sub = cm.subreddit ? `r/${cm.subreddit}` : 'This post';
    const goal = (d.kills ? `Your ${fmtNum(d.kills)} geese pushed ${sub} to` : `${sub} is at`) + ` ${fmtNum(cm.geese)} / ${fmtNum(cm.goal)} geese today` +
      (cm.geese >= cm.goal ? '. Goal reached! 🎉' : '.');
    this.detail.setText([best, streak, goal, this.unlockNote()].filter(Boolean).join('\n'));
    if (!r.shared) { this.shareState = 'ready'; this.shareBtn.setVisible(true); this.shareNote.setVisible(true); }
  }

  /** Comment the player's best run on this post, from their account. Only on an explicit tap. */
  private async share() {
    if (this.shareState !== 'ready') return;
    SFX.click();
    this.shareState = 'busy';
    const label = this.shareBtn.list[1] as Phaser.GameObjects.Text;
    label.setText('Posting…');
    const res = await shareScore();
    if (!this.scene.isActive()) return;
    if (res.ok) { journey.action('score_commented'); this.shareState = 'done'; label.setText('Commented ✓'); SFX.place(); return; }
    if (res.status === 409) { this.shareState = 'done'; label.setText('Already commented'); return; }
    this.shareState = 'ready'; label.setText('Try again');
    this.detail.setText(res.message);
  }
}

const game = new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: W, height: H, transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [GameScene, OverScene],
});
game.events.once('ready', () => {
  const c = game.canvas.style;
  c.position = 'absolute'; c.left = '0'; c.top = '0'; c.zIndex = '2';
  journey.ready();
});
