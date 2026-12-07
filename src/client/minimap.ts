import Phaser from 'phaser';
import { FONT, Store, inRect, type Rect } from './shared';
import type { MapDef, Pond } from '../shared/maps';
import type { GooseKind } from '../shared/daily';

/** What the minimap draws each frame, all in map pixels (island spans about -20..820 x -20..560). */
export type MinimapState = {
  ducks: { x: number; y: number; key: string; lv: number; selected: boolean }[];
  geese: { x: number; y: number; kind: GooseKind; boss: boolean }[];
  ring: { x: number; y: number; r: number } | null; // the selected duck's range
  camAngle: number; // camera azimuth around the island (radians, map space)
  topView: boolean;
};

const DUCK_COLORS: Record<string, number> = {
  quack: 0xffd23c,
  bread: 0xd9a05b,
  frost: 0x8fe3ff,
  laser: 0xff5a4a,
};
const GOOSE_COLORS: Record<GooseKind, number> = {
  normal: 0xffffff,
  runner: 0xc9a77a,
  armored: 0x9aa4b0,
};
const ISLAND = { x: -20, y: -20, w: 840, h: 580 };
const PREF = 'duck_minimap';

/**
 * North-up overview of the whole island: path, pond, ducks, geese and where the camera looks from.
 * Tap it to collapse to a small button (remembered on this device); taps never reach the map below.
 */
export class Minimap {
  private bg: Phaser.GameObjects.Rectangle;
  private base: Phaser.GameObjects.Graphics; // static: ground, path, pond
  private live: Phaser.GameObjects.Graphics; // per frame: units, range, camera marker
  private icon: Phaser.GameObjects.Text;
  private open: boolean;
  private gate: { x: number; y: number } | undefined; // where the geese come in
  private stand: { x: number; y: number } | undefined; // the lemonade stand they are heading for

  constructor(
    scene: Phaser.Scene,
    private rect: Rect,
    private map: MapDef,
    private path: [number, number][],
    private pond: Pond
  ) {
    this.open = Store.get<boolean>(PREF, true);
    this.bg = scene.add
      .rectangle(rect.x, rect.y, rect.w, rect.h, 0x1c130a, 0.72)
      .setOrigin(0)
      .setStrokeStyle(3, 0xf2b632)
      .setDepth(15)
      .setInteractive({ useHandCursor: true });
    this.base = scene.add.graphics().setDepth(16);
    this.live = scene.add.graphics().setDepth(17);
    this.icon = scene.add
      .text(0, 0, '🗺️', { fontFamily: FONT, fontSize: '26px' })
      .setOrigin(0.5)
      .setDepth(17);
    this.bg.on('pointerup', () => {
      this.open = !this.open;
      Store.set(PREF, this.open);
      this.layout();
    });
    this.layout();
  }

  /** Screen area the minimap currently covers (open panel or collapsed button). */
  get bounds(): Rect {
    const r = this.rect;
    return this.open ? r : { x: r.x + r.w - 48, y: r.y, w: 48, h: 48 };
  }

  contains(x: number, y: number) {
    return inRect(this.bounds, x, y);
  }

  /** The next round has a new map: redraw the path and pond. */
  setMap(
    path: [number, number][],
    pond: Pond,
    gate?: { x: number; y: number },
    stand?: { x: number; y: number }
  ) {
    this.path = path;
    this.pond = pond;
    this.gate = gate;
    this.stand = stand;
    if (this.open) this.drawBase();
  }

  private layout() {
    const b = this.bounds;
    this.bg.setPosition(b.x, b.y).setSize(b.w, b.h);
    this.bg.input?.hitArea.setTo(0, 0, b.w, b.h);
    this.icon.setPosition(b.x + 24, b.y + 24).setVisible(!this.open);
    this.base.setVisible(this.open);
    this.live.setVisible(this.open);
    if (this.open) this.drawBase();
    else this.live.clear();
  }

  /** Map pixels -> minimap screen position. */
  private pt(x: number, y: number) {
    const r = this.rect,
      pad = 6;
    return {
      x: r.x + pad + ((x - ISLAND.x) / ISLAND.w) * (r.w - pad * 2),
      y: r.y + pad + ((y - ISLAND.y) / ISLAND.h) * (r.h - pad * 2),
    };
  }
  private get k() {
    return (this.rect.w - 12) / ISLAND.w;
  } // map px -> minimap px

  private drawBase() {
    const g = this.base,
      t = this.map.theme,
      k = this.k;
    g.clear();
    const a = this.pt(ISLAND.x, ISLAND.y);
    g.fillStyle(t.grass, 1).fillRect(a.x, a.y, ISLAND.w * k, ISLAND.h * k);
    const p = this.pt(this.pond.x, this.pond.y);
    g.fillStyle(t.water, 1).fillEllipse(
      p.x,
      p.y,
      this.pond.rx * 2 * k,
      this.pond.ry * 2 * k
    );
    const line = (width: number, color: number) => {
      g.lineStyle(width, color, 1).beginPath();
      this.path.forEach(([x, y], i) => {
        const q = this.pt(x, y);
        if (i) g.lineTo(q.x, q.y);
        else g.moveTo(q.x, q.y);
      });
      g.strokePath();
    };
    line(Math.max(3, 46 * k), t.edge);
    line(Math.max(2, 34 * k), t.road);
    if (this.gate) {
      const q = this.pt(this.gate.x, this.gate.y);
      g.fillStyle(0x5ed25e, 1).fillCircle(q.x, q.y, 4.5);
      g.lineStyle(1.5, 0x1d3d14, 1).strokeCircle(q.x, q.y, 4.5);
    }
    if (this.stand) {
      const q = this.pt(this.stand.x, this.stand.y);
      g.fillStyle(0xffe033, 1).fillRect(q.x - 4, q.y - 4, 8, 8);
      g.lineStyle(1.5, 0x8a5a00, 1).strokeRect(q.x - 4, q.y - 4, 8, 8);
    }
  }

  update(s: MinimapState) {
    if (!this.open) return;
    const g = this.live,
      k = this.k,
      r = this.rect;
    g.clear();
    if (s.ring) {
      const c = this.pt(s.ring.x, s.ring.y);
      g.fillStyle(0x66ff66, 0.18).fillCircle(c.x, c.y, s.ring.r * k);
      g.lineStyle(1, 0x66ff66, 0.9).strokeCircle(c.x, c.y, s.ring.r * k);
    }
    s.ducks.forEach((d) => {
      const c = this.pt(d.x, d.y),
        size = 3.5 + (d.lv - 1) * 0.8;
      g.fillStyle(DUCK_COLORS[d.key] ?? 0xffd23c, 1).fillCircle(c.x, c.y, size);
      g.lineStyle(
        d.selected ? 2 : 1,
        d.selected
          ? 0xffffff
          : d.lv >= 3
            ? 0xffc93c
            : d.lv === 2
              ? 0xd9dde3
              : 0x2c1a0b,
        1
      ).strokeCircle(c.x, c.y, size);
    });
    s.geese.forEach((e) => {
      const c = this.pt(e.x, e.y);
      if (e.boss) {
        g.fillStyle(0xffffff, 1).fillCircle(c.x, c.y, 4.5);
        g.lineStyle(2, 0xe84040, 1).strokeCircle(c.x, c.y, 4.5);
        return;
      }
      g.fillStyle(GOOSE_COLORS[e.kind], 1).fillCircle(
        c.x,
        c.y,
        e.kind === 'runner' ? 2.2 : 2.8
      );
    });
    // camera marker: a triangle on the border, on the side the camera looks from, pointing inward
    if (!s.topView) {
      const cx = r.x + r.w / 2,
        cy = r.y + r.h / 2,
        a = s.camAngle;
      const ex = Math.cos(a),
        ey = Math.sin(a);
      const f = Math.min(
        (r.w / 2 - 7) / Math.max(1e-6, Math.abs(ex)),
        (r.h / 2 - 7) / Math.max(1e-6, Math.abs(ey))
      );
      const mx = cx + ex * f,
        my = cy + ey * f,
        back = a + Math.PI,
        w = 0.55;
      g.fillStyle(0xffd34d, 1).fillTriangle(
        mx + Math.cos(back) * 7,
        my + Math.sin(back) * 7,
        mx + Math.cos(back + Math.PI - w) * 7,
        my + Math.sin(back + Math.PI - w) * 7,
        mx + Math.cos(back + Math.PI + w) * 7,
        my + Math.sin(back + Math.PI + w) * 7
      );
    }
  }
}
