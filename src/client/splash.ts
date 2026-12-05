import Phaser from 'phaser';
import {
  W, H, PORTRAIT, TOUCH, FONT, HOWTO, px, relayoutOnRotate, woodButton, soundButton, modal, SFX,
} from './shared';
import { World } from './world';
import { Ambient } from './ambient';
import { dailyForPost } from './daily';
import { showLeaderboard } from './leaderboard';
import { showLevels } from './levels';
import { journey } from './telemetry';
import type { MapDef } from '../shared/maps';
import { fetchStatus, cachedCosmetic } from './status';
import { championLine, fmtNum } from '../shared/community';
import type { StatusResponse } from '../shared/api';

// The splash shows this post's daily map; 3D island lives in its own canvas under Phaser's transparent canvas
const DAILY = dailyForPost();
const world = new World(document.getElementById('game')!, DAILY.map);
world.cinematic({ spin: 0.07, r: 19, ph: 1.12, ly: 0.5, snap: true });
world.setCosmetic(cachedCosmetic());                 // parade ducks wear the streak reward too
const ambient = new Ambient(world);
const STATUS = fetchStatus();
relayoutOnRotate(() => true);

class SplashScene extends Phaser.Scene {
  private ui!: Phaser.GameObjects.Container;
  private hint!: Phaser.GameObjects.Text;
  private going = false;

  constructor() { super('splash'); }

  create() {
    this.going = false;
    // vertical rhythm: title sign, daily banner, then buttons (stacked lower in portrait, island in between)
    const L = PORTRAIT
      ? { sign: 150, banner: 312, bannerH: 122, play: H - 245, row: H - 160, heroX: W / 2 - 200 }
      : { sign: 95, banner: 222, bannerH: 78, play: 405, row: 475, heroX: W / 2 - 235 };
    // title sign
    const sign = this.add.rectangle(W / 2, L.sign, Math.min(540, W - 40), 140, 0x5a3a1e).setStrokeStyle(6, 0x2c1a0b);
    const l1 = this.add.text(W / 2, L.sign - 27, 'DUCK', {
      fontFamily: FONT, fontSize: '70px', fontStyle: 'bold', color: '#ffd34d', stroke: '#2c1a0b', strokeThickness: 8,
    }).setOrigin(0.5);
    const l2 = this.add.text(W / 2, L.sign + 33, 'DEFENSE', {
      fontFamily: FONT, fontSize: '52px', fontStyle: 'bold', color: '#fff3d6', stroke: '#2c1a0b', strokeThickness: 8,
    }).setOrigin(0.5);
    const hero = this.add.text(L.heroX, L.sign - 25, '🦆', { fontSize: '60px' }).setOrigin(0.5);
    this.tweens.add({ targets: hero, y: L.sign - 35, angle: 8, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.inOut' });

    // today's challenge
    const ch = DAILY;
    const banner = this.add.rectangle(W / 2, L.banner, Math.min(580, W - 30), L.bannerH, 0x2c1a0b, 0.82).setStrokeStyle(4, 0xf2b632);
    const bt = this.add.text(W / 2, L.banner - L.bannerH / 2 + 22, `DAILY #${ch.day} · ${ch.map.name.toUpperCase()} · ${ch.twist.name.toUpperCase()}`, {
      fontFamily: FONT, fontSize: '22px', fontStyle: 'bold', color: '#ffd34d',
    }).setOrigin(0.5);
    const bd = this.add.text(W / 2, L.banner + (PORTRAIT ? 20 : 14), `${ch.twist.desc} Boss goose every ${ch.rules.bossEvery} rounds.`, {
      fontFamily: FONT, fontSize: px(16), color: '#fff3d6', align: 'center', wordWrap: { width: Math.min(550, W - 60) },
    }).setOrigin(0.5);

    // buttons
    const play = woodButton(this, W / 2, L.play, 240, 66, 'PLAY', () => { SFX.click(); this.play(); });
    this.tweens.add({ targets: play, scale: 1.05, yoyo: true, repeat: -1, duration: 800, ease: 'Sine.inOut' });
    const gapX = PORTRAIT ? 176 : 245, bw = PORTRAIT ? 166 : 230;
    const how = woodButton(this, W / 2 - gapX, L.row, bw, 52, 'How to Play', () => {
      SFX.click(); journey.action('howto_opened'); modal(this, 'How to Play', HOWTO, false);
    });
    const levels = woodButton(this, W / 2, L.row, bw, 52, 'Levels', () => {
      SFX.click(); journey.action('levels_opened');
      showLevels(this, DAILY.map, m => { journey.action('level_selected', m.id); this.play(m); });
    });
    const board = woodButton(this, W / 2 + gapX, L.row, bw, 52, 'Leaderboard', () => {
      SFX.click(); journey.action('leaderboard_opened', 'splash'); showLeaderboard(this);
    });
    const snd = soundButton(this, W - 40, 40);

    this.ui = this.add.container(0, 0, [sign, l1, l2, hero, banner, bt, bd, play, how, levels, board, snd]);
    void STATUS.then(st => { if (st && this.scene.isActive()) this.communityPanel(st, L.banner + L.bannerH / 2 + (PORTRAIT ? 96 : 54)); });
    this.hint = this.add.text(W / 2, H - 18, TOUCH ? '' : 'Move your mouse to look around', {
      fontFamily: FONT, fontSize: '15px', color: '#fff', stroke: '#1d3d14', strokeThickness: 4,
    }).setOrigin(0.5);

    this.input.on('pointermove', (p: Phaser.Input.Pointer) => world.setParallax(p.x / W - 0.5));
    this.input.keyboard?.once('keydown-ENTER', () => this.play());

    this.ui.setAlpha(0);
    this.tweens.add({ targets: this.ui, alpha: 1, duration: 900, delay: 300 });
  }

  /**
   * Today's community goal (progress bar), yesterday's recap and the player's streak,
   * under the daily banner. Only shown when the server answered.
   */
  private communityPanel(st: StatusResponse, y: number) {
    const w = Math.min(580, W - 30), h = PORTRAIT ? 172 : 100, top = y - h / 2;
    const c = st.community, sub = c.subreddit ? `r/${c.subreddit}` : 'This post';
    const panel = this.add.rectangle(W / 2, y, w, h, 0x2c1a0b, 0.82).setStrokeStyle(3, 0x8fd16a);
    const line = (yy: number, text: string, size: number, color: string, bold = false) =>
      this.add.text(W / 2, yy, text, {
        fontFamily: FONT, fontSize: px(size), color, fontStyle: bold ? 'bold' : 'normal', align: 'center', wordWrap: { width: w - 30 },
      }).setOrigin(0.5, 0);
    const met = c.geese >= c.goal;
    const goal = line(top + 8, `${sub} today: ${fmtNum(c.geese)} / ${fmtNum(c.goal)} geese popped${met ? ' 🎉' : ''}  ·  ${fmtNum(c.ducks)} ducks deployed`, 15, '#d6f5c4', true);
    const barW = w - 40, barY = goal.y + goal.height + 6;
    const track = this.add.rectangle(W / 2 - barW / 2, barY, barW, 10, 0x000000, 0.5).setOrigin(0, 0);
    const fill = this.add.rectangle(W / 2 - barW / 2, barY, 1, 10, met ? 0xffd34d : 0x8fd16a).setOrigin(0, 0);
    this.tweens.add({ targets: fill, width: Math.max(1, barW * Math.min(1, c.goal ? c.geese / c.goal : 0)), duration: 900, delay: 400, ease: 'Cubic.out' });
    const yd = st.yesterday, champ = yd?.champions[0];
    const recap = yd
      ? champ ? `Yesterday: 🥇 u/${champ.username} ${championLine(champ)} on ${yd.map}  ·  ${fmtNum(yd.geese)} / ${fmtNum(yd.goal)} geese`
              : `Yesterday on ${yd.map}: nobody defended the pond. Be today's champion!`
      : 'Every run today counts toward the goal.';
    const y2 = line(barY + 16, recap, 13, '#fff3d6');
    const s = st.streak;
    const streakText = !st.username ? 'Log in to Reddit to start a daily 🔥 streak.'
      : s && s.count ? `🔥 ${s.count}-day streak${s.playedToday ? '' : ' (play today to keep it!)'}${s.next ? `  ·  ${s.next.emoji} ${s.next.name} at ${s.next.days} days` : '  ·  all rewards unlocked ✨'}`
      : `Play today to start a 🔥 streak${s?.next ? `: ${s.next.emoji} ${s.next.name} at ${s.next.days} days` : ''}.`;
    const y3 = line(y2.y + y2.height + 4, streakText, 13, '#ffd34d', true);
    const parts = [panel, goal, track, fill, y2, y3];
    parts.forEach(p => p.setAlpha(0));
    this.ui.add(parts);
    this.tweens.add({ targets: parts, alpha: 1, duration: 600 });
  }

  private play(level?: MapDef) {
    if (this.going) return;
    this.going = true;
    journey.start();                                                 // explicit Play press, not page load
    SFX.tone(300, 0.5, 'triangle', 0.07, 600);
    world.cinematic({ spin: 0.5, r: 9, ph: 0.8, ly: 0.2 });          // swoop toward the island
    this.tweens.add({ targets: [this.ui, this.hint], alpha: 0, duration: 500 });
    const url = level ? `game.html?level=${encodeURIComponent(level.id)}` : 'game.html';
    this.time.delayedCall(1700, () => { window.location.href = url; });
  }

  override update(time: number, dt: number) {
    ambient.update(dt, time);
    world.render(dt, time);
  }
}

const game = new Phaser.Game({
  type: Phaser.AUTO, parent: 'game', width: W, height: H, transparent: true,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [SplashScene],
});
game.events.once('ready', () => {
  const c = game.canvas.style;
  c.position = 'absolute'; c.left = '0'; c.top = '0'; c.zIndex = '2';
  journey.ready();
});
