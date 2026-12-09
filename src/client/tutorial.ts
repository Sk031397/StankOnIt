import Phaser from 'phaser';
import { FONT, PORTRAIT, Store, px } from './shared';

/** The guided first game runs once per device; How to Play has a button to run it again. */
const DONE_KEY = 'duck_tutorial_done';
export const tutorialDone = () => Store.get<boolean>(DONE_KEY, false);
export const finishTutorial = () => Store.set(DONE_KEY, true);
export const replayTutorial = () => Store.set(DONE_KEY, false);
export type Point = { x: number; y: number };

/**
 * First-run hint: a speech bubble with a Skip link, plus a bouncing arrow above whatever the
 * player should touch next. The arrow target is a function so it can follow things that move
 * on screen (a spot on the slowly turning island, a placed duck).
 */
export class Hint {
  private box: Phaser.GameObjects.Container;
  private bg: Phaser.GameObjects.Rectangle;
  private text: Phaser.GameObjects.Text;
  private arrow: Phaser.GameObjects.Text;
  private target: (() => Point | null) | null = null;

  constructor(
    private scene: Phaser.Scene,
    at: Point,
    width: number,
    onSkip: () => void
  ) {
    this.bg = scene.add
      .rectangle(0, 0, width, 80, 0xfff3d6, 0.97)
      .setStrokeStyle(4, 0xf2b632);
    this.text = scene.add
      .text(-width / 2 + 16, 0, '', {
        fontFamily: FONT,
        fontSize: px(17),
        fontStyle: 'bold',
        color: '#3b2410',
        wordWrap: { width: width - 100 },
        lineSpacing: 3,
      })
      .setOrigin(0, 0.5);
    const skip = scene.add
      .text(width / 2 - 14, 0, 'Skip', {
        fontFamily: FONT,
        fontSize: px(15),
        fontStyle: 'bold',
        color: '#8a5a2b',
        padding: { x: 6, y: 6 },
      })
      .setOrigin(1, 0.5)
      .setInteractive({ useHandCursor: true });
    skip.on('pointerup', onSkip);
    this.box = scene.add
      .container(at.x, at.y, [this.bg, this.text, skip])
      .setDepth(40)
      .setVisible(false);
    this.arrow = scene.add
      .text(0, 0, '⬇', {
        fontFamily: FONT,
        fontSize: PORTRAIT ? '54px' : '44px',
        color: '#ffd34d',
        stroke: '#2c1a0b',
        strokeThickness: 7,
      })
      .setOrigin(0.5, 1)
      .setDepth(41)
      .setVisible(false);
  }

  /** Show a message, optionally with the arrow pointing at target(). */
  show(message: string, target: (() => Point | null) | null = null) {
    this.text.setText(message);
    this.bg.setSize(this.bg.width, Math.max(72, this.text.height + 28));
    this.box.setVisible(true).setAlpha(0);
    this.scene.tweens.add({ targets: this.box, alpha: 1, duration: 250 });
    this.target = target;
    this.arrow.setVisible(!!target);
  }

  hide() {
    this.box.setVisible(false);
    this.arrow.setVisible(false);
    this.target = null;
  }

  /** Is (x, y) on the bubble? Taps there must not reach the map. */
  contains(x: number, y: number) {
    if (!this.box.visible) return false;
    const w = this.bg.displayWidth,
      h = this.bg.displayHeight;
    return (
      Math.abs(x - this.box.x) <= w / 2 && Math.abs(y - this.box.y) <= h / 2
    );
  }

  /** Call every frame: keeps the arrow bobbing above its (possibly moving) target. */
  update(time: number) {
    if (!this.target) return;
    const p = this.target();
    if (!p) {
      this.arrow.setVisible(false);
      return;
    }
    this.arrow
      .setVisible(true)
      .setPosition(p.x, p.y - 6 - Math.abs(Math.sin(time / 220)) * 14);
  }
}
