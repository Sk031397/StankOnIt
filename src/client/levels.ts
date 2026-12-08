import Phaser from 'phaser';
import {
  W,
  H,
  PORTRAIT,
  FONT,
  MODAL,
  px,
  modal,
  woodButton,
  SFX,
} from './shared';
import { MAPS, UNLOCK_ROUND, type MapDef } from '../shared/maps';
import { bestRound, isUnlocked } from './progress';
import { WORLD_RULES } from '../shared/daily';

/**
 * Levels menu: every map with its best round, locked maps say what unlocks them.
 * Unlocked maps can be played with standard rules; those runs count on the leaderboards too.
 */
export function showLevels(
  s: Phaser.Scene,
  todays: MapDef,
  onPlay: (map: MapDef) => void
) {
  const c = modal(s, 'Levels', '', false);
  const top = H / 2 - MODAL.h / 2,
    inner = MODAL.w - 40;
  const rowH = Math.min(PORTRAIT ? 132 : 82, (MODAL.h - 170) / MAPS.length);
  const y0 = top + 86 + (MODAL.h - 170 - rowH * MAPS.length) / 2;
  const left = W / 2 - inner / 2;

  MAPS.forEach((m, i) => {
    const y = y0 + rowH * i + rowH / 2,
      open = isUnlocked(m),
      best = bestRound(m.id);
    const bg = s.add
      .rectangle(W / 2, y, inner, rowH - 10, open ? 0x3e2814 : 0x2a1c10)
      .setStrokeStyle(2, open ? 0xf2b632 : 0x5a4630);
    // little map swatch: ground colour with a stripe of road
    const sw = Math.min(54, rowH - 26);
    const swatch = s.add
      .rectangle(left + 14 + sw / 2, y, sw, sw, m.theme.grass)
      .setStrokeStyle(2, 0x2c1a0b);
    const road = s.add
      .rectangle(left + 14 + sw / 2, y, sw - 6, sw * 0.18, m.theme.road)
      .setAngle(-25);
    const tx = left + 28 + sw;
    const name = s.add
      .text(tx, y - rowH * 0.18, m.name + (m === todays ? '  · TODAY' : ''), {
        fontFamily: FONT,
        fontSize: px(20),
        fontStyle: 'bold',
        color: open ? '#ffd34d' : '#9c8c74',
      })
      .setOrigin(0, 0.5);
    const prev = MAPS[i - 1];
    const sub = open
      ? `${m.blurb} Rule: ${WORLD_RULES[m.id]?.name ?? '-'}.${best ? `  Best: round ${best}` : ''}`
      : `🔒 Reach round ${UNLOCK_ROUND} on ${prev?.name ?? 'the previous level'} to unlock.`;
    const btnW = PORTRAIT ? 110 : 96;
    const info = s.add
      .text(tx, y + rowH * 0.16, sub, {
        fontFamily: FONT,
        fontSize: px(14),
        color: open ? '#fff3d6' : '#9c8c74',
        wordWrap: { width: W / 2 + inner / 2 - btnW - 24 - tx },
      })
      .setOrigin(0, 0.5);
    c.add([bg, swatch, road, name, info]);
    if (open) {
      c.add(
        woodButton(
          s,
          W / 2 + inner / 2 - btnW / 2 - 12,
          y,
          btnW,
          PORTRAIT ? 50 : 40,
          'Play',
          () => {
            SFX.click();
            c.destroy();
            onPlay(m);
          }
        )
      );
    }
  });
  return c;
}
