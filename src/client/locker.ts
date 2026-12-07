import Phaser from 'phaser';
import { W, H, PORTRAIT, FONT, MODAL, px, modal, SFX } from './shared';
import {
  MAIN_DUCKS,
  OUTFITS,
  type Cosmetic,
  type Loadout,
  type MainDuck,
} from '../shared/community';
import type { World } from './world';
import { rememberLook, saveLook, type Look } from './status';

const MAIN_LABEL: Record<MainDuck, string> = {
  all: 'All ducks',
  quack: 'Quack',
  bread: 'Bread',
  frost: 'Frost',
  laser: 'Laser',
};

/**
 * Locker: pick an outfit (from what the player has unlocked) and which duck type wears it.
 * Choices apply to the 3D ducks immediately and are saved to the account.
 * `loadout` is null when the player is logged out or the server is unreachable (`offline`).
 */
export function showLocker(
  s: Phaser.Scene,
  world: World,
  loadout: Loadout | null,
  current: Look,
  offline = false
) {
  const c = modal(s, 'Locker', '', false);
  const look: Look = { ...current };
  const unlocked = new Set<Cosmetic>(loadout?.unlocked ?? ['none']);
  const left = W / 2 - MODAL.w / 2 + 24,
    inner = MODAL.w - 48,
    top = H / 2 - MODAL.h / 2;
  const note = s.add
    .text(
      W / 2,
      top + MODAL.h - 92,
      loadout
        ? 'Tap an outfit to wear it.'
        : offline
          ? "Can't reach Reddit right now, so outfits can't be loaded or saved."
          : 'Log in to Reddit to unlock and save outfits.',
      {
        fontFamily: FONT,
        fontSize: px(15),
        color: '#fff3d6',
        align: 'center',
        wordWrap: { width: inner },
      }
    )
    .setOrigin(0.5);
  c.add(note);

  const chips: { r: Phaser.GameObjects.Rectangle; on: () => boolean }[] = [];
  const refresh = () =>
    chips.forEach((ch) =>
      ch.r.setStrokeStyle(ch.on() ? 4 : 2, ch.on() ? 0xffd34d : 0x2c1a0b)
    );
  const commit = async () => {
    world.setLoadout(look);
    rememberLook(look);
    refresh();
    if (loadout && !(await saveLook(look)))
      note.setText(
        'Could not save your look. It is only set on this device for now.'
      );
  };
  const heading = (y: number, text: string) =>
    c.add(
      s.add
        .text(left, y, text, {
          fontFamily: FONT,
          fontSize: px(18),
          fontStyle: 'bold',
          color: '#ffd34d',
        })
        .setOrigin(0, 0.5)
    );
  const chip = (
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    open: boolean,
    on: () => boolean,
    pick: () => void,
    lockedNote: string
  ) => {
    const r = s.add
      .rectangle(x, y, w, h, open ? 0x3e2814 : 0x2a1c10)
      .setInteractive({ useHandCursor: true });
    const t = s.add
      .text(x, y, label, {
        fontFamily: FONT,
        fontSize: px(15),
        color: open ? '#fff3d6' : '#9c8c74',
        align: 'center',
        wordWrap: { width: w - 8 },
      })
      .setOrigin(0.5);
    r.on('pointerdown', () => {
      SFX.click();
      if (open) {
        pick();
        note.setText(loadout ? 'Saved.' : 'Preview only. Log in to save.');
      } else note.setText(lockedNote);
    });
    chips.push({ r, on });
    c.add([r, t]);
  };

  const cols = PORTRAIT ? 2 : 3,
    gap = 8,
    cw = (inner - gap * (cols - 1)) / cols,
    ch = PORTRAIT ? 60 : 50;
  heading(top + 86, 'Outfit');
  OUTFITS.forEach((o, i) => {
    const x = left + cw / 2 + (i % cols) * (cw + gap),
      y = top + 86 + 36 + Math.floor(i / cols) * (ch + gap) + ch / 2 - 10;
    const open = unlocked.has(o.id);
    chip(
      x,
      y,
      cw,
      ch,
      `${o.emoji} ${o.name}${open ? '' : '\n🔒'}`,
      open,
      () => look.outfit === o.id,
      () => {
        look.outfit = o.id;
        void commit();
      },
      `${o.name}: ${o.how}.`
    );
  });
  const rows = Math.ceil(OUTFITS.length / cols),
    y2 = top + 86 + 36 + rows * (ch + gap) + 6;
  heading(y2, 'Main duck (wears the outfit)');
  const mc = PORTRAIT ? 3 : 5,
    mw = (inner - gap * (mc - 1)) / mc,
    mh = 40;
  MAIN_DUCKS.forEach((m, i) => {
    const x = left + mw / 2 + (i % mc) * (mw + gap),
      y = y2 + 30 + Math.floor(i / mc) * (mh + gap) + mh / 2;
    chip(
      x,
      y,
      mw,
      mh,
      MAIN_LABEL[m],
      true,
      () => look.main === m,
      () => {
        look.main = m;
        void commit();
      },
      ''
    );
  });
  refresh();
  return c;
}
