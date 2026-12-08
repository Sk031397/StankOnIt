import Phaser from 'phaser';
import {
  W,
  H,
  PORTRAIT,
  TOUCH,
  FONT,
  HOWTO,
  px,
  relayoutOnRotate,
  woodButton,
  soundButton,
  modal,
  SFX,
  lastGesture,
  setPendingLevel,
  mouseReallyMoved,
  setPendingRival,
  isInline,
  hostEl,
  HOST_ID,
} from './shared';
import { requestExpandedMode } from '@devvit/web/client';
import { World } from './world';
import { Ambient } from './ambient';
import { dailyForPost, identityForPost, standForPost } from './daily';
import { challengeTag } from '../shared/daily';
import { showLeaderboard } from './leaderboard';
import { showLevels } from './levels';
import { journey } from './telemetry';
import { mapById, type MapDef } from '../shared/maps';
import { fetchStatus, cachedLook } from './status';
import { showLocker } from './locker';
import { showHall } from './hall';
import { championLine, fmtNum } from '../shared/community';
import type { AcceptedRival, StatusResponse } from '../shared/api';

// The splash shows this post's daily map; 3D island lives in its own canvas under Phaser's transparent canvas
/** Height of the bar pinned to the top of the title screen (Locker, Hall, sound). */
const TOP_BAR = 60;

const DAILY = dailyForPost();
const world = new World(hostEl(), DAILY.map, standForPost());
world.cinematic({ spin: 0.07, r: 19, ph: 1.12, ly: 0.5, snap: true });
world.setLoadout(cachedLook()); // parade ducks wear the streak reward too
const ambient = new Ambient(world);
const STATUS = fetchStatus();
relayoutOnRotate(() => true);

class SplashScene extends Phaser.Scene {
  private ui!: Phaser.GameObjects.Container;
  private hint!: Phaser.GameObjects.Text;
  /** The bar pinned to the top (Locker, Hall, sound). Read by the browser tests. */
  bar!: Phaser.GameObjects.Container;
  private rival: AcceptedRival | null = null; // a score accepted in the score thread
  private going = false;

  constructor() {
    super('splash');
  }

  create() {
    this.going = false;
    // vertical rhythm: title sign, daily banner, then buttons (stacked lower in portrait, island in between)
    const L = PORTRAIT
      ? {
          sign: 150,
          signH: 140,
          banner: 312,
          bannerH: 122,
          play: H - 245,
          row: H - 160,
          heroX: W / 2 - 200,
        }
      : {
          sign: 125, // a shorter sign, starting below the top bar
          signH: 120,
          banner: 228,
          bannerH: 78,
          play: 410,
          row: 478,
          heroX: W / 2 - 235,
        };
    // title sign
    const sign = this.add
      .rectangle(W / 2, L.sign, Math.min(540, W - 40), L.signH, 0x5a3a1e)
      .setStrokeStyle(6, 0x2c1a0b);
    const l1 = this.add
      .text(W / 2, L.sign - L.signH * 0.19, 'DUCK', {
        fontFamily: FONT,
        fontSize: '70px',
        fontStyle: 'bold',
        color: '#ffd34d',
        stroke: '#2c1a0b',
        strokeThickness: 8,
      })
      .setOrigin(0.5);
    const l2 = this.add
      .text(W / 2, L.sign + L.signH * 0.235, 'DEFENSE', {
        fontFamily: FONT,
        fontSize: '52px',
        fontStyle: 'bold',
        color: '#fff3d6',
        stroke: '#2c1a0b',
        strokeThickness: 8,
      })
      .setOrigin(0.5);
    const hero = this.add
      .text(L.heroX, L.sign - 25, '🦆', { fontSize: '60px' })
      .setOrigin(0.5);
    this.tweens.add({
      targets: hero,
      y: L.sign - 35,
      angle: 8,
      yoyo: true,
      repeat: -1,
      duration: 700,
      ease: 'Sine.inOut',
    });

    // today's challenge
    const ch = DAILY;
    const banner = this.add
      .rectangle(
        W / 2,
        L.banner,
        Math.min(580, W - 30),
        L.bannerH,
        0x2c1a0b,
        0.82
      )
      .setStrokeStyle(4, 0xf2b632);
    const bt = this.add
      .text(
        W / 2,
        L.banner - L.bannerH / 2 + 22,
        `${challengeTag(ch).toUpperCase()} · ${ch.map.name.toUpperCase()} · ${ch.twist.name.toUpperCase()}`,
        {
          fontFamily: FONT,
          fontSize: '22px',
          fontStyle: 'bold',
          color: '#ffd34d',
        }
      )
      .setOrigin(0.5);
    // long names (a long twist, or a subreddit's own name for it) shrink to fit inside the banner instead of running off it
    const titleMax = Math.min(580, W - 30) - 24;
    for (let size = 22; bt.width > titleMax && size > 12; size--) bt.setFontSize(size);
    const bd = this.add
      .text(
        W / 2,
        L.banner + (PORTRAIT ? 20 : 14),
        ch.note
          ? `${ch.twist.desc} ${ch.by ? 'u/' + ch.by : 'Mods'} says: ${ch.note}`
          : `${ch.voted ? 'Voted in by the community! ' : ''}${ch.twist.desc} ${ch.by ? `By u/${ch.by}. ` : ''}World rule: ${ch.worldRule.name}.`,
        {
          fontFamily: FONT,
          fontSize: px(16),
          color: '#fff3d6',
          align: 'center',
          wordWrap: { width: Math.min(550, W - 60) },
        }
      )
      .setOrigin(0.5);

    // buttons
    const play = woodButton(this, W / 2, L.play, 240, 66, 'PLAY', () => {
      SFX.click();
      this.play();
    });
    this.tweens.add({
      targets: play,
      scale: 1.05,
      yoyo: true,
      repeat: -1,
      duration: 800,
      ease: 'Sine.inOut',
    });
    const gapX = PORTRAIT ? 176 : 245,
      bw = PORTRAIT ? 166 : 230;
    const how = woodButton(
      this,
      W / 2 - gapX,
      L.row,
      bw,
      52,
      'How to Play',
      () => {
        SFX.click();
        journey.action('howto_opened');
        modal(this, 'How to Play', HOWTO, false);
      }
    );
    const levels = woodButton(this, W / 2, L.row, bw, 52, 'Levels', () => {
      SFX.click();
      journey.action('levels_opened');
      showLevels(this, DAILY.map, (m) => {
        journey.action('level_selected', m.id);
        this.play(m);
      });
    });
    const board = woodButton(
      this,
      W / 2 + gapX,
      L.row,
      bw,
      52,
      'Leaderboard',
      () => {
        SFX.click();
        journey.action('leaderboard_opened', 'splash');
        showLeaderboard(this);
      }
    );
    // top bar: Locker and Hall on the left, sound on the right, pinned to the top of the screen
    const bar = this.add.container(0, 0).setDepth(40); // under the menus' dimmed backdrop (depth 50), over everything else

    const snd = soundButton(this, W - 34, TOP_BAR / 2);
    const locker = woodButton(this, 72, TOP_BAR / 2, 120, 42, 'Locker', () => {
      SFX.click();
      journey.action('locker_opened');
      void STATUS.then((st) => {
        if (this.scene.isActive())
          showLocker(
            this,
            world,
            st?.loadout ?? null,
            cachedLook(),
            st === null
          );
      });
    });
    const hall = woodButton(this, 204, TOP_BAR / 2, 120, 42, 'Hall', () => {
      SFX.click();
      journey.action('hall_opened');
      showHall(this);
    });
    bar.add([locker, hall, snd]); // no backdrop: the buttons sit straight on the scene
    this.bar = bar;

    this.ui = this.add.container(0, 0, [
      sign,
      l1,
      l2,
      hero,
      banner,
      bt,
      bd,
      play,
      how,
      levels,
      board,
    ]);
    const panelY = L.banner + L.bannerH / 2 + (PORTRAIT ? 96 : 54);
    void STATUS.then((st) => {
      if (!this.scene.isActive()) return;
      if (st?.rival && mapById(st.rival.world)) {
        // the player said "yes" to a score in the score thread: Play takes it on
        this.rival = st.rival;
        this.hint.setText(`Challenge ready: beat u/${st.rival.user} on ${mapById(st.rival.world)!.name}. Press PLAY!`).setColor('#ffd34d');
      }
      if (st) this.communityPanel(st, panelY);
      else this.offlinePanel(panelY);
    });
    this.hint = this.add
      .text(W / 2, H - 18, identityForPost()?.theme ?? (TOUCH ? '' : 'Move your mouse to look around'), {
        fontFamily: FONT,
        fontSize: '15px',
        color: '#fff',
        stroke: '#1d3d14',
        strokeThickness: 4,
      })
      .setOrigin(0.5);

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.wasTouch && mouseReallyMoved(p)) world.setParallax(p.x / W - 0.5); // a finger swiping past is not looking around
    });
    this.input.keyboard?.once('keydown-ENTER', () => this.play());

    this.ui.setAlpha(0);
    this.tweens.add({ targets: this.ui, alpha: 1, duration: 900, delay: 300 });
  }

  /**
   * Today's community goal (progress bar), yesterday's recap and the player's streak,
   * under the daily banner. Only shown when the server answered.
   */
  private communityPanel(st: StatusResponse, y: number) {
    const w = Math.min(580, W - 30),
      h = PORTRAIT ? 172 : 100,
      top = y - h / 2;
    const c = st.community,
      sub = c.subreddit ? `r/${c.subreddit}` : 'This post';
    const panel = this.add
      .rectangle(W / 2, y, w, h, 0x2c1a0b, 0.82)
      .setStrokeStyle(3, 0x8fd16a);
    const line = (
      yy: number,
      text: string,
      size: number,
      color: string,
      bold = false
    ) =>
      this.add
        .text(W / 2, yy, text, {
          fontFamily: FONT,
          fontSize: px(size),
          color,
          fontStyle: bold ? 'bold' : 'normal',
          align: 'center',
          wordWrap: { width: w - 30 },
        })
        .setOrigin(0.5, 0);
    const met = c.geese >= c.goal;
    const bossLine = met
      ? `${c.bossName} is defeated${c.slayer ? `  -  final blow by u/${c.slayer}` : ''}!`
      : `${c.weekly ? 'WEEKLY BOSS ' : 'Boss '}${c.bossName}: ${fmtNum(Math.max(0, c.goal - c.geese))} / ${fmtNum(c.goal)} HP left`;
    const goal = line(
      top + 8,
      `${bossLine}  -  ${sub} has popped ${fmtNum(c.geese)} geese`,
      15,
      '#d6f5c4',
      true
    );
    const barW = w - 40,
      barY = goal.y + goal.height + 6;
    const track = this.add
      .rectangle(W / 2 - barW / 2, barY, barW, 10, 0x000000, 0.5)
      .setOrigin(0, 0);
    const fill = this.add
      .rectangle(W / 2 - barW / 2, barY, 1, 10, met ? 0xffd34d : 0x8fd16a)
      .setOrigin(0, 0);
    this.tweens.add({
      targets: fill,
      width: Math.max(1, barW * Math.min(1, c.goal ? c.geese / c.goal : 0)),
      duration: 900,
      delay: 400,
      ease: 'Cubic.out',
    });
    const yd = st.yesterday,
      champ = yd?.champions[0];
    const recap = yd
      ? champ
        ? `Yesterday: 🥇 u/${champ.username} ${championLine(champ)} on ${yd.map}  ·  ${fmtNum(yd.geese)} / ${fmtNum(yd.goal)} geese`
        : `Yesterday on ${yd.map}: nobody defended the lemonade stand. Be today's champion!`
      : 'Every run today counts toward the goal.';
    const y2 = line(barY + 16, recap, 13, '#fff3d6');
    const s = st.streak;
    const streakText = !st.username
      ? 'Log in to Reddit to start a daily 🔥 streak.'
      : s && s.count
        ? `🔥 ${s.count}-day streak${s.playedToday ? '' : ' (play today to keep it!)'}${s.next ? `  ·  ${s.next.emoji} ${s.next.name} at ${s.next.days} days` : '  ·  all rewards unlocked ✨'}`
        : `Play today to start a 🔥 streak${s?.next ? `: ${s.next.emoji} ${s.next.name} at ${s.next.days} days` : ''}.`;
    const y3 = line(y2.y + y2.height + 4, streakText, 13, '#ffd34d', true);
    const parts = [panel, goal, track, fill, y2, y3];
    parts.forEach((p) => p.setAlpha(0));
    this.ui.add(parts);
    this.tweens.add({ targets: parts, alpha: 1, duration: 600 });
  }

  /** Shown when the server did not answer: the boss, streaks and leaderboard are unavailable, but the game still plays. */
  private offlinePanel(y: number) {
    const w = Math.min(580, W - 30),
      h = PORTRAIT ? 120 : 76;
    const panel = this.add
      .rectangle(W / 2, y, w, h, 0x2c1a0b, 0.82)
      .setStrokeStyle(3, 0x9c8c74);
    const text = this.add
      .text(
        W / 2,
        y,
        "Can't reach Reddit right now, so the community boss, streaks and leaderboard are unavailable. You can still play, and your run will be saved on this device.",
        {
          fontFamily: FONT,
          fontSize: px(14),
          color: '#fff3d6',
          align: 'center',
          wordWrap: { width: w - 30 },
        }
      )
      .setOrigin(0.5);
    const parts = [panel, text];
    parts.forEach((p) => p.setAlpha(0));
    this.ui.add(parts);
    this.tweens.add({ targets: parts, alpha: 1, duration: 600 });
  }

  /**
   * Start a run. On Reddit the game opens in expanded mode, which takes over the whole screen
   * (the inline post is a small box inside the feed that scrolls). Expanding needs the player's
   * own tap, so it happens right here in the press handler. Outside Reddit, or on a keypress,
   * it falls back to loading the game page in place.
   */
  private play(level?: MapDef) {
    if (this.going) return;
    if (!level && this.rival) {
      // start the accepted challenge: that world, with the challenge banner, then it is used up
      level = mapById(this.rival.world);
      setPendingRival({ ...this.rival });
      void fetch('/api/rival/clear', { method: 'POST' }).catch(() => undefined);
      this.rival = null;
    }
    this.going = true;
    journey.start(); // explicit Play press, not page load
    setPendingLevel(level?.id ?? null); // the game page reads this (the expanded view has no query string)
    SFX.tone(300, 0.5, 'triangle', 0.07, 600);
    world.cinematic({ spin: 0.5, r: 9, ph: 0.8, ly: 0.2 }); // swoop toward the island
    this.tweens.add({ targets: [this.ui, this.hint], alpha: 0, duration: 500 });

    const gesture = lastGesture();
    let expanded = false;
    if (gesture) {
      try {
        requestExpandedMode(gesture, 'game');
        expanded = true;
      } catch (error) {
        console.debug('Expanded mode unavailable, loading inline', error);
      }
    }
    if (expanded) {
      // the splash stays behind the full-screen game; bring it back for when the player returns
      this.time.delayedCall(1500, () => {
        this.going = false;
        world.cinematic({ spin: 0.07, r: 19, ph: 1.12, ly: 0.5 });
        this.tweens.add({
          targets: [this.ui, this.hint],
          alpha: 1,
          duration: 500,
        });
      });
      return;
    }
    const url = level
      ? `game.html?level=${encodeURIComponent(level.id)}`
      : 'game.html';
    this.time.delayedCall(1700, () => {
      window.location.href = url;
    });
  }
  override update(time: number, dt: number) {
    ambient.update(dt, time);
    world.render(dt, time);
  }
}

// Inline in the feed, a swipe over the title screen should scroll the feed, not get swallowed by the game (taps still work).
const INLINE = isInline();
if (INLINE) document.documentElement.classList.add('inline');

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: HOST_ID,
  width: W,
  height: H,
  transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [SplashScene],
  input: { touch: { capture: !INLINE } },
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
