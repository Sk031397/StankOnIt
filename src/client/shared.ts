import Phaser from 'phaser';
import { getWebViewMode } from '@devvit/web/client';
import { DUCK_STATS, ROUNDS } from '../shared/balance';
import { UNLOCK_ROUND } from '../shared/maps';
import { resizeDecision } from '../shared/layout';

export type Rect = { x: number; y: number; w: number; h: number };

/**
 * Design resolution, picked once at load from the viewport shape.
 * Landscape: 540 tall, map on the left, HUD panel on the right.
 * Portrait (phones): 540 wide, map on top, HUD panel along the bottom.
 * The long side stretches to the screen's aspect (within limits), so Phaser's FIT scaling
 * fills the screen edge to edge instead of letterboxing. The 3D view fills the screen behind it.
 */
/** The page's container: #splash on the title screen, #game on the game page. Both are laid out the same way. */
export const HOST_ID = document.getElementById('splash') ? 'splash' : 'game';
export const hostEl = (): HTMLElement => document.getElementById(HOST_ID)!;

// Measure the container itself: it already excludes the notch / home-bar safe areas.
const box = document.getElementById(HOST_ID)?.getBoundingClientRect();
const vw = box?.width || window.innerWidth,
  vh = box?.height || window.innerHeight;
export const PORTRAIT = vh > vw;

/**
 * Pin the screen where it first appears. The CSS centres the container in the frame; once loaded, its position and size
 * are fixed in pixels, so it never moves or rescales while the page scrolls or toolbars slide in and out. Only a real
 * change of frame (rotating, expanding the post) centres it again (see relayoutOnRotate).
 */
const gameBox = document.getElementById(HOST_ID);
const insetW = Math.max(0, window.innerWidth - vw),
  insetH = Math.max(0, window.innerHeight - vh); // safe areas (notch, home bar) the box leaves out
let pinned = { w: vw, h: vh };
function pinAt(r: { left: number; top: number; width: number; height: number }, announce: boolean) {
  pinned = { w: r.width, h: r.height };
  if (!gameBox) return;
  Object.assign(gameBox.style, {
    margin: '0', right: 'auto', bottom: 'auto',
    left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
  });
  // tell Phaser and the 3D scene the box changed (it is not a window resize, so they would not notice); our own
  // handler sees the box already matches and leaves it alone
  if (announce) window.dispatchEvent(new Event('resize'));
}
/** Let the CSS centre the box in the frame as it is now, then pin it there. */
function recentre() {
  if (!gameBox) return;
  for (const p of ['margin', 'right', 'bottom', 'left', 'top', 'width', 'height'] as const) gameBox.style.removeProperty(p);
  pinAt(gameBox.getBoundingClientRect(), true);
}
if (gameBox && box?.width && box.height) pinAt(box, false);


const aspect = vw / Math.max(1, vh);
const clamp = (v: number, lo: number, hi: number) =>
  Math.round(Math.min(hi, Math.max(lo, v)));
export const W = PORTRAIT ? 540 : clamp(540 * aspect, 860, 1280);
export const H = PORTRAIT ? clamp(540 / aspect, 800, 1170) : 540;
const PANEL_SIZE = PORTRAIT ? 270 : 160;
export const MAP: Rect = PORTRAIT
  ? { x: 0, y: 0, w: W, h: H - PANEL_SIZE }
  : { x: 0, y: 0, w: W - PANEL_SIZE, h: H };
export const PANEL: Rect = PORTRAIT
  ? { x: 0, y: H - PANEL_SIZE, w: W, h: PANEL_SIZE }
  : { x: W - PANEL_SIZE, y: 0, w: PANEL_SIZE, h: H };
export const inRect = (r: Rect, x: number, y: number) =>
  x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
/**
 * Font size for this orientation. Portrait is drawn at roughly 0.7x on a phone, so small
 * labels are enlarged there to stay readable; landscape keeps the design size.
 */
export const px = (n: number) => (PORTRAIT ? Math.round(n * 1.25) : n) + 'px';

/**
 * The layout is chosen once at load. When the device rotates, reload into the other layout,
 * but only while canReload() says nothing would be lost (e.g. before a run has started).
 */
export function relayoutOnRotate(canReload: () => boolean) {
  // A post's web view can change size after load (inline -> expanded, resized window): re-measure and reload if the shape changed a lot
  let timer = 0;
  window.addEventListener('resize', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const now = { w: window.innerWidth - insetW, h: window.innerHeight - insetH };
      if (now.w < 50 || now.h < 50) return;
      const d = resizeDecision(pinned, now, canReload());
      if (d === 'reload') window.location.reload();
      else if (d === 'shrink' || d === 'refit') recentre(); // 'keep' leaves the screen exactly where it is
    }, 250);
  });
  window
    .matchMedia('(orientation: portrait)')
    .addEventListener('change', () => {
      const r = document.getElementById(HOST_ID)?.getBoundingClientRect();
      const nowPortrait =
        (r?.height || window.innerHeight) > (r?.width || window.innerWidth);
      if (nowPortrait !== PORTRAIT && canReload()) window.location.reload();
    });
}

/**
 * The last real user gesture. Reddit only lets a web view expand or collapse in response to one,
 * and Phaser's own handlers don't hand us the DOM event, so we remember it here (capture phase, so it is set before they run).
 */
let gesture: MouseEvent | null = null;
for (const type of ['pointerup', 'click'] as const)
  document.addEventListener(
    type,
    (e) => {
      if (e.isTrusted) gesture = e as MouseEvent;
    },
    true
  );
export const lastGesture = () => gesture;

/** Which level the player picked in the splash's Levels menu, handed to the game page (which may open in a different web view). */
const LEVEL_KEY = 'duck_pending_level';
export const setPendingLevel = (id: string | null) =>
  Store.set(LEVEL_KEY, id ? { id, at: Date.now() } : null);
export const pendingLevel = (): string | null => {
  const v = Store.get<{ id: string; at: number } | null>(LEVEL_KEY, null);
  return v && Date.now() - v.at < 10 * 60_000 ? v.id : null;
};

/**
 * True only when the mouse itself moved. When the page scrolls under a still cursor, the browser fires a
 * mouse move with new coordinates inside this frame but the same screen position, which used to nudge the
 * camera and hover ring as if the player had moved. Touches always count.
 */
let lastScreen = { x: NaN, y: NaN };
export function mouseReallyMoved(p: Phaser.Input.Pointer): boolean {
  if (p.wasTouch) return true; // callers that only want the mouse check wasTouch themselves
  const e = p.event as Partial<MouseEvent> | undefined;
  if (typeof e?.screenX !== 'number' || typeof e.screenY !== 'number') return true;
  const moved = e.screenX !== lastScreen.x || e.screenY !== lastScreen.y;
  lastScreen = { x: e.screenX, y: e.screenY };
  return moved;
}

/** The post is showing inline in the feed (the page scrolls around it), as opposed to expanded or a plain page. */
export function isInline(): boolean {
  try { return getWebViewMode() === 'inline'; } catch { return false; }
}
/** A leaderboard score the player chose to take on: who set it, what it was, and the world it was set in. */
export type Rival = { user: string; round: number; kills: number; won: boolean; lives: number; world: string };
const RIVAL_KEY = 'duck_pending_rival';
export const setPendingRival = (r: Rival | null) => Store.set(RIVAL_KEY, r ? { ...r, at: Date.now() } : null);
/** The rival picked on the leaderboard in the last 10 minutes for this world, once: reading it clears it. */
export function takePendingRival(world: string): Rival | null {
  const v = Store.get<(Rival & { at: number }) | null>(RIVAL_KEY, null);
  Store.set(RIVAL_KEY, null);
  return v && v.world === world && Date.now() - v.at < 10 * 60_000 ? v : null;
}

/** Touch devices get "tap" wording and no hover-only hints. */
export const TOUCH = window.matchMedia('(pointer: coarse)').matches;
export const FONT = '"Trebuchet MS", system-ui, sans-serif';

/** Duck names and icons; the numbers (cost, range, damage, fire rate) live in shared/balance.ts. */
export const DUCKS = {
  quack: { n: 'Quack', e: '🦆', ...DUCK_STATS.quack },
  bread: { n: 'Bread', e: '🍞', ...DUCK_STATS.bread },
  frost: { n: 'Frost', e: '❄️', ...DUCK_STATS.frost },
  laser: { n: 'Laser', e: '🕶️', ...DUCK_STATS.laser },
};

export function woodButton(
  s: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  cb: () => void
) {
  const c = s.add.container(x, y);
  const b = s.add
    .rectangle(0, 0, w, h, 0xf2b632)
    .setStrokeStyle(5, 0x5a3a1e)
    .setInteractive({ useHandCursor: true });
  const t = s.add
    .text(0, 0, label, {
      fontFamily: FONT,
      fontSize: h * 0.5 + 'px',
      fontStyle: 'bold',
      color: '#3b2410',
    })
    .setOrigin(0.5);
  c.add([b, t]);
  b.on('pointerover', () =>
    s.tweens.add({ targets: c, scale: 1.08, duration: 100 })
  );
  b.on('pointerout', () =>
    s.tweens.add({ targets: c, scale: 1, duration: 100 })
  );
  b.on('pointerup', cb);
  return c;
}

/* ---------- storage ---------- */
export const Store = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v === null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* storage unavailable */
    }
  },
};

/* ---------- sound (synthesized, no audio files) ---------- */
let ac: AudioContext | null = null;
export const SFX = {
  on: Store.get('duck_sound', true),
  tone(
    f: number,
    d: number,
    type: OscillatorType = 'square',
    v = 0.05,
    slide = 0
  ) {
    if (!this.on) return;
    try {
      ac =
        ac ||
        new (
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext })
            .webkitAudioContext
        )();
      const t = ac.currentTime,
        o = ac.createOscillator(),
        g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (slide)
        o.frequency.exponentialRampToValueAtTime(
          Math.max(40, f + slide),
          t + d
        );
      g.gain.setValueAtTime(v, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g);
      g.connect(ac.destination);
      o.start(t);
      o.stop(t + d);
    } catch {
      /* audio unavailable */
    }
  },
  click() {
    this.tone(520, 0.08);
  },
  place() {
    this.tone(300, 0.18, 'triangle', 0.09, 350);
  },
  shoot() {
    this.tone(700, 0.06, 'square', 0.02, -400);
  },
  pop() {
    this.tone(220, 0.12, 'sawtooth', 0.04, 220);
  },
  /** Low two-note warning when a boss round starts. */
  bossWarn() {
    this.tone(180, 0.35, 'sawtooth', 0.08, -90);
    setTimeout(() => this.tone(150, 0.45, 'sawtooth', 0.08, -80), 320);
  },
  /** A goose-horn honk when a wave comes through the gate. */
  honk() {
    this.tone(420, 0.12, 'sawtooth', 0.07, -120);
    setTimeout(() => this.tone(360, 0.16, 'sawtooth', 0.07, -100), 150);
  },
  /** The Blast duck going off. */
  boom() {
    this.tone(90, 0.35, 'sawtooth', 0.09, -40);
    this.tone(220, 0.15, 'square', 0.05, -160);
  },
  bossHit() {
    this.tone(120, 0.12, 'square', 0.06, -50);
  },
  /** A soft tick for each waddle step, slightly different every time so a marching crowd doesn't sound mechanical. */
  step() {
    this.tone(210 + Math.random() * 60, 0.045, 'triangle', 0.035, -40);
  },
  /** Short upbeat jingle when a round is cleared (the final win has the longer one). */
  roundClear() {
    [523, 659, 784].forEach((f, i) =>
      setTimeout(() => this.tone(f, 0.16, 'triangle', 0.07), i * 110)
    );
  },
  lose() {
    this.tone(300, 0.6, 'sawtooth', 0.06, -220);
  },
  win() {
    [523, 659, 784, 1047].forEach((f, i) =>
      setTimeout(() => this.tone(f, 0.2, 'triangle', 0.08), i * 140)
    );
  },
};

export function soundButton(s: Phaser.Scene, x: number, y: number) {
  const c = s.add.container(x, y).setDepth(60);
  const b = s.add
    .circle(0, 0, 22, 0xf2b632)
    .setStrokeStyle(4, 0x5a3a1e)
    .setInteractive({ useHandCursor: true });
  const t = s.add
    .text(0, 0, SFX.on ? '🔊' : '🔇', { fontSize: '22px' })
    .setOrigin(0.5);
  c.add([b, t]);
  b.on('pointerdown', () => {
    SFX.on = !SFX.on;
    Store.set('duck_sound', SFX.on);
    t.setText(SFX.on ? '🔊' : '🔇');
    SFX.click();
  });
  return c;
}

/* ---------- how to play / leaderboard ---------- */
export const HOWTO =
  '1. Pick a duck, then tap the grass to place it (not on the road).\n' +
  '2. Press Start. Geese come through the gate and head for the lemonade stand. Each pop earns 🪙.\n' +
  '3. Each goose that reaches the stand costs a life (a boss costs 5) and breaks a piece. Repair it between rounds.\n' +
  '4. Tap a duck to upgrade it (Lv 3 max, also heals it), sell it, or move it for free between rounds.\n' +
  `5. Survive ${ROUNDS} rounds. Reaching round ${UNLOCK_ROUND} unlocks a new level.\n\n` +
  '💥 Blast: in a round, tap a duck and press 💥 to hit every goose in its range (recharges in 15s).\n' +
  '🛡 Shield: tap a duck and press 🛡 for a bubble that takes pecks first (120 coins, or free from power-up geese).\n' +
  'Geese peck ducks near the road; a duck at 0 health is lost.\n\n' +
  'Runners are fast but fragile. Armored geese shrug off weak hits: Bread and Laser handle them best.\n' +
  'Play the daily on back-to-back days for a 🔥 streak and new outfits.';
export type Score = { name: string; round: number; kills: number };

export function boardLines(): string {
  const s = Store.get<Score[]>('duck_scores', []);
  if (!s.length) return 'No scores yet.\nGo defend the lemonade stand!';
  return s
    .map(
      (r, i) =>
        (i + 1 + '.').padEnd(4) +
        String(r.name).padEnd(12) +
        ('R' + r.round).padEnd(6) +
        r.kills +
        ' kills'
    )
    .join('\n');
}

/** Modal panel size: wide and short in landscape, narrow and tall in portrait. */
export const MODAL = PORTRAIT
  ? { w: 510, h: Math.min(H - 80, 780) }
  : { w: 640, h: 470 };

export function modal(
  s: Phaser.Scene,
  title: string,
  text: string,
  mono = false,
  onClose?: () => void
) {
  const c = s.add.container(0, 0).setDepth(50);
  const dim = s.add
    .rectangle(0, 0, W, H, 0x000000, 0.6)
    .setOrigin(0)
    .setInteractive();
  const panel = s.add
    .rectangle(W / 2, H / 2, MODAL.w, MODAL.h, 0x5a3a1e)
    .setStrokeStyle(6, 0x2c1a0b);
  const ttl = s.add
    .text(W / 2, H / 2 - MODAL.h / 2 + 40, title, {
      fontFamily: FONT,
      fontSize: '38px',
      fontStyle: 'bold',
      color: '#ffd34d',
      stroke: '#2c1a0b',
      strokeThickness: 6,
    })
    .setOrigin(0.5);
  const body = s.add
    .text(W / 2, H / 2 - 6, text, {
      fontFamily: mono ? 'monospace' : FONT,
      fontSize: mono ? px(16) : px(19),
      color: '#fff3d6',
      lineSpacing: 8,
      align: mono ? 'left' : 'center',
      wordWrap: { width: MODAL.w - 60 },
    })
    .setOrigin(0.5);
  // fit the text between the title and the Close button: shrink it (and its line gaps) until it fits, and centre it there
  const areaTop = H / 2 - MODAL.h / 2 + 72,
    areaBottom = H / 2 + MODAL.h / 2 - 74;
  for (let size = parseInt(String(body.style.fontSize), 10); body.height > areaBottom - areaTop && size > 11; size--) {
    body.setFontSize(size);
    body.setLineSpacing(Math.max(2, Math.round(size * 0.35)));
  }
  if (text) body.setY((areaTop + areaBottom) / 2);
  const close = woodButton(
    s,
    W / 2,
    H / 2 + MODAL.h / 2 - 40,
    160,
    48,
    'Close',
    () => {
      SFX.click();
      c.destroy();
      onClose?.();
    }
  );
  c.add([dim, panel, ttl, body, close]);
  return c;
}
