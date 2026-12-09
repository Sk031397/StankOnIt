import Phaser from 'phaser';
import { W, H, FONT, MODAL, PORTRAIT, px, modal, woodButton, SFX } from './shared';
import { ROUNDS } from '../shared/balance';

/** Four short tips, each with a picture, instead of a page of rules. */
const TIPS: [icon: string, text: string][] = [
  ['🦆', 'Tap a duck card, then the grass beside the road to place it.'],
  ['🍋', 'Press Start: geese march from the gate to your lemonade stand. Stop them!'],
  ['💥', 'Tap a duck to upgrade it, give it a 🛡 shield, or 💥 blast every goose in its range.'],
  ['🏆', `Survive ${ROUNDS} rounds. Between rounds the map changes: move ducks and repair the stand.`],
];

/** How to Play: the four tips, and a button that plays the guided first game again. */
export function showHowTo(s: Phaser.Scene, playTutorial: () => void) {
  const c = modal(s, 'How to Play', '', false);
  const top = H / 2 - MODAL.h / 2 + 84,
    bottom = H / 2 + MODAL.h / 2 - 130,
    rowH = (bottom - top) / TIPS.length,
    left = W / 2 - MODAL.w / 2 + 30;
  TIPS.forEach(([icon, text], i) => {
    const y = top + rowH * i + rowH / 2;
    c.add(s.add.circle(left + 28, y, 28, 0xf2b632).setStrokeStyle(3, 0x2c1a0b));
    c.add(s.add.text(left + 28, y, icon, { fontSize: PORTRAIT ? '30px' : '28px' }).setOrigin(0.5));
    c.add(
      s.add
        .text(left + 72, y, text, { fontFamily: FONT, fontSize: px(17), color: '#fff3d6', wordWrap: { width: MODAL.w - 140 } })
        .setOrigin(0, 0.5)
    );
  });
  c.add(
    woodButton(s, W / 2, H / 2 + MODAL.h / 2 - 96, 260, 46, 'Play the tutorial', () => {
      SFX.click();
      c.destroy();
      playTutorial();
    })
  );
  return c;
}

/** "More": the secondary screens, kept off the title screen so Play stands out. */
export function showMore(s: Phaser.Scene, items: [label: string, open: () => void][]) {
  const c = modal(s, 'More', '', false);
  const top = H / 2 - MODAL.h / 2 + 110,
    gap = Math.min(80, (MODAL.h - 200) / items.length);
  items.forEach(([label, open], i) =>
    c.add(
      woodButton(s, W / 2, top + gap * i, 300, 56, label, () => {
        SFX.click();
        c.destroy();
        open();
      })
    )
  );
  return c;
}
