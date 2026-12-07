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
} from './shared';
import { requestExpandedMode } from '@devvit/web/client';
import { World } from './world';
import { Ambient } from './ambient';
import { dailyForPost, identityForPost, standForPost } from './daily';
import { challengeTag } from '../shared/daily';
import { showLeaderboard } from './leaderboard';
import { showLevels } from './levels';
import { journey } from './telemetry';
import type { MapDef } from '../shared/maps';
import { fetchStatus, cachedLook } from './status';
import { showLocker } from './locker';
import { showHall } from './hall';
import { championLine, fmtNum } from '../shared/community';
import type { StatusResponse } from '../shared/api';

// The splash shows this post's daily map; 3D island lives in its own canvas under Phaser's transparent canvas
const DAILY = dailyForPost();
const world = new World(document.getElementById('game')!, DAILY.map, standForPost());
world.cinematic({ spin: 0.07, r: 19, ph: 1.12, ly: 0.5, snap: true });
world.setLoadout(cachedLook()); // parade ducks wear the streak reward too
const ambient = new Ambient(world);
const STATUS = fetchStatus();
relayoutOnRotate(() => true);

class SplashScene extends Phaser.Scene {
  private ui!: Phaser.GameObjects.Container;
  private hint!: Phaser.GameObjects.Text;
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
          banner: 312,
          bannerH: 122,
          play: H - 245,
          row: H - 160,
          heroX: W / 2 - 200,
        }
      : {
          sign: 95,
          banner: 222,
          bannerH: 78,
          play: 405,
          row: 475,
          heroX: W / 2 - 235,
        };
    // title sign
    const sign = this.add
      .rectangle(W / 2, L.sign, Math.min(540, W - 40), 140, 0x5a3a1e)
      .setStrokeStyle(6, 0x2c1a0b);
    const l1 = this.add
      .text(W / 2, L.sign - 27, 'DUCK', {
        fontFamily: FONT,
        fontSize: '70px',
        fontStyle: 'bold',
        color: '#ffd34d',
        stroke: '#2c1a0b',
        strokeThickness: 8,
      })
      .setOrigin(0.5);
    const l2 = this.add
      .text(W / 2, L.sign + 33, 'DEFENSE', {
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
    const snd = soundButton(this, W - 40, 40);
    const locker = woodButton(this, 74, 40, 120, 44, 'Locker', () => {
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
    const hall = woodButton(this, 210, 40, 120, 44, 'Hall', () => {
      SFX.click();
      journey.action('hall_opened');
      showHall(this);
    });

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
      snd,
      locker,
      hall,
    ]);
    const panelY = L.banner + L.bannerH / 2 + (PORTRAIT ? 96 : 54);
    void STATUS.then((st) => {
      if (!this.scene.isActive()) return;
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
      if (mouseReallyMoved(p)) world.setParallax(p.x / W - 0.5);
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
        : `Yesterday on ${yd.map}: nobody defended the pond. Be today's champion!`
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

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: W,
  height: H,
  transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [SplashScene],
});
game.events.once('ready', () => {
  const c = game.canvas.style;
  c.position = 'absolute';
  c.left = '0';
  c.top = '0';
  c.zIndex = '2';
  journey.ready();
});
