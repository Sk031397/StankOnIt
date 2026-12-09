import Phaser from 'phaser';
import * as THREE from 'three';
import {
  W,
  H,
  MAP,
  PANEL,
  PORTRAIT,
  TOUCH,
  inRect,
  FONT,
  DUCKS,
  px,
  relayoutOnRotate,
  woodButton,
  soundButton,
  SFX,
  lastGesture,
  takePendingRival,
  mouseReallyMoved,
  isInline,
  hostEl,
  HOST_ID,
  type Rect,
} from './shared';
import { World, w2, PROJECTILE_COLORS } from './world';
import { context, exitExpandedMode, getWebViewMode } from '@devvit/web/client';
import { currentChallenge, standForPost } from './daily';
import { GATE_T, STAND_T } from '../shared/maps';
import {
  showLeaderboard,
  submitScore,
  shareScore,
  saveLocal,
  fmtRun,
} from './leaderboard';
import { encodeScore } from '../shared/api';
import { journey } from './telemetry';
import { recordRun } from './progress';
import { Minimap } from './minimap';
import { Hint, tutorialDone, finishTutorial, type Point } from './tutorial';
import { fetchStatus, cachedLook, rememberLook } from './status';
import { fmtNum, OUTFITS } from '../shared/community';
import { challengeTag, geeseInRound, waveKinds, wavePowers } from '../shared/daily';
import {
  ROUNDS,
  TUNE,
  MAX_LV,
  GOOSE,
  duckCost,
  towerStats,
  upgradeCost,
  sellValue,
  gooseHp,
  gooseSpeed,
  hitDamage,
  popReward,
  roundBonus,
  leakCost,
  isBossRound,
  duckMaxHp,
  shieldHp,
  SHIELD,
  BLAST,
  blastDamage,
  peckDps,
  POWER,
  POWER_TUNE,
  type GooseKind,
  type PowerUp,
} from '../shared/balance';

// Today's challenge (or this post's day): one rule twist plus a seeded wave mix
const CH = currentChallenge(),
  R = CH.rules;
/** A run started from the Levels menu: standard rules on the chosen world. It still counts on the leaderboards. */
const LEVEL_RUN = CH.mode === 'practice';
const MODE_LABEL = LEVEL_RUN
  ? `Levels · ${CH.map.name}`
  : `${challengeTag(CH)} · ${CH.map.name} · ${CH.twist.name}`;
/** A leaderboard score the player chose to take on (Play their world), if they came here that way. */
const RIVAL = LEVEL_RUN ? takePendingRival(CH.map.id) : null;
const rivalLine = (r: { round: number; kills: number; won: boolean; lives: number }) =>
  r.won ? `won with ${r.lives} ${r.lives === 1 ? 'life' : 'lives'} left, ${r.kills} geese` : `round ${r.round} · ${r.kills} geese`;
/** How this run compares with the rival's score, ranked the same way as the leaderboard. */
function vsRival(me: { round: number; kills: number; won: boolean; lives: number }) {
  if (!RIVAL) return '';
  const a = encodeScore(me), b = encodeScore(RIVAL);
  if (a > b) return `🏆 You beat u/${RIVAL.user}!`;
  if (a === b) return `You're level with u/${RIVAL.user}.`;
  return !me.won && !RIVAL.won && me.round === RIVAL.round
    ? `u/${RIVAL.user} still leads by ${RIVAL.kills - me.kills} geese.`
    : `u/${RIVAL.user} still leads (${rivalLine(RIVAL)}).`;
}

/** A new id for each run, sent with every save of it, so the server counts its geese toward the boss only once. */
const newRunId = () => Math.random().toString(36).slice(2, 12).replace(/[^a-z0-9]/g, 'x').padEnd(10, 'x');const cost = (k: DuckKey) => duckCost(k, R);
const banned = (k: DuckKey) => R.banned.includes(k);

type DuckKey = keyof typeof DUCKS;
type Enemy = {
  t: number;
  hp: number;
  max: number;
  ph: number;
  dead?: boolean;
  boss?: boolean;
  kind: GooseKind;
  m: THREE.Group;
  inner: THREE.Group;
  bar: THREE.Sprite;
  base: number; // full size: a goose steps out of the gate small and grows to this
  biting?: number | undefined; // ms since it reached the stand and lunged at it
  power?: PowerUp | undefined;
  shield: number; // a power-up this goose carries, and what is left of a shield
};
type Tower = {
  x: number;
  y: number;
  d: (typeof DUCKS)[DuckKey];
  key: DuckKey;
  m: THREE.Group;
  cool: number;
  kick: number;
  lv: number;
  spent: number; // upgrade level (1..MAX_LV) and coins put in, for the sell refund
  hp: number; // health; geese peck ducks beside the path, and at 0 the duck is gone for good
  displaced?: boolean | undefined; // the new map's road, pond or stand covers it: move it, or it is refunded at Start
  shield: number; // what is left of the duck's shield bubble: it soaks up pecks before the duck's own health
  blastCool?: number; // game time (ms) until this duck can blast again
};
/** How a run stood just before a round began: enough to play that round over after failing it. */
type Snapshot = {
  round: number; // rounds finished at that point (the retried round is round + 1)
  coins: number;
  lives: number;
  kills: number;
  ducksPlaced: number;
  towers: { x: number; y: number; key: DuckKey; lv: number; spent: number; hp: number; shield: number }[];
  shieldCharges: number;
  runId: string;
};
type Shot = {
  m: THREE.Object3D;
  e: Enemy;
  dmg: number;
  t: number;
  done?: boolean;
};

/* ----- duck upgrades (numbers in shared/balance.ts) ----- */
const stats = (tw: Tower) => towerStats(tw.key, tw.lv);
const upCost = (tw: Tower) => upgradeCost(tw.key, tw.lv, R);
const refund = (tw: Tower) => sellValue(tw.spent);
const sizeOf = (lv: number) => 1 + 0.12 * (lv - 1);

// 3D world lives in its own canvas under Phaser's transparent canvas
const world = new World(hostEl(), CH.map, standForPost());
world.setRegion(MAP); // keep the island inside the map area, clear of the HUD
world.setLoadout(cachedLook());
void fetchStatus().then((st) => {
  if (st?.loadout) world.setLoadout(st.loadout);
});

// Rotating the phone reloads into the matching layout, but only before the run has started
let canRelayout = true;
relayoutOnRotate(() => canRelayout);

/** HUD placement per orientation: side panel in landscape, bottom panel in portrait. */
const HUD = PORTRAIT
  ? {
      card: (i: number) => ({ x: 192 + i * 88, y: PANEL.y + 78 }),
      cardW: 80,
      cardH: 110,
      view: { x: 92, y: PANEL.y + 195, w: 150, h: 56 },
      start: { x: 272, y: PANEL.y + 195, w: 170, h: 64 },
      home: { x: 420, y: PANEL.y + 195, w: 64, h: 56 },
      sound: { x: 496, y: PANEL.y + 195 },
      pause: { x: W - 170, y: 30, w: 92, h: 40 },
      speed: { x: W - 66, y: 30, w: 92, h: 40 },
      save: { x: W - 170, y: 74, w: 92, h: 34 },
      share: { x: W - 66, y: 74, w: 92, h: 34 },
    }
  : {
      card: (i: number) => ({
        x: PANEL.x + 42 + (i % 2) * 76, // two columns, two rows
        y: 150 + Math.floor(i / 2) * 104,
      }),
      cardW: 68,
      cardH: 96,
      view: { x: PANEL.x + 80, y: 428, w: 140, h: 36 },
      start: { x: PANEL.x + 80, y: 474, w: 140, h: 44 },
      home: { x: PANEL.x + 32, y: 518, w: 44, h: 28 },
      sound: { x: PANEL.x + 128, y: 518 },
      pause: { x: PANEL.x + 42, y: 388, w: 68, h: 32 },
      speed: { x: PANEL.x + 118, y: 388, w: 68, h: 32 },
      save: { x: PANEL.x + 40, y: 342, w: 72, h: 28 },
      share: { x: PANEL.x + 120, y: 342, w: 72, h: 28 },
    };

/** The bar that opens when a placed duck is tapped: upgrade / sell / close, along the bottom of the map. */
const BAR = (() => {
  const w = Math.min(MAP.w - 20, PORTRAIT ? 540 : 600),
    h = PORTRAIT ? 118 : 98;
  const btn = PORTRAIT
    ? { up: 92, sell: 106, move: 70, shield: 78, blast: 80, close: 38, h: 38 } // smaller text (38px buttons) so all six fit
    : { up: 108, sell: 100, move: 80, shield: 84, blast: 92, close: 42, h: 38 };
  const close = w / 2 - btn.close / 2 - 10,
    blast = close - btn.close / 2 - 8 - btn.blast / 2,
    shield = blast - btn.blast / 2 - 8 - btn.shield / 2,
    sell = shield - btn.shield / 2 - 8 - btn.sell / 2,
    move = sell - btn.sell / 2 - 8 - btn.move / 2,
    up = move - btn.move / 2 - 8 - btn.up / 2;
  const rect: Rect = {
    x: MAP.x + MAP.w / 2 - w / 2,
    y: MAP.y + MAP.h - h - 10,
    w,
    h,
  };
  return { w, h, btn, x: { close, blast, shield, sell, move, up }, rect };
})();

/** Minimap in the map's top-right corner (island aspect 840:580). Portrait drops it below the labels. */
const MINI: Rect = (() => {
  const w = PORTRAIT ? 156 : 186,
    h = Math.round((w * 580) / 840);
  return { x: MAP.x + MAP.w - w - 10, y: MAP.y + (PORTRAIT ? 92 : 10), w, h };
})();

/** First-run hint bubble: under the round labels, left of the minimap in landscape. */
const HINT = PORTRAIT
  ? { at: { x: W / 2, y: MINI.y + MINI.h + 62 }, w: W - 40 }
  : { at: { x: MAP.w / 2 - 70, y: 145 }, w: 440 };
type TutStep =
  'off' | 'pick' | 'place' | 'start' | 'watch' | 'upgrade' | 'wrap';

const NEW_KIND_MSG: Partial<Record<GooseKind, string>> = {
  runner: 'Runner geese! Fast but fragile.',
  armored:
    'Armored geese! Every hit does half a point less. Bread and Laser punch through.',
};

/** Back to the title screen: on Reddit's full-screen view, close it back to the post; otherwise load the title page. */
function goHome() {
  const g = lastGesture();
  try {
    if (g && getWebViewMode() === 'expanded') return exitExpandedMode(g);
  } catch {
    /* fall through to the page link */
  }
  window.location.href = 'splash.html';
}

/* ================= GameScene (rules + HUD) ================= */
class GameScene extends Phaser.Scene {
  private lives = R.lives;
  private coins = R.startCoins;
  private round = 0;
  private kills = 0;
  private running = false;
  private toSpawn = 0;
  private spawnT = 0;
  private bossRound = false;
  private enemies: Enemy[] = [];
  private towers: Tower[] = [];
  private shots: Shot[] = [];
  private wave: GooseKind[] = [];
  private powers: (PowerUp | null)[] = [];
  private seenPower = false;
  private leaked = 0;
  private over = false;
  private ducksPlaced = 0;
  private seen = new Set<GooseKind>();
  private sel: DuckKey | null = null;
  private selTower: Tower | null = null;
  private cards: Partial<Record<DuckKey, Phaser.GameObjects.Rectangle>> = {};
  private down: {
    x: number;
    y: number;
    lx: number;
    ly: number;
    moved: boolean;
  } | null = null;
  private pinch: number | null = null; // finger distance while pinch-zooming
  private roundTxt!: Phaser.GameObjects.Text;
  private hud!: Phaser.GameObjects.Text;
  private msg!: Phaser.GameObjects.Text;
  private bar!: Phaser.GameObjects.Container;
  private barLabel!: Phaser.GameObjects.Text;
  private barUp!: Phaser.GameObjects.Container;
  private barSell!: Phaser.GameObjects.Container;
  private barMove!: Phaser.GameObjects.Container;
  private barShield!: Phaser.GameObjects.Container;
  private barBlast!: Phaser.GameObjects.Container;
  private mini!: Minimap;
  private hint!: Hint;
  private tut: TutStep = 'off';
  private tipSpot: { x: number; y: number; v: THREE.Vector3 } | null = null;
  private checkpoint: Snapshot | null = null; // the state when the current round began (for "retry round")
  private shieldCharges = 0; // free shields, earned by popping geese that carry a power-up
  private runId = newRunId(); // the same for every save of this run (and its retries)
  private saving = false;
  private saveBtns: Phaser.GameObjects.Container[] = [];
  /** Most geese one Blast has hit this run. Read by the browser tests. */
  blastBest = 0;
  private roundDamage = 0; // lives the stand lost in the round that is running
  private repairable = 0; // lives of last round's damage that can still be repaired (until the next Start)
  private repairBtn!: Phaser.GameObjects.Container;
  private paused = false;
  private speed = 1;
  private modeTxt!: Phaser.GameObjects.Text;
  private pausedTxt!: Phaser.GameObjects.Text;

  constructor() {
    super('game');
  }

  create(data?: { snapshot?: Snapshot }) {
    this.lives = R.lives;
    this.coins = R.startCoins;
    this.round = 0;
    this.kills = 0;
    this.running = false;
    canRelayout = true;
    this.enemies = [];
    this.towers = [];
    this.shots = [];
    this.sel = null;
    this.selTower = null;
    this.down = null;
    this.pinch = null;
    this.wave = [];
    this.powers = [];
    this.seen = new Set();
    this.ducksPlaced = 0;
    this.seenPower = false;
    this.leaked = 0;
    this.over = false;
    this.paused = false;
    this.roundDamage = 0;
    this.repairable = 0;
    this.shieldCharges = 0;
    this.blastBest = 0;
    this.runId = newRunId();
    this.saving = false;
    this.speed = 1;
    world.clearDynamic();
    world.hideRing();
    world.setLayout(0); // every run starts on the world's first map

    this.roundTxt = this.add.text(14, 8, '', {
      fontFamily: FONT,
      fontSize: '34px',
      fontStyle: 'bold',
      color: '#fff',
      stroke: '#1d3d14',
      strokeThickness: 6,
    });
    this.modeTxt = this.add.text(16, 50, `  ·  `, {
      fontFamily: FONT,
      fontSize: px(17),
      fontStyle: 'bold',
      color: '#ffd34d',
      stroke: '#1d3d14',
      strokeThickness: 4,
    });
    this.add
      .rectangle(PANEL.x, PANEL.y, PANEL.w, PANEL.h, 0x5a3a1e)
      .setOrigin(0);
    this.hud = this.add.text(PANEL.x + 16, PANEL.y + 14, '', {
      fontFamily: FONT,
      fontSize: px(20),
      color: '#fff3d6',
      lineSpacing: 6,
    });

    (Object.keys(DUCKS) as DuckKey[]).forEach((k, i) => {
      const d = DUCKS[k],
        { x, y } = HUD.card(i);
      const r = this.add
        .rectangle(x, y, HUD.cardW, HUD.cardH, 0xf1e7d0)
        .setStrokeStyle(4, 0x2c1a0b)
        .setInteractive({ useHandCursor: true });
      const u = HUD.cardH / 96; // card scale, for text placement
      this.add
        .text(x, y - 20 * u, d.e, { fontSize: PORTRAIT ? '36px' : '32px' })
        .setOrigin(0.5);
      this.add
        .text(x, y + 16 * u, d.n, {
          fontFamily: FONT,
          fontSize: PORTRAIT ? '17px' : '14px',
          fontStyle: 'bold',
          color: '#3b2410',
        })
        .setOrigin(0.5);
      const price = this.add
        .text(x, y + 34 * u, banned(k) ? 'Banned' : '🪙' + cost(k), {
          fontFamily: FONT,
          fontSize: PORTRAIT ? '16px' : '13px',
          fontStyle: banned(k) ? 'bold' : 'normal',
          color: banned(k) ? '#a02020' : cost(k) < d.c ? '#1d7a1d' : '#3b2410',
        })
        .setOrigin(0.5);
      if (banned(k)) {
        r.setFillStyle(0x9a9080);
        price.setDepth(1);
      }
      r.on('pointerup', () => {
        SFX.click();
        if (banned(k))
          return void this.msg.setText(
            `No ${d.n} ducks today: ${CH.twist.name}!`
          );
        this.select(k);
      });
      this.cards[k] = r;
    });

    const viewBtn = woodButton(
      this,
      HUD.view.x,
      HUD.view.y,
      HUD.view.w,
      HUD.view.h,
      'View: 3D',
      () => {
        SFX.click();
        const top = world.toggleTop();
        journey.action('view_toggled', top ? 'top' : 'orbit');
        (viewBtn.list[1] as Phaser.GameObjects.Text).setText(
          top ? 'View: 2D' : 'View: 3D'
        );
      }
    );
    woodButton(
      this,
      HUD.start.x,
      HUD.start.y,
      HUD.start.w,
      HUD.start.h,
      'Start',
      () => this.startRound()
    );
    woodButton(
      this,
      HUD.home.x,
      HUD.home.y,
      HUD.home.w,
      HUD.home.h,
      '⌂',
      () => {
        journey.quit();
        goHome();
      }
    );
    soundButton(this, HUD.sound.x, HUD.sound.y);

    // pause freezes the round (you can still place and upgrade); speed cycles 1x, 2x, 3x
    this.pausedTxt = this.add
      .text(MAP.x + MAP.w / 2, MAP.y + MAP.h / 2 - 40, 'PAUSED', {
        fontFamily: FONT,
        fontSize: '56px',
        fontStyle: 'bold',
        color: '#fff',
        stroke: '#1d3d14',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setDepth(30)
      .setVisible(false);
    const pauseBtn = woodButton(
      this,
      HUD.pause.x,
      HUD.pause.y,
      HUD.pause.w,
      HUD.pause.h,
      'Pause',
      () => {
        SFX.click();
        this.paused = !this.paused;
        (pauseBtn.list[1] as Phaser.GameObjects.Text).setText(
          this.paused ? 'Resume' : 'Pause'
        );
        this.pausedTxt.setVisible(this.paused);
      }
    );
    const speedBtn = woodButton(
      this,
      HUD.speed.x,
      HUD.speed.y,
      HUD.speed.w,
      HUD.speed.h,
      '1x',
      () => {
        SFX.click();
        this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 3 : 1;
        (speedBtn.list[1] as Phaser.GameObjects.Text).setText(this.speed + 'x');
      }
    );
    // save the run so far to the leaderboards, or comment it, at any point in any round
    // shown between rounds only, so nothing distracts while the geese are on the road
    this.saveBtns = [
      woodButton(this, HUD.save.x, HUD.save.y, HUD.save.w, HUD.save.h, PORTRAIT ? 'Save score' : 'Save', () => void this.saveScore()),
      woodButton(this, HUD.share.x, HUD.share.y, HUD.share.w, HUD.share.h, 'Comment', () => void this.commentScore()),
    ];
    // "Repair" floats beside the lemonade stand between rounds, for as long as last round's damage can still be fixed
    this.repairBtn = woodButton(this, 0, 0, 230, 42, 'Repair', () => this.repairStand())
      .setDepth(25)
      .setVisible(false);
    world.openGate(false);
    world.setGateMarker(true);
    this.msg = this.add
      .text(
        MAP.x + MAP.w / 2,
        MAP.y + MAP.h - 8,
        `${CH.twist.desc} ${CH.worldRule.name}: ${CH.worldRule.desc} Pick a duck, ${TOUCH ? 'tap' : 'click'} the grass.\n${this.preview()}`,
        {
          fontFamily: FONT,
          fontSize: px(18),
          color: '#fff',
          stroke: '#1d3d14',
          strokeThickness: 4,
          align: 'center',
          wordWrap: { width: MAP.w - 30 },
        }
      )
      .setOrigin(0.5, 1);

    this.buildTowerBar();
    this.mini = new Minimap(this, MINI, CH.map, world.pathMap(), world.pond);
    this.mini.setMap(world.pathMap(), world.pond, world.gateMap(), world.standMap());
    this.hint = new Hint(this, HINT.at, HINT.w, () => this.endTutorial());
    this.tipSpot = null;
    this.tut = 'off';
    if (!tutorialDone()) this.tutorial('pick');

    this.input.addPointer(1); // allow a second finger for pinch
    const fingers = () => [this.input.pointer1, this.input.pointer2] as const;
    const gap = () => {
      const [a, b] = fingers();
      return Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y);
    };
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const [a, b] = fingers();
      if (a.isDown && b.isDown) {
        // second finger: pinch, never a tap or orbit
        this.pinch = gap();
        if (this.down) this.down.moved = true;
        return;
      }
      if (inRect(MAP, p.x, p.y) && !this.overBar(p)) {
        this.down = { x: p.x, y: p.y, lx: p.x, ly: p.y, moved: false };
        world.stopAuto();
      }
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.pinch !== null) {
        const [a, b] = fingers();
        if (a.isDown && b.isDown) {
          const g = gap();
          world.zoom((this.pinch - g) * 4);
          this.pinch = g;
        }
        return;
      }
      const d = this.down;
      if (d && p.isDown) {
        if (Math.hypot(p.x - d.x, p.y - d.y) > 6) d.moved = true;
        if (d.moved) world.orbit(p.x - d.lx, p.y - d.ly);
        d.lx = p.x;
        d.ly = p.y;
      } else if (mouseReallyMoved(p)) this.hover(p);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (this.pinch !== null) {
        // finish the pinch once every finger is up
        const [a, b] = fingers();
        if (!a.isDown && !b.isDown) this.pinch = null;
        this.down = null;
        return;
      }
      const d = this.down;
      this.down = null;
      if (d && !d.moved && inRect(MAP, p.x, p.y) && !this.overBar(p))
        this.tap(p);
    });
    this.input.on(
      'wheel',
      (_p: unknown, _o: unknown, _dx: number, dy: number) => {
        if (!isInline()) world.zoom(dy); // inline, the wheel scrolls the page instead
      }
    );
    if (data?.snapshot) this.restore(data.snapshot);
    this.refresh();
    if (data?.snapshot) {
      // retrying a failed round: say so, and what was put back
      const n = data.snapshot.round + 1;
      this.showRoundIntro(
        `RETRY: ROUND ${n} OF ${ROUNDS}`,
        `${CH.map.name} · ${CH.map.layouts[data.snapshot.round]?.name ?? ''}`,
        'Your coins, ducks and the stand are back as they were before this round. Change your defence, then press Start.'
      );
    } else if (RIVAL) {
      this.showRoundIntro(`CHALLENGE: BEAT u/${RIVAL.user}`, ` · ${rivalLine(RIVAL)}`, `u/${RIVAL.user} got this far. Can you beat it? Tap to start placing ducks.`);
    } else if (tutorialDone()) {
      const first = CH.map.layouts[0]?.name ?? '';
      this.showRoundIntro(
        `ROUND 1 OF ${ROUNDS}`,
        `${CH.map.name} · ${first}`,
        'Place your ducks, then press Start. The geese enter through the gate with the bobbing arrow and head for the lemonade stand: the more get through, the more of it breaks. After each round the map changes, and you can move your ducks and repair the stand.'
      );
    }
  }

  /**
   * Put the run back as it stood when a round began: the map for that round, the coins and lives, and every duck
   * with its level and health. Pressing Start then plays that round again.
   */
  private restore(s: Snapshot) {
    this.round = s.round;
    this.coins = s.coins;
    this.lives = s.lives;
    this.kills = s.kills;
    this.shieldCharges = s.shieldCharges;
    this.runId = s.runId; // a retry is the same run: its geese were already counted
    this.ducksPlaced = s.ducksPlaced;
    world.setLayout(s.round); // layout index = rounds already finished
    this.mini.setMap(world.pathMap(), world.pond, world.gateMap(), world.standMap());
    world.setStandHealth(this.lives / R.lives, true);
    this.modeTxt.setText(`${MODE_LABEL}  ·  ${CH.map.layouts[s.round]?.name ?? ''}`);
    s.towers.forEach((t) => {
      const v = w2(t.x, t.y),
        m = world.addDuck(t.key, v.x, v.z);
      world.setDuckLevel(m, t.lv);
      m.scale.setScalar(sizeOf(t.lv));
      world.setDuckHealth(m, t.hp / duckMaxHp(t.key, t.lv));
      this.towers.push({ x: t.x, y: t.y, d: DUCKS[t.key], key: t.key, m, cool: 0, kick: 0, lv: t.lv, spent: t.spent, hp: t.hp, shield: t.shield });
      world.setDuckShield(m, t.shield / shieldHp(t.key, t.lv));
    });
    canRelayout = false;
    this.msg.setText(`${CH.map.layouts[s.round]?.name ?? 'The map'}: ${this.preview()}`);
  }

  /* ----- first-run tutorial: each step advances only when the player does the real action ----- */
  private tutorial(step: TutStep) {
    this.tut = step;
    this.msg.setVisible(!['pick', 'place', 'start'].includes(step)); // the hint says it; avoid saying it twice
    const card = HUD.card(0),
      act = TOUCH ? 'Tap' : 'Click';
    const above = (p: Point, h: number): Point => ({
      x: p.x,
      y: p.y - h / 2 - 4,
    });
    if (step === 'pick')
      this.hint.show(
        `Welcome to Duck Defense! ${act} the Quack card to pick your first duck.`,
        () => above(card, HUD.cardH)
      );
    if (step === 'place') {
      this.tipSpot ??= this.goodSpot();
      if (this.tipSpot) world.showRing(this.tipSpot.v, DUCKS.quack.r, true);
      this.hint.show(
        `Now ${act.toLowerCase()} the grass to place it. The green ring is a good spot: near the path, not on it.`,
        () => (this.tipSpot ? world.toScreen(this.tipSpot.v) : null)
      );
    }
    if (step === 'start')
      this.hint.show('Press Start to send the first geese!', () =>
        above(HUD.start, HUD.start.h)
      );
    if (step === 'watch')
      this.hint.show(
        'Your duck pops geese in range, and every pop earns coins. Each goose that reaches the end costs a life.'
      );
    if (step === 'upgrade') {
      const tw = this.towers[0];
      this.hint.show(`Round clear! ${act} your duck to upgrade it.`, () =>
        tw && this.towers.includes(tw) ? world.toScreen(tw.m.position) : null
      );
    }
    if (step === 'wrap') {
      this.hint.show(
        'Upgrades add damage, range and speed. Build up between rounds, then press Start. Good luck!'
      );
      this.time.delayedCall(6000, () => {
        if (this.tut === 'wrap') this.endTutorial();
      });
    }
  }

  private endTutorial() {
    if (this.tut === 'off') return;
    this.tut = 'off';
    this.hint.hide();
    finishTutorial();
    this.msg.setVisible(true);
  }

  /** The visible, buildable spot covering the most path at Quack range: where the tutorial points. */
  private goodSpot() {
    const path = world.pathMap(),
      r = DUCKS.quack.r;
    let best: { x: number; y: number; v: THREE.Vector3; cov: number } | null =
      null;
    for (let x = 30; x < 780; x += 20)
      for (let y = 30; y < 520; y += 20) {
        if (world.nearPath(x, y, 48)) continue;
        const v = w2(x, y),
          sp = world.toScreen(v);
        if (
          !inRect(MAP, sp.x, sp.y) ||
          sp.y > BAR.rect.y - 40 ||
          this.mini.contains(sp.x, sp.y) ||
          this.hint.contains(sp.x, sp.y)
        )
          continue;
        let cov = 0;
        for (const [px, py] of path)
          if ((px - x) ** 2 + (py - y) ** 2 <= r * r) cov++;
        if (!best || cov > best.cov) best = { x, y, v, cov };
      }
    return best;
  }

  /* ----- tower bar (upgrade / sell) ----- */
  private buildTowerBar() {
    const { w, h, btn, x } = BAR,
      r = BAR.rect;
    this.bar = this.add
      .container(r.x + w / 2, r.y + h / 2)
      .setDepth(20)
      .setVisible(false);
    const bg = this.add
      .rectangle(0, 0, w, h, 0x2c1a0b, 0.92)
      .setStrokeStyle(3, 0xf2b632);
    this.barLabel = this.add
      .text(-w / 2 + 14, -h / 2 + 8, '', {
        fontFamily: FONT,
        fontSize: px(15),
        fontStyle: 'bold',
        color: '#fff3d6',
        lineSpacing: 2,
      })
      .setOrigin(0, 0);
    const by = h / 2 - btn.h / 2 - 8; // buttons sit on the bottom row, the label above them
    this.barUp = woodButton(this, x.up, by, btn.up, btn.h, '', () =>
      this.upgrade()
    );
    this.barSell = woodButton(this, x.sell, by, btn.sell, btn.h, '', () =>
      this.sell()
    );
    this.barMove = woodButton(this, x.move, by, btn.move, btn.h, 'Move', () =>
      this.startMove()
    );
    this.barShield = woodButton(this, x.shield, by, btn.shield, btn.h, '🛡', () =>
      this.buyShield()
    );
    const close = woodButton(this, x.close, by, btn.close, btn.h, '✕', () => {
      SFX.click();
      this.selectTower(null);
    });
    this.barBlast = woodButton(this, x.blast, by, btn.blast, btn.h, '💥', () =>
      this.blastNow()
    );
    this.bar.add([bg, this.barLabel, this.barUp, this.barSell, this.barMove, this.barShield, this.barBlast, close]);
  }

  private overBar(p: Phaser.Input.Pointer) {
    return (
      (this.bar.visible && inRect(BAR.rect, p.x, p.y)) ||
      this.mini.contains(p.x, p.y) ||
      this.hint.contains(p.x, p.y) ||
      (!!this.intro && inRect(this.intro.rect, p.x, p.y)) ||
      (this.repairBtn.visible && Math.abs(p.x - this.repairBtn.x) < 118 && Math.abs(p.y - this.repairBtn.y) < 24)
    );
  }

  private updateBar() {
    const tw = this.selTower;
    if (!tw) return;
    const s = stats(tw),
      up = upCost(tw);
    this.barLabel.setText(
      `${tw.d.e} ${tw.d.n} Lv ${tw.lv}\nDmg ${s.dmg} · Rng ${Math.round(s.r)} · HP ${Math.ceil(tw.hp)}/${duckMaxHp(tw.key, tw.lv)}${tw.shield > 0 ? ` · 🛡 ${Math.ceil(tw.shield)}` : ''}`
    );
    (this.barUp.list[1] as Phaser.GameObjects.Text).setText(
      up === null ? 'Max Lv' : 'Up 🪙' + up
    );
    this.barUp.setAlpha(up !== null && this.coins >= up ? 1 : 0.55);
    this.barMove.setAlpha(this.running ? 0.55 : 1); // ducks only move between rounds
    const shieldFull = tw.shield >= shieldHp(tw.key, tw.lv) - 0.01;
    (this.barShield.list[1] as Phaser.GameObjects.Text).setText(this.shieldCharges > 0 ? '🛡 Free' : `🛡 ${SHIELD.cost}`);
    const cool = tw.blastCool ?? 0;
    (this.barBlast.list[1] as Phaser.GameObjects.Text).setText(cool > 0 ? `💥 ${Math.ceil(cool / 1000)}s` : '💥 Blast');
    this.barBlast.setAlpha(this.running && cool <= 0 ? 1 : 0.55);
    this.barShield.setAlpha(!shieldFull && (this.shieldCharges > 0 || this.coins >= SHIELD.cost) ? 1 : 0.55);
    (this.barSell.list[1] as Phaser.GameObjects.Text).setText(
      'Sell 🪙' + refund(tw)
    );
  }

  private selectTower(tw: Tower | null) {
    this.moving = null; // choosing (or closing) a duck ends any move in progress
    this.selTower = tw;
    if (!tw) {
      this.bar.setVisible(false);
      this.msg.setY(MAP.y + MAP.h - 8);
      world.hideRing();
      return;
    }
    if (this.sel) this.select(this.sel); // deselect the card
    this.bar.setVisible(true);
    this.msg.setY(BAR.rect.y - 6); // keep messages readable above the bar
    world.showRing(w2(tw.x, tw.y), stats(tw).r, true);
    this.updateBar();
    if (this.tut === 'upgrade') this.tutorial('wrap');
  }

  private upgrade() {
    const tw = this.selTower;
    if (!tw) return;
    const c = upCost(tw);
    if (c === null || tw.lv >= MAX_LV)
      return void this.msg.setText(`${tw.d.n} is already at max level.`);
    if (this.coins < c) {
      SFX.click();
      return void this.msg.setText('Not enough coins to upgrade!');
    }
    this.coins -= c;
    tw.lv++;
    tw.spent += c;
    canRelayout = false;
    world.setDuckLevel(tw.m, tw.lv);
    tw.hp = duckMaxHp(tw.key, tw.lv);
    world.setDuckHealth(tw.m, 1); // an upgrade heals the duck to full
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
    this.towers = this.towers.filter((t) => t !== tw);
    SFX.click();
    journey.action('duck_sold', tw.key);
    this.msg.setText(`Sold ${tw.d.n} for 🪙${v}.`);
    this.selectTower(null);
    this.refresh();
  }

  /* ----- placing ----- */
  private select(k: DuckKey) {
    this.sel = this.sel === k ? null : k;
    (Object.keys(this.cards) as DuckKey[]).forEach((c) =>
      this.cards[c]!.setStrokeStyle(4, c === this.sel ? 0xf2b632 : 0x2c1a0b)
    );
    if (this.sel && this.selTower) this.selectTower(null);
    world.hideRing();
    if (this.tut === 'pick' && this.sel) this.tutorial('place');
    else if (this.tut === 'place' && !this.sel) this.tutorial('pick');
  }

  private inPond(x: number, y: number, pad = 6) {
    const p = world.pond;
    return (
      ((x - p.x) / (p.rx + pad)) ** 2 + ((y - p.y) / (p.ry + pad)) ** 2 < 1
    );
  }

  /**
   * Damage a goose (a shot landing, or caught in a blast). Its shield power-up soaks damage first. A goose that carried a
   * power-up drops a free shield charge for the player's ducks when it pops.
   */
  private hitGoose(e: Enemy, dmg: number) {
    if (e.dead) return;
    let dealt = hitDamage(dmg, e.kind);
    if (e.shield > 0) {
      const soak = Math.min(e.shield, dealt);
      e.shield -= soak;
      dealt -= soak;
      if (e.shield <= 0) {
        world.clearPowerMark(e.m);
        SFX.tone(900, 0.1, 'triangle', 0.05, -500);
      }
    }
    e.hp -= dealt;
    if (e.boss) {
      SFX.bossHit();
      world.shake(0.05, 140);
    }
    e.bar.scale.x = Math.max(0.001, (0.66 * e.hp) / e.max);
    if (e.hp > 0) return;
    e.dead = true;
    this.kills++;
    SFX.pop();
    world.featherBurst(e.m.position, e.boss ? 30 : 9);
    if (e.boss) world.shake(0.16, 450);
    this.coins += popReward(e.kind, !!e.boss, R);
    if (e.power) {
      this.shieldCharges++;
      this.floatText(e.m.position, '+🛡');
      if (this.shieldCharges === 1) this.msg.setText(`Free shield! Tap a duck and press 🛡 to give it a shield bubble.`);
    }
    this.refresh();
  }

  /** A short label that rises and fades over a spot on the island ("x3!" for a big blast, "+🛡" for a free shield). */
  private floatText(at: THREE.Vector3, text: string) {
    const s = world.toScreen(at);
    if (!inRect(MAP, s.x, s.y)) return;
    const t = this.add
      .text(s.x, s.y - 30, text, { fontFamily: FONT, fontSize: px(22), fontStyle: 'bold', color: '#ffd34d', stroke: '#2c1a0b', strokeThickness: 5 })
      .setOrigin(0.5)
      .setDepth(30);
    this.tweens.add({ targets: t, y: s.y - 80, alpha: 0, duration: 900, ease: 'Cubic.out', onComplete: () => t.destroy() });
  }

  /** Give the selected duck a shield bubble: free with a shield charge, otherwise it costs coins. Buying again tops it up. */
  private buyShield() {
    const tw = this.selTower;
    if (!tw) return;
    const full = shieldHp(tw.key, tw.lv);
    if (tw.shield >= full - 0.01) return void this.msg.setText(`Your ${tw.d.n}'s shield is already full.`);
    const free = this.shieldCharges > 0;
    if (!free && this.coins < SHIELD.cost) {
      SFX.click();
      return void this.msg.setText(`A shield costs ${SHIELD.cost} coins. Pop geese with power-ups to earn free ones.`);
    }
    if (free) this.shieldCharges--;
    else this.coins -= SHIELD.cost;
    tw.shield = full;
    world.setDuckShield(tw.m, 1);
    SFX.place();
    journey.action('duck_shielded', free ? 'free' : 'bought');
    this.msg.setText(`Your ${tw.d.n} has a shield: it takes the next ${full} points of pecking.`);
    this.refresh();
  }

  /**
   * Blast: the selected duck sends out a shockwave over its own range, and every goose inside takes big damage at once.
   * Only while geese are on the road; then that duck waits BLAST.cooldownMs (game time, so pause stops it) to blast again.
   */
  private blastNow() {
    const tw = this.selTower;
    if (!tw) return;
    if (!this.running) { SFX.click(); return void this.msg.setText('Blast works while geese are on the road: press Start first.'); }
    if ((tw.blastCool ?? 0) > 0) { SFX.click(); return void this.msg.setText(`Your ${tw.d.n} can blast again in ${Math.ceil((tw.blastCool ?? 0) / 1000)}s.`); }
    const st = stats(tw), tp = w2(tw.x, tw.y), dmg = blastDamage(tw.lv);
    const caught = this.enemies.filter((e) => !e.dead && e.biting === undefined && e.m.position.distanceTo(tp) <= st.r / 40);
    tw.blastCool = BLAST.cooldownMs;
    tw.kick = 1;
    SFX.boom();
    world.blastWave(tp, st.r);
    world.shake(0.06, 220);
    caught.forEach((e) => this.hitGoose(e, dmg));
    this.blastBest = Math.max(this.blastBest, caught.length);
    this.floatText(tp, caught.length ? `BOOM x${caught.length}!` : 'Missed!');
    journey.action('duck_blasted', String(caught.length));
    this.msg.setText(caught.length ? `Blast! ${caught.length} ${caught.length === 1 ? 'goose' : 'geese'} hit for ${dmg} each.` : 'No geese in range. Wait for them to come closer next time.');
    this.updateBar();
  }

  /** Save the run as it stands right now (round reached, geese popped) to this post's and the all-time leaderboards. */
  private async saveScore(quiet = false): Promise<boolean> {
    if (this.saving || this.over) return false;
    SFX.click();
    this.saving = true;
    if (!quiet) this.msg.setText('Saving your score...');
    const res = await submitScore(runRequest({ round: Math.max(1, this.round), kills: this.kills, won: false, ducks: this.ducksPlaced, lives: this.lives, runId: this.runId }));
    this.saving = false;
    if (!this.scene.isActive() || this.over) return false;
    if (res.ok) {
      journey.action('score_saved', `round_${this.round}`);
      if (!quiet) this.msg.setText(`Saved! You're #${res.data.daily.rank} today, #${res.data.allTime.rank} all-time. ${vsRival({ round: Math.max(1, this.round), kills: this.kills, won: false, lives: this.lives })}`.trim());
      return true;
    }
    if (res.status === 429 && /moment ago/.test(res.message)) return true; // saved a few seconds ago: that save stands
    this.msg.setText(
      res.status === 401 ? 'Log in to Reddit to save your score.'
      : res.status === 0 ? "You're offline, so your score can't be saved right now."
      : res.message || 'Could not save your score. Try again.'
    );
    return false;
  }

  /** Comment your score in the post's score thread, from your own account. Press twice: the first press says what will happen. */
  private async commentScore() {
    if (this.saving || this.over) return;
    SFX.click();
    this.msg.setText('Saving and posting your score...');
    if (!(await this.saveScore(true))) return;
    const res = await shareScore();
    if (!this.scene.isActive() || this.over) return;
    if (res.ok) {
      journey.action('score_commented', 'in_game');
      SFX.place();
      return void this.msg.setText('Posted to the score thread, from your account!');
    }
    this.msg.setText(res.status === 401 ? 'Log in to Reddit to comment your score.' : res.message || 'Could not post your comment. Try again.');
  }

  /** Pay to rebuild the stand: restores lives, but only up to the damage it took in the round just played. */
  private repairStand() {
    if (this.running || this.over) return;
    const per = TUNE.repairPerLife,
      want = Math.min(this.repairable, R.lives - this.lives),
      n = Math.min(want, Math.floor(this.coins / per));
    if (n <= 0) {
      SFX.click();
      return void this.msg.setText(`Not enough coins: rebuilding the stand costs ${per} coins for each life.`);
    }
    this.coins -= n * per;
    this.lives += n;
    this.repairable -= n;
    SFX.place();
    journey.action('stand_repaired', String(n));
    this.msg.setText(
      `You rebuilt the stand: +${n} ${n === 1 ? 'life' : 'lives'} for ${n * per} coins.` +
        (this.repairable > 0 ? ` ${this.repairable} more can be fixed once you have the coins.` : '')
    );
    this.refresh();
  }

  /** Keep the Repair button over the stand (the camera moves) and its price current. */
  private updateRepair() {
    const n = Math.min(this.repairable, R.lives - this.lives);
    const show = !this.running && !this.over && n > 0;
    this.repairBtn.setVisible(show);
    if (!show) return;
    (this.repairBtn.list[1] as Phaser.GameObjects.Text).setText(`Repair stand: +${n} (${n * TUNE.repairPerLife} coins)`);
    const sp = world.toScreen(world.standTop());
    const x = Math.max(MAP.x + 120, Math.min(MAP.x + MAP.w - 120, sp.x));
    const y = Math.max(MAP.y + 40, Math.min((this.bar.visible ? BAR.rect.y : MAP.y + MAP.h) - 70, sp.y - 24));
    this.repairBtn.setPosition(x, y);
    this.repairBtn.setAlpha(this.coins >= TUNE.repairPerLife ? 1 : 0.55);
  }

  /**
   * Between rounds the island changes: the next round is played on the world's next map layout.
   * Ducks that the new road, pond or lemonade stand now covers are marked (pulsing amber) so the player can move
   * them for free; any still marked when Start is pressed are picked up and refunded in full.
   */
  private nextMap() {
    world.setLayout(this.round); // this.round rounds are done, so layout index `round` is the next one
    this.mini.setMap(world.pathMap(), world.pond, world.gateMap(), world.standMap());
    world.setStandHealth(this.lives / R.lives, true); // the rebuilt island keeps the stand as damaged as it was
    const name = CH.map.layouts[this.round]?.name ?? '';
    this.modeTxt.setText(`${MODE_LABEL}  ·  ${name}`);
    const stand = world.standMap();
    let displaced = 0;
    this.towers.forEach((tw) => {
      const covered =
        world.nearPath(tw.x, tw.y, 38) ||
        Math.hypot(tw.x - stand.x, tw.y - stand.y) <= 52 ||
        this.inPond(tw.x, tw.y);
      tw.displaced = covered;
      world.setDuckAlert(tw.m, covered);
      if (covered) displaced++;
    });
    this.selectTower(null); // also ends any move in progress
    this.refresh();
    journey.action('map_changed', `round_${this.round + 1}`);
    const s = displaced === 1 ? '' : 's';
    this.mapNote = displaced
      ? `New map: ${name}. ${displaced} duck${s} on the new road (pulsing amber): tap ${displaced === 1 ? 'it' : 'one'}, then Move. Any left there are refunded at Start.`
      : `New map: ${name}. Your ducks all fit it.`;
    if (this.repairable > 0) this.mapNote += ` Repair the stand beside it first (${this.repairable} lives).`;
    const repairNote =
      this.repairable > 0
        ? ` The stand lost ${this.repairable} ${this.repairable === 1 ? 'life' : 'lives'} last round: tap Repair beside it to rebuild (${TUNE.repairPerLife} coins each).`
        : '';
    this.showRoundIntro(
      `ROUND ${this.round + 1} OF ${ROUNDS}`,
      `${CH.map.name} · ${name}`,
      (displaced
        ? `${displaced} duck${s} must move: tap a pulsing duck, then Move, then tap a free spot.`
        : 'All your ducks still fit. You can still move any duck for free: tap it, then Move.') +
        repairNote +
        ` Geese enter from the ${world.entryDir()} gate (green dot on the minimap).`
    );
  }

  /* ----- the round banner: what changed, shown at the start of every round ----- */
  private intro: { c: Phaser.GameObjects.Container; rect: Rect } | null = null;

  private showRoundIntro(title: string, subtitle: string, body: string) {
    this.intro?.c.destroy();
    const w = Math.min(MAP.w - 30, 500),
      h = PORTRAIT ? 150 : 124;
    const cx = MAP.x + MAP.w / 2,
      cy = MAP.y + (PORTRAIT ? 250 : 175);
    const c = this.add.container(cx, cy).setDepth(45);
    const bg = this.add
      .rectangle(0, 0, w, h, 0x2c1a0b, 0.93)
      .setStrokeStyle(4, 0xf2b632)
      .setInteractive({ useHandCursor: true });
    const t1 = this.add
      .text(0, -h / 2 + 14, title, { fontFamily: FONT, fontSize: px(24), fontStyle: 'bold', color: '#ffd34d' })
      .setOrigin(0.5, 0);
    const t2 = this.add
      .text(0, -h / 2 + (PORTRAIT ? 48 : 44), subtitle, { fontFamily: FONT, fontSize: px(17), fontStyle: 'bold', color: '#fff3d6' })
      .setOrigin(0.5, 0);
    const t3 = this.add
      .text(0, -h / 2 + (PORTRAIT ? 78 : 70), body, {
        fontFamily: FONT,
        fontSize: px(14),
        color: '#cfe8c8',
        align: 'center',
        wordWrap: { width: w - 30 },
      })
      .setOrigin(0.5, 0);
    c.add([bg, t1, t2, t3]);
    c.setAlpha(0);
    this.tweens.add({ targets: c, alpha: 1, duration: 250 });
    const close = () => {
      if (this.intro?.c !== c) return;
      this.intro = null;
      this.tweens.add({ targets: c, alpha: 0, duration: 300, onComplete: () => c.destroy() });
    };
    bg.on('pointerup', close);
    this.time.delayedCall(7000, close);
    this.intro = { c, rect: { x: cx - w / 2, y: cy - h / 2, w, h } };
  }

  /* ----- moving ducks (free, between rounds) ----- */
  private moving: Tower | null = null;

  private startMove() {
    const tw = this.selTower;
    if (!tw) return;
    SFX.click();
    if (this.running) return void this.msg.setText('Ducks can only be moved between rounds.');
    this.moving = tw;
    this.msg.setText(`Tap a free spot to move your ${tw.d.n} there. It's free. Tap ✕ to cancel.`);
    world.hideRing();
  }

  private mapNote = '';

  /** Is this a legal place for a duck? Off the road, the pond and the stand, on the island, and clear of other ducks. */
  private spotOk(x: number, y: number, ignore?: Tower) {
    return (
      !world.nearPath(x, y, 38) &&
      x > 8 &&
      x < 792 &&
      y > 8 &&
      y < 532 &&
      !this.towers.some((t) => t !== ignore && Math.hypot(t.x - x, t.y - y) < 34) &&
      Math.hypot(x - world.standMap().x, y - world.standMap().y) > 52 && // not on the lemonade stand
      !this.inPond(x, y)
    );
  }

  private valid(x: number, y: number) {
    return this.sel !== null && this.coins >= cost(this.sel) && this.spotOk(x, y);
  }
  private hover(p: Phaser.Input.Pointer) {
    if (this.moving) {
      // preview where the moved duck would go: green if legal, red if not
      if (!inRect(MAP, p.x, p.y) || this.overBar(p)) return world.hideRing();
      const m = world.pick(p.x, p.y);
      if (!m) return world.hideRing();
      return world.showRing(m.v, stats(this.moving).r, this.spotOk(m.x, m.y, this.moving));
    }
    if (this.selTower) return; // keep the selected duck's range ring
    if (!this.sel || !inRect(MAP, p.x, p.y) || this.overBar(p)) {
      world.hideRing();
      return;
    }
    const g = world.pick(p.x, p.y);
    if (!g) {
      world.hideRing();
      return;
    }
    world.showRing(g.v, DUCKS[this.sel].r, this.valid(g.x, g.y));
  }

  /** A committed tap/click on the map: select a placed duck, place a new one, or clear the selection. */
  private tap(p: Phaser.Input.Pointer) {
    if (this.over) return;
    const g = world.pick(p.x, p.y);
    if (!g) return;
    const hit = this.towers
      .map((t) => ({ t, d: Math.hypot(t.x - g.x, t.y - g.y) }))
      .filter((o) => o.d < 30)
      .sort((a, b) => a.d - b.d)[0];
    if (this.moving) {
      const tw = this.moving;
      if (hit) {
        SFX.click(); // tapping a duck while moving cancels the move
        return this.selectTower(hit.t === tw ? tw : hit.t);
      }
      if (!this.spotOk(g.x, g.y, tw)) {
        world.showRing(g.v, stats(tw).r, false);
        return void this.msg.setText("Can't move there. Try a green spot.");
      }
      tw.x = g.x;
      tw.y = g.y;
      tw.m.position.set(g.v.x, 0, g.v.z);
      tw.displaced = false;
      world.setDuckAlert(tw.m, false);
      SFX.place();
      journey.action('duck_moved', tw.key);
      this.msg.setText(`Moved your ${tw.d.n}.`);
      this.selectTower(tw);
      return;
    }
    if (hit) {
      SFX.click();
      return this.selectTower(hit.t === this.selTower ? null : hit.t);
    }
    if (this.sel) return this.place(g);
    if (this.selTower) this.selectTower(null);
  }

  private place(g: { x: number; y: number; v: THREE.Vector3 }) {
    if (!this.sel) return;
    const d = DUCKS[this.sel],
      c = cost(this.sel);
    if (this.coins < c) return void this.msg.setText('Not enough coins!');
    if (!this.valid(g.x, g.y)) {
      world.showRing(g.v, d.r, false);
      return void this.msg.setText("Can't build there!");
    }
    this.coins -= c;
    SFX.place();
    canRelayout = false;
    this.ducksPlaced++;
    journey.action('duck_placed', this.sel);
    const m = world.addDuck(this.sel, g.v.x, g.v.z);
    this.towers.push({
      x: g.x,
      y: g.y,
      d,
      key: this.sel,
      m,
      cool: 0,
      kick: 0,
      lv: 1,
      spent: c,
      hp: duckMaxHp(this.sel, 1),
      shield: 0,
    });
    if (TOUCH) world.showRing(g.v, d.r, true);
    this.refresh();
    if (this.tut === 'place') this.tutorial('start');
  }

  /** What the next round holds: how many geese, which kinds, and whether a boss closes it. */
  private preview() {
    const n = this.round + 1;
    if (n > ROUNDS) return '';
    const kinds = waveKinds(CH.seed, n, R),
      count = (k: GooseKind) => kinds.filter((x) => x === k).length;
    const powered = wavePowers(CH.seed, n, R).filter(Boolean).length;
    const extra = [
      count('runner') &&
        `${count('runner')} runner${count('runner') > 1 ? 's' : ''}`,
      count('armored') && `${count('armored')} armored`,
      powered && `${powered} with power-ups`,
    ].filter(Boolean);
    return `Next, round ${n} on ${CH.map.layouts[n - 1]?.name ?? 'the next map'}: ${kinds.length} geese${extra.length ? ` (${extra.join(', ')})` : ''}${isBossRound(n, R) ? ' + a BOSS goose' : ''}`;
  }

  /* ----- rounds ----- */
  private startRound() {
    if (this.running || this.round >= ROUNDS) return;
    if (this.paused)
      return void this.msg.setText('Resume the game to start the round.');
    SFX.click();
    canRelayout = false;
    this.moving = null;
    this.intro?.c.destroy();
    this.intro = null;
    this.repairable = 0; // last round's damage can no longer be repaired once the next round starts
    this.roundDamage = 0;
    this.saveBtns.forEach((b) => b.setVisible(false));
    world.openGate(true); // the wave comes through the gate
    world.setGateMarker(false);
    SFX.honk();
    // ducks still on the new road are picked up and refunded in full
    const stranded = this.towers.filter((t) => t.displaced);
    let strandedNote = '';
    if (stranded.length) {
      let back = 0;
      stranded.forEach((tw) => {
        back += tw.spent;
        this.coins += tw.spent;
        world.featherBurst(tw.m.position, 6);
        world.remove(tw.m);
      });
      this.towers = this.towers.filter((t) => !t.displaced);
      if (this.selTower && !this.towers.includes(this.selTower)) this.selectTower(null);
      strandedNote = `${stranded.length} unmoved ${stranded.length === 1 ? 'duck was' : 'ducks were'} refunded ${back} coins.`;
    }
    this.checkpoint = {
      round: this.round,
      coins: this.coins,
      lives: this.lives,
      kills: this.kills,
      ducksPlaced: this.ducksPlaced,
      towers: this.towers.map((t) => ({ x: t.x, y: t.y, key: t.key, lv: t.lv, spent: t.spent, hp: t.hp, shield: t.shield })),
      shieldCharges: this.shieldCharges,
      runId: this.runId,
    };
    this.round++;
    this.running = true;
    this.toSpawn = geeseInRound(this.round, R);
    this.spawnT = 0;
    this.wave = waveKinds(CH.seed, this.round, R);
    this.powers = wavePowers(CH.seed, this.round, R);
    this.bossRound = isBossRound(this.round, R);
    const fresh = (['runner', 'armored'] as const).find(
      (k) => this.wave.includes(k) && !this.seen.has(k)
    );
    this.wave.forEach((k) => this.seen.add(k));
    const head =
      'Round ' +
      this.round +
      (this.bossRound ? ' - a BOSS GOOSE is coming!' : ' - defend the lemonade stand!');
    if (this.bossRound) {
      SFX.bossWarn();
      this.cameras.main.flash(350, 180, 20, 20);
      world.shake(0.06, 500);
    }
    const hasPower = this.powers.some(Boolean),
      firstPower = hasPower && !this.seenPower;
    if (hasPower) this.seenPower = true;
    const powerMsg = firstPower
      ? ' Some geese carry power-ups (glowing ring and icon): ' +
        Object.values(POWER)
          .map((p) => `${p.emoji} ${p.name}`)
          .join(', ') +
        '.'
      : '';
    this.msg.setText(
      (strandedNote ? strandedNote + ' ' : '') +
        (fresh ? `${head} ${NEW_KIND_MSG[fresh]}${powerMsg}` : head + powerMsg)
    );
    this.refresh();
    if (this.tut === 'start') this.tutorial('watch');
    else if (this.tut !== 'off' && this.tut !== 'watch') this.endTutorial(); // they've got the hang of it
  }

  private refresh() {
    world.setStandHealth(this.lives / R.lives); // the fewer lives left, the more of the stand is on the ground
    // before a round starts, show the round that is about to begin (so a new run reads 1, not 0)
    const shown = this.running || this.over ? this.round : Math.min(ROUNDS, this.round + 1);
    this.roundTxt.setText('Round ' + shown + ' / ' + ROUNDS);
    this.hud.setText('❤️ ' + this.lives + '\n🪙 ' + this.coins + (this.shieldCharges ? '\n🛡 ' + this.shieldCharges : ''));
    this.updateBar();
  }

  private finish(won: boolean) {
    this.running = false;
    if (won) SFX.win();
    else SFX.lose();
    journey.end(won, this.kills);
    this.endTutorial();
    this.over = true;
    const result = {
      round: this.round,
      kills: this.kills,
      won,
      ducks: this.ducksPlaced,
      lives: this.lives,
      snapshot: won ? undefined : (this.checkpoint ?? undefined),
      runId: this.runId,
    };
    if (!won) {
      world.collapseStand(); // the geese have broken the stand down
      this.msg.setText('Game over!');
      this.time.delayedCall(1200, () => this.scene.start('over', result));
      return;
    }
    // victory: the stand is safe, and every duck waddles over to it on the way to the next level
    this.selectTower(null);
    this.sel = null;
    world.hideRing();
    world.onFootstep = () => SFX.step();
    const ms = world.marchDucks(this.towers.map((t) => t.m));
    this.time.delayedCall(ms * 0.85, () => world.setStandHealth(1)); // the ducks fix the stand up as they arrive
    world.cinematic({ r: 15, ph: 0.95 });
    this.msg.setText(
      (this.leaked === 0
        ? 'Flawless! Not one goose reached the lemonade stand.'
        : `The lemonade stand is safe! Only ${this.leaked} ${this.leaked === 1 ? 'goose' : 'geese'} slipped through.`) +
        `\nYour ducks are heading to the next level... ${TOUCH ? 'Tap' : 'Click'} to skip.`
    );
    let leaving = false;
    const go = () => {
      if (!leaving) {
        leaving = true;
        this.scene.start('over', result);
      }
    };
    this.time.delayedCall(400, () => this.input.once('pointerdown', go)); // short grace so the last tap that cleared the round doesn't skip it
    this.time.delayedCall(ms + 2400, go);
  }

  override update(time: number, realDt: number) {
    const dt = this.paused ? 0 : realDt * this.speed; // game logic runs on dt; camera and effects on realDt
    // spawn geese, in this round's seeded order
    if (this.running && this.toSpawn > 0) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        const slot = this.wave.length - this.toSpawn,
          kindAt = this.wave[slot] ?? 'normal';
        this.spawnT = TUNE.spawnMs;
        this.toSpawn--;
        const boss = this.bossRound && this.toSpawn === 0;
        if (this.toSpawn === 0) this.time.delayedCall(1000, () => world.openGate(false)); // that was the last goose
        const kind: GooseKind = boss ? 'normal' : kindAt,
          K = GOOSE[kind];
        const hp = gooseHp(this.round, R, kind, boss),
          g = world.makeGoose(kind);
        const base = boss ? 1.7 : K.scale;
        g.group.scale.setScalar(base * 0.4); // small until it has stepped out of the gate
        if (boss) {
          world.shake(0.1, 450); // a boss gets an entrance
          SFX.honk();
        }
        world.dyn.add(g.group);
        const power = boss ? undefined : (this.powers[slot] ?? undefined); // bosses are tough enough already
        if (power) world.addPowerMark(g.group, power);
        this.enemies.push({
          t: GATE_T,
          base,
          hp,
          max: hp,
          ph: Math.random() * 6,
          m: g.group,
          inner: g.inner,
          bar: g.bar,
          boss,
          kind,
          power,
          shield: power === 'shield' ? POWER_TUNE.shield : 0,
        });
      }
    }
    // move geese
    const honkers = this.enemies.filter((o) => o.power === 'honk' && !o.dead);
    this.enemies.forEach((e) => {
      if (e.biting !== undefined) {
        // at the stand: a quick lunge at it, then the goose is gone in a puff of feathers
        e.biting += dt;
        const lunge = Math.sin(Math.min(1, e.biting / 500) * Math.PI),
          at = world.pointAt(STAND_T),
          dir = world.tangentAt(STAND_T);
        e.m.position.set(at.x + dir.x * 0.35 * lunge, 0, at.z + dir.z * 0.35 * lunge);
        e.inner.rotation.x = -0.5 * lunge;
        if (e.biting > 650) {
          e.dead = true;
          world.featherBurst(e.m.position, 8);
        }
        return;
      }
      let mul = e.power === 'speed' ? POWER_TUNE.speedMul : 1;
      if (
        honkers.some(
          (o) =>
            o !== e &&
            o.m.position.distanceTo(e.m.position) <= POWER_TUNE.honkRange
        )
      )
        mul *= POWER_TUNE.honkMul; // a nearby honker rallies it
      if (e.power === 'regen' && e.hp < e.max) {
        e.hp = Math.min(
          e.max,
          e.hp + (e.max * POWER_TUNE.regenPerSec * dt) / 1000
        );
        e.bar.scale.x = Math.max(0.001, (0.66 * e.hp) / e.max);
      }
      if (e.power) world.pulsePowerMark(e.m, time);
      e.t +=
        (((gooseSpeed(this.round, R, e.kind, !!e.boss) * mul) / 40) * dt) /
        1000 /
        world.pathLen; // px/s -> world units
      const p = world.pointAt(e.t),
        tg = world.tangentAt(e.t);
      e.m.position.copy(p);
      e.m.rotation.y = Math.atan2(tg.x, tg.z);
      world.waddle(e.m, e.kind, e.t * world.pathLen, !!e.boss);
      e.m.scale.setScalar(e.base * (0.4 + 0.6 * Math.min(1, ((e.t - GATE_T) * world.pathLen) / 0.8))); // steps out of the gate
      if (e.t >= STAND_T) {
        // it has reached the lemonade stand: the stand takes the hit, and pieces break off it
        e.biting = 0;
        this.leaked++;
        world.standHit();
        SFX.tone(130, 0.18, 'square', 0.06, -50);
        if (e.boss) world.shake(0.14, 400);
        const cost = leakCost(!!e.boss);
        this.lives = Math.max(0, this.lives - cost);
        this.roundDamage += cost;
        this.refresh();
      }
    });
    // geese peck ducks that stand close to the path. A duck at 0 health is gone for good: no refund.
    this.towers.forEach((tw) => {
      let hurt = 0;
      for (const e of this.enemies) {
        if (e.dead || e.biting !== undefined) continue;
        const ex = e.m.position.x * 40 + 400,
          ey = e.m.position.z * 40 + 270;
        if (Math.hypot(ex - tw.x, ey - tw.y) <= TUNE.peck.range)
          hurt += (peckDps(e.kind, !!e.boss) * dt) / 1000;
      }
      if (hurt > 0) {
        if (tw.shield > 0) {
          // the shield bubble takes the pecks first; it pops when it runs out
          const soak = Math.min(tw.shield, hurt);
          tw.shield -= soak;
          hurt -= soak;
          world.setDuckShield(tw.m, tw.shield / shieldHp(tw.key, tw.lv));
          if (tw.shield <= 0) SFX.tone(700, 0.12, 'triangle', 0.05, -400);
          if (this.selTower === tw) this.updateBar();
          if (hurt <= 0) return;
        }
        tw.hp -= hurt;
        world.setDuckHealth(tw.m, tw.hp / duckMaxHp(tw.key, tw.lv), true);
        if (this.selTower === tw) this.updateBar();
      }
    });
    const fallen = this.towers.filter((tw) => tw.hp <= 0);
    if (fallen.length) {
      fallen.forEach((tw) => {
        world.featherBurst(tw.m.position, 14);
        world.remove(tw.m); // removed from the scene for good, and the coins spent on it are lost
        SFX.tone(160, 0.35, 'sawtooth', 0.07, -90);
        journey.action('duck_destroyed', `${tw.key}_lv${tw.lv}`);
        this.msg.setText(
          `Your ${tw.d.n} duck was destroyed! Keep ducks away from the path, or upgrade them to heal.`
        );
        if (this.selTower === tw) this.selectTower(null);
      });
      this.towers = this.towers.filter((tw) => tw.hp > 0);
      this.refresh();
    }
    // ducks aim and fire
    this.towers.forEach((tw) => {
      const size = sizeOf(tw.lv),
        st = stats(tw);
      if (tw.m.scale.x < size)
        tw.m.scale.setScalar(Math.min(size, tw.m.scale.x + dt / 200));
      tw.cool -= dt;
      if (tw.blastCool) {
        tw.blastCool = Math.max(0, tw.blastCool - dt);
        if (tw === this.selTower) this.updateBar(); // the countdown on its blast button
      }
      tw.kick = Math.max(0, tw.kick - dt / 200);
      const tp = w2(tw.x, tw.y);
      const tgt = this.enemies
        .filter((e) => !e.dead && e.biting === undefined && e.m.position.distanceTo(tp) <= st.r / 40)
        .sort((a, b) => b.t - a.t)[0];
      if (tgt) {
        tw.m.rotation.y = Math.atan2(
          tgt.m.position.x - tp.x,
          tgt.m.position.z - tp.z
        );
        if (tw.cool <= 0) {
          tw.cool = st.rate;
          tw.kick = 1;
          SFX.shoot();
          const pm = world.addProjectile(
            PROJECTILE_COLORS[tw.key]!,
            tw.key === 'bread' ? 0.14 : 0.09,
            tp
          );
          this.shots.push({ m: pm, e: tgt, dmg: st.dmg, t: 0 });
        }
      }
      tw.m.scale.y = Math.min(tw.m.scale.x, size * (1 - 0.14 * tw.kick));
    });
    // projectiles
    this.shots.forEach((s) => {
      s.t += dt / 160;
      const to = s.e.m.position;
      s.m.position.lerp(
        new THREE.Vector3(to.x, 0.8, to.z),
        Math.min(1, s.t * 0.6 + 0.1)
      );
      if (s.t >= 1) {
        s.done = true;
        world.remove(s.m);
        if (!s.e.dead) this.hitGoose(s.e, s.dmg);
      }
    });
    this.shots = this.shots.filter((s) => !s.done);
    this.enemies = this.enemies.filter((e) => {
      if (e.dead) world.remove(e.m);
      return !e.dead;
    });

    if (this.running && this.lives <= 0) this.finish(false);
    else if (this.running && this.toSpawn === 0 && this.enemies.length === 0) {
      this.coins += roundBonus(this.round, R);
      this.refresh();
      if (this.round >= ROUNDS) this.finish(true);
      else {
        this.running = false;
        journey.roundCleared(this.round, ROUNDS);
        SFX.roundClear();
        this.repairable = Math.min(this.roundDamage, R.lives - this.lives); // only what this round broke can be fixed
        this.saveBtns.forEach((b) => b.setVisible(true));
        world.openGate(false);
        world.setGateMarker(true);
        this.nextMap();
        if (this.tut === 'watch') this.tutorial('upgrade');
        this.msg.setText(
          `Round clear! ${this.mapNote} ${TOUCH ? 'Tap' : 'Click'} a duck to upgrade it, or place more, then press Start.\n${this.preview()}`
        );
      }
    }
    this.updateRepair();
    this.hint.update(time);
    this.mini.update({
      ducks: this.towers.map((t) => ({
        x: t.x,
        y: t.y,
        key: t.key,
        lv: t.lv,
        selected: t === this.selTower,
      })),
      geese: this.enemies.map((e) => ({
        x: e.m.position.x * 40 + 400,
        y: e.m.position.z * 40 + 270,
        kind: e.kind,
        boss: !!e.boss,
      })),
      ring: this.selTower
        ? { x: this.selTower.x, y: this.selTower.y, r: stats(this.selTower).r }
        : null,
      camAngle: world.cameraAngle(),
      topView: world.topView,
    });
    world.render(realDt, time);
  }
}

/* ================= OverScene (score + leaderboard) ================= */
type Run = {
  round: number;
  kills: number;
  won: boolean;
  ducks: number;
  lives: number;
  snapshot?: Snapshot | undefined; // lost runs carry the start of the failed round, so it can be retried
  runId: string;
};

/** What a save sends to the server: the run so far, which world it is on (for Levels runs) and its id. */
const runRequest = (d: { round: number; kills: number; won: boolean; ducks: number; lives: number; runId: string }) => ({
  round: d.round, kills: d.kills, won: d.won, ducks: d.ducks, lives: d.lives, runId: d.runId,
  ...(LEVEL_RUN ? { level: CH.map.id } : {}),
});

class OverScene extends Phaser.Scene {
  private status!: Phaser.GameObjects.Text;
  private detail!: Phaser.GameObjects.Text;
  private shareBtn!: Phaser.GameObjects.Container;
  private shareNote!: Phaser.GameObjects.Text;
  private shareState: 'hidden' | 'ready' | 'busy' | 'done' = 'hidden';
  private retryBtn!: Phaser.GameObjects.Container;
  private savedLocal = false;
  constructor() {
    super('over');
  }

  create(d: Run) {
    this.shareState = 'hidden';
    this.savedLocal = false;
    canRelayout = false;
    // one result card: the outcome, stats and rank, one main next step, two secondary ones, small links, and a join prompt
    const dy = PORTRAIT ? (H - 960) / 2 : 0;
    const L = PORTRAIT
      ? {
          title: 170 + dy, stats: 250 + dy, daily: 290 + dy, status: 345 + dy, detail: 378 + dy,
          main: { y: 650 + dy, w: 380, h: 72 },
          side: { y: 745 + dy, w: 240, h: 58, dx: 128 },
          note: 790 + dy, links: 832 + dy, join: 880 + dy,
        }
      : {
          title: 66, stats: 132, daily: 166, status: 208, detail: 236,
          main: { y: 432, w: 300, h: 60 },
          side: { y: 432, w: 236, h: 52, dx: 300 },
          note: 470, links: 496, join: 524,
        };
    const text = (y: number, s: string, size: string, color: string, bold = false) =>
      this.add.text(W / 2, y, s, { fontFamily: FONT, fontSize: size, fontStyle: bold ? 'bold' : 'normal', color, align: 'center', wordWrap: { width: W - 40 } }).setOrigin(0.5);
    this.add.rectangle(0, 0, W, H, 0x1f4a22).setOrigin(0);
    this.add
      .text(W / 2, L.title, d.won ? 'You Win! 🏆' : 'Game Over', {
        fontFamily: FONT, fontSize: PORTRAIT ? '64px' : '56px', fontStyle: 'bold', color: '#ffd34d', stroke: '#2c1a0b', strokeThickness: 8,
      })
      .setOrigin(0.5);
    text(L.stats, `Reached round ${d.round} of ${ROUNDS}  ·  ${d.kills} geese`, PORTRAIT ? '26px' : '24px', '#fff3d6');
    text(L.daily, MODE_LABEL, '20px', '#ffd34d', true);
    this.status = text(L.status, 'Saving your score…', PORTRAIT ? '24px' : '22px', '#fff', true);
    this.detail = this.add
      .text(W / 2, L.detail, '', { fontFamily: FONT, fontSize: PORTRAIT ? px(17) : '15px', color: '#cfe8c8', align: 'center', wordWrap: { width: W - 40 }, lineSpacing: 4 })
      .setOrigin(0.5, 0);

    // the one main next step
    const snap = d.won ? undefined : d.snapshot;
    woodButton(this, W / 2, L.main.y, L.main.w, L.main.h, snap ? `Retry Round ${snap.round + 1}` : 'Play Again', () => {
      SFX.click();
      journey.start();
      this.scene.start('game', snap ? { snapshot: snap } : undefined);
    });
    // two secondary steps either side (stacked below it on phones): the leaderboard, and commenting the score
    const sideY = L.side.y, leftX = W / 2 - L.side.dx, rightX = W / 2 + L.side.dx;
    woodButton(this, leftX, sideY, L.side.w, L.side.h, 'Leaderboard', () => {
      SFX.click();
      journey.action('leaderboard_opened', 'game_over');
      showLeaderboard(this);
    });
    this.shareBtn = woodButton(this, rightX, sideY, L.side.w, L.side.h, 'Comment score', () => this.share()).setVisible(false);
    this.retryBtn = woodButton(this, rightX, sideY, L.side.w, L.side.h, 'Retry saving', () => {
      SFX.click();
      this.retryBtn.setVisible(false);
      this.status.setText('Saving your score...');
      void this.submit(d);
    }).setVisible(false);
    this.shareNote = this.add
      .text(PORTRAIT ? W / 2 : rightX, L.note, 'Posts a reply from your account', {
        fontFamily: FONT, fontSize: px(12), color: '#cfe8c8', align: 'center', wordWrap: { width: PORTRAIT ? W - 40 : L.side.w + 20 },
      })
      .setOrigin(0.5)
      .setVisible(false);

    // small links: back to the title screen, and (after a loss) starting over
    const link = (x: number, label: string, cb: () => void) => {
      const l = this.add.text(x, L.links, label, { fontFamily: FONT, fontSize: px(15), fontStyle: 'bold', color: '#ffd34d' }).setOrigin(0.5).setInteractive({ useHandCursor: true });
      l.on('pointerup', () => { SFX.click(); cb(); });
      return l;
    };
    if (snap) {
      link(W / 2 - 60, 'Home', goHome);
      text(L.links, '·', px(15), '#cfe8c8');
      link(W / 2 + 70, 'Start over', () => { journey.start(); this.scene.start('game'); });
    } else link(W / 2, 'Home', goHome);

    // re-engagement: join the subreddit for tomorrow's daily (only on the player's tap)
    let sub = '';
    try { sub = context.subredditName ?? ''; } catch { /* not inside Devvit */ }
    if (sub) {
      const join = this.add
        .text(W / 2, L.join, `＋ Join r/${sub} for tomorrow's daily`, { fontFamily: FONT, fontSize: px(15), fontStyle: 'bold', color: '#fff3d6', backgroundColor: '#2c1a0b', padding: { x: 12, y: 6 } })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      join.on('pointerup', async () => {
        SFX.click();
        join.disableInteractive().setText('Joining…');
        const ok = await fetch('/api/subscribe', { method: 'POST' }).then((r) => r.ok).catch(() => false);
        if (!this.scene.isActive()) return;
        join.setText(ok ? `✓ You joined r/${sub}. See you tomorrow!` : `Couldn't join r/${sub} right now.`);
        if (ok) journey.action('subreddit_joined');
      });
    }
    soundButton(this, W - 40, 40);

    this.unlocked = recordRun(CH.map, d.round);
    void this.submit(d);
  }

  private unlocked: ReturnType<typeof recordRun> = null;
  private unlockNote() {
    return this.unlocked
      ? `🔓 New level unlocked: ${this.unlocked.name}!`
      : null;
  }

  private async submit(d: Run) {
    const run = runRequest(d); // not the retry snapshot
    const res = await submitScore(run);
    if (!this.scene.isActive()) return;
    if (!res.ok) {
      const retryable = res.status === 0 || res.status >= 500;
      if (!this.savedLocal && res.status !== 429 && res.status !== 400) {
        saveLocal(run);
        this.savedLocal = true;
      }
      this.status.setText(
        res.status === 401
          ? 'Log in to Reddit to join the leaderboard'
          : res.status === 429
            ? 'That run was too quick to count'
            : res.status === 400
              ? "That run couldn't be verified"
              : res.status === 0
                ? "You're offline"
                : 'The leaderboard is having trouble'
      );
      const note =
        res.status === 429 || res.status === 400
          ? 'It was not added to the leaderboard.'
          : 'Your run is saved on this device.';
      this.detail.setText([note, this.unlockNote()].filter(Boolean).join('\n'));
      this.retryBtn.setVisible(retryable);
      return;
    }
    const r = res.data;
    this.status.setText(
      `u/${r.username}: #${r.daily.rank} today  •  #${r.allTime.rank} all-time`
    );
    const best = r.newAllTimeBest
      ? 'New all-time best! 🏆'
      : r.newDailyBest
        ? 'New best for today!'
        : `Your best today: ${fmtRun(r.daily)} with ${r.daily.kills} geese`;
    // streak: a newly unlocked reward beats a plain streak update
    const st = r.streak;
    let streak = '';
    if (st.unlocked) {
      streak = `${st.unlocked.emoji} ${st.count}-day streak! You unlocked ${st.unlocked.name}. Wear it from the Locker on the title screen.`;
      // nothing else to do here: the outfit is applied from the response below
    } else if (st.extended) {
      streak =
        `🔥 ${st.count}-day streak!` +
        (st.next
          ? ` ${st.next.emoji} ${st.next.name} at ${st.next.days} days.`
          : '');
    } else if (st.count) {
      streak = `🔥 ${st.count}-day streak. Come back tomorrow to keep it going.`;
    }
    world.setLoadout(r.loadout);
    rememberLook(r.loadout);
    const bossPrize = r.bossUnlocks.length
      ? `🎁 Boss defeated! Unlocked: ${r.bossUnlocks.map((id) => OUTFITS.find((o) => o.id === id)?.name ?? id).join(', ')}. Wear it from the Locker.`
      : '';
    // community goal: what this run added
    const cm = r.community;
    const hp = Math.max(0, cm.goal - cm.geese);
    const goal =
      (d.kills
        ? `Your ${fmtNum(d.kills)} geese hit ${cm.bossName} for ${fmtNum(d.kills)}. `
        : '') +
      (cm.geese >= cm.goal
        ? `${cm.bossName} is defeated!${cm.slayer ? ` Final blow: u/${cm.slayer}.` : ''}`
        : `${cm.bossName} has ${fmtNum(hp)} / ${fmtNum(cm.goal)} HP left.`) +
      (cm.topDamage.length
        ? `\nTop damage: ${cm.topDamage.map((t) => `u/${t.username} ${fmtNum(t.damage)}`).join(', ')}`
        : '');
    this.detail.setText(
      [vsRival(d), best, streak, goal, bossPrize, this.unlockNote()]
        .filter(Boolean)
        .join('\n')
    );
    if (!r.shared) {
      this.shareState = 'ready';
      this.shareBtn.setVisible(true);
      this.shareNote.setText(`Only if you press it: posts as u/${r.username} in the score thread`);
      this.shareNote.setVisible(true);
    }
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
    if (res.ok) {
      journey.action('score_commented');
      this.shareState = 'done';
      label.setText('Commented ✓');
      SFX.place();
      return;
    }
    if (res.status === 409) {
      this.shareState = 'done';
      label.setText('Already commented');
      return;
    }
    this.shareState = 'ready';
    label.setText('Try again');
    this.detail.setText(res.message);
  }
}

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: HOST_ID,
  width: W,
  height: H,
  transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [GameScene, OverScene],
});
// Automated browser tests (tests/e2e) open the page with ?e2e and drive the game through this handle. Nothing else uses it.
if (new URLSearchParams(window.location.search).has('e2e')) {
  (window as unknown as { __duck: unknown }).__duck = { game, world };
}
game.events.once('ready', () => {
  const c = game.canvas.style;
  c.position = 'absolute';
  c.left = '0';
  c.top = '0';
  c.zIndex = '2';
  journey.ready();
});
