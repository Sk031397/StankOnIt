import * as THREE from 'three';
import { W, H, type Rect } from './shared';

const S = 40; // 40 map pixels = 1 world unit
const PTS: [number, number][] = [
  [-20, 120], [150, 120], [210, 210], [120, 330], [260, 420], [340, 300],
  [310, 150], [430, 100], [570, 150], [650, 250], [560, 340], [620, 430], [820, 420],
];
export const PROJECTILE_COLORS: Record<string, number> = {
  quack: 0xfff0a0, bread: 0xd9a05b, frost: 0x8fe3ff, laser: 0xff4040,
};

const M = (c: number, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
const mk = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true;
  return o;
};
export const w2 = (x: number, y: number) => new THREE.Vector3((x - 400) / S, 0, (y - 270) / S);

export class World {
  readonly scene = new THREE.Scene();
  readonly dyn = new THREE.Group();            // ducks, geese, projectiles (cleared per run)
  private renderer: THREE.WebGLRenderer;
  private cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
  private host: HTMLElement;
  private curve: THREE.CatmullRomCurve3;
  private pathPts: THREE.Vector3[];
  readonly pathLen: number;
  private ring: THREE.Mesh;
  private lilies: THREE.Mesh[] = [];
  private clouds: THREE.Group[] = [];
  private ray = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private region: Rect = { x: 0, y: 0, w: W, h: H };   // design-space area the island should fill
  private cs = { th: 0.7, ph: 1, r: 17, tTh: 0.7, tPh: 1, tR: 17, auto: true, top: false, spin: 0.06, par: 0, ly: 0 };

  constructor(host: HTMLElement) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.domElement.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;z-index:1';
    host.appendChild(this.renderer.domElement);

    const sc = this.scene;
    sc.background = new THREE.Color(0x9fd8ff);
    sc.fog = new THREE.Fog(0x9fd8ff, 32, 70);
    sc.add(new THREE.HemisphereLight(0xffffff, 0x6a9a50, 0.85));
    const sun = new THREE.DirectionalLight(0xfff2cc, 0.9);
    sun.position.set(8, 14, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10 });
    sc.add(sun, this.dyn);

    // island + path
    sc.add(mk(new THREE.BoxGeometry(21, 1.2, 14.5), M(0x6b4a2b), 0, -0.7, 0));
    sc.add(mk(new THREE.BoxGeometry(21, 0.2, 14.5), M(0x6cbf4b), 0, -0.1, 0));
    this.curve = new THREE.CatmullRomCurve3(PTS.map(p => w2(p[0], p[1])));
    this.pathPts = this.curve.getPoints(240);
    this.pathLen = this.curve.getLength();
    const edge = mk(new THREE.TubeGeometry(this.curve, 200, 0.72, 8), M(0xb98a4a), 0, 0.02, 0);
    edge.scale.y = 0.06;
    const road = mk(new THREE.TubeGeometry(this.curve, 200, 0.58, 8), M(0xe3b777), 0, 0.045, 0);
    road.scale.y = 0.06;
    sc.add(edge, road);

    this.buildScenery();

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0x66ff66, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.12; this.ring.visible = false;
    sc.add(this.ring);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private buildScenery() {
    const sc = this.scene;
    const pond = mk(new THREE.CylinderGeometry(1, 1, 0.1, 40), M(0x4aa3e0, { roughness: 0.2, metalness: 0.1 }), 1.75, 0, -0.25);
    pond.scale.set(1.9, 1, 2.1); sc.add(pond);
    [[1.2, -0.6], [2.3, 0.4], [1.6, 0.9]].forEach(p => {
      const l = mk(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 14), M(0x3f9a45), p[0], 0.08, p[1]);
      l.add(mk(new THREE.SphereGeometry(0.07, 8, 6), M(0xffffff), 0, 0.05, 0));
      sc.add(l); this.lilies.push(l);
    });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.28;
      sc.add(mk(new THREE.DodecahedronGeometry(0.22 + Math.random() * 0.15), M(0x8a8f98),
        1.75 + Math.cos(a) * 2.1, 0.1, -0.25 + Math.sin(a) * 2.3));
    }
    const tree = (x: number, z: number, s: number) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
      g.add(mk(new THREE.CylinderGeometry(0.1, 0.14, 0.5), M(0x7a4e2a), 0, 0.25, 0));
      [[0.55, 0.9], [0.42, 1.3], [0.3, 1.65]].forEach(a =>
        g.add(mk(new THREE.ConeGeometry(a[0], 0.7, 10), M(0x2f8a3a), 0, a[1], 0)));
      sc.add(g);
    };
    ([[60, 60, 1.2], [40, 400, 1.1], [700, 60, 1.3], [740, 300, 1.1], [100, 500, 1],
      [480, 505, 1.1], [770, 130, 0.9], [20, 250, 1], [400, 40, 0.9], [790, 500, 1]] as number[][])
      .forEach(t => { const p = w2(t[0]!, t[1]!); tree(p.x, p.z, t[2]!); });

    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const cx = cv.getContext('2d')!;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      cx.fillStyle = (i + j) % 2 ? '#fff' : '#d9423e'; cx.fillRect(i * 8, j * 8, 8, 8);
    }
    const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter;
    const b = w2(120, 450);
    const blanket = mk(new THREE.PlaneGeometry(1.7, 1.3), new THREE.MeshStandardMaterial({ map: tex }), b.x, 0.02, b.z);
    blanket.rotation.set(-Math.PI / 2, 0, 0.3);
    sc.add(blanket, mk(new THREE.BoxGeometry(0.5, 0.3, 0.4), M(0x7a4e2a), b.x, 0.17, b.z));

    for (let i = 0; i < 3; i++) {
      const g = new THREE.Group();
      for (let k = 0; k < 4; k++)
        g.add(mk(new THREE.SphereGeometry(0.7 + Math.random() * 0.4, 10, 8),
          new THREE.MeshBasicMaterial({ color: 0xffffff }), k * 0.9, Math.random() * 0.3, 0));
      g.position.set(-14 + i * 10, 8.5 + i * 0.6, -5 + i * 3);
      sc.add(g); this.clouds.push(g);
    }
  }

  /* ----- characters ----- */
  makeDuck(k: string) {
    const g = new THREE.Group(), c = k === 'frost' ? 0xbfe8ff : 0xffd23c;
    const body = mk(new THREE.SphereGeometry(0.38, 16, 12), M(c), 0, 0.4, 0);
    body.scale.set(1, 0.85, 1.25); g.add(body);
    g.add(mk(new THREE.SphereGeometry(0.22, 14, 10), M(c), 0, 0.82, 0.28));
    g.add(mk(new THREE.BoxGeometry(0.2, 0.07, 0.16), M(0xff8a1f), 0, 0.78, 0.5));
    [-0.09, 0.09].forEach(x => g.add(mk(new THREE.SphereGeometry(0.035, 6, 6), M(0x111111), x, 0.88, 0.45)));
    if (k === 'bread') {
      g.add(mk(new THREE.CylinderGeometry(0.15, 0.17, 0.22, 12), M(0xffffff), 0, 1.12, 0.28));
      g.add(mk(new THREE.SphereGeometry(0.2, 10, 8), M(0xffffff), 0, 1.28, 0.28));
    }
    if (k === 'frost') {
      const t = mk(new THREE.TorusGeometry(0.2, 0.06, 6, 14), M(0x4aa3e0), 0, 0.66, 0.26);
      t.rotation.x = Math.PI / 2; g.add(t);
    }
    if (k === 'laser') g.add(mk(new THREE.BoxGeometry(0.36, 0.08, 0.05), M(0x111111), 0, 0.88, 0.5));
    return g;
  }

  /** Goose model. Runners are small and brown; armored geese are steel grey with a helmet. */
  makeGoose(kind: 'normal' | 'runner' | 'armored' = 'normal') {
    const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    const c = kind === 'runner' ? 0xb59a78 : kind === 'armored' ? 0x8f98a3 : 0xffffff;
    const mat = kind === 'armored' ? M(c, { metalness: 0.6, roughness: 0.35 }) : M(c);
    const b = mk(new THREE.SphereGeometry(0.34, 14, 10), mat, 0, 0.5, 0);
    b.scale.set(1, 0.9, 1.3); inner.add(b);
    inner.add(mk(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 8), mat, 0, 0.9, 0.3));
    inner.add(mk(new THREE.SphereGeometry(0.13, 10, 8), mat, 0, 1.18, 0.34));
    inner.add(mk(new THREE.BoxGeometry(0.1, 0.05, 0.14), M(0xff8a1f), 0, 1.15, 0.5));
    if (kind === 'armored') {
      inner.add(mk(new THREE.CylinderGeometry(0.15, 0.17, 0.1, 12), M(0x3d434b, { metalness: 0.7, roughness: 0.3 }), 0, 1.3, 0.34));
    }
    if (kind === 'runner') {
      [-0.16, 0.16].forEach(x => inner.add(mk(new THREE.BoxGeometry(0.04, 0.04, 0.28), M(0xffffff), x, 0.52, -0.42)));  // speed streaks
    }
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x222222 }));
    bg.scale.set(0.7, 0.09, 1); bg.position.y = 1.55; g.add(bg);
    const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xe84040 }));
    fg.scale.set(0.66, 0.06, 1); fg.position.y = 1.55; g.add(fg);
    return { group: g, inner, bar: fg };
  }

  /** Level badge on a placed duck: none at Lv 1, a silver ring at Lv 2, gold at Lv 3. */
  setDuckLevel(duck: THREE.Group, lv: number) {
    const old = duck.getObjectByName('badge');
    if (old) duck.remove(old);
    if (lv < 2) return;
    const ring = mk(new THREE.TorusGeometry(0.48, 0.05, 8, 28),
      M(lv >= 3 ? 0xffc93c : 0xd9dde3, { metalness: 0.8, roughness: 0.25 }), 0, 0.05, 0);
    ring.rotation.x = Math.PI / 2; ring.name = 'badge';
    duck.add(ring);
  }

  addDuck(key: string, wx: number, wz: number) {
    const m = this.makeDuck(key);
    m.position.set(wx, 0, wz); m.scale.setScalar(0.01); this.dyn.add(m);
    return m;
  }
  addProjectile(color: number, size: number, from: THREE.Vector3) {
    const m = mk(new THREE.SphereGeometry(size, 8, 8), new THREE.MeshBasicMaterial({ color }));
    m.position.set(from.x, 0.9, from.z); this.dyn.add(m);
    return m;
  }
  remove(o: THREE.Object3D) { this.dyn.remove(o); }
  clearDynamic() { this.dyn.clear(); }

  /* ----- path helpers (t is 0..1 along the path) ----- */
  pointAt(t: number) { return this.curve.getPointAt(Math.min(t, 1)); }
  tangentAt(t: number) { return this.curve.getTangentAt(Math.min(t, 1)); }
  nearPath(x: number, y: number, d: number) {
    const p = w2(x, y);
    return this.pathPts.some(q => Math.hypot(q.x - p.x, q.z - p.z) < d / S);
  }

  /* ----- picking & range ring ----- */
  pick(px: number, py: number) {
    const hw = this.host.clientWidth, hh = this.host.clientHeight, k = Math.min(hw / W, hh / H);   // Phaser FIT letterbox
    const sx = (hw - W * k) / 2 + px * k, sy = (hh - H * k) / 2 + py * k;
    this.ray.setFromCamera(new THREE.Vector2((sx / hw) * 2 - 1, -((sy / hh) * 2 - 1)), this.cam);
    const v = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.ground, v) ? { x: v.x * S + 400, y: v.z * S + 270, v } : null;
  }
  showRing(v: THREE.Vector3, radiusPx: number, ok: boolean) {
    this.ring.visible = true; this.ring.position.set(v.x, 0.12, v.z);
    this.ring.scale.setScalar(radiusPx / S);
    (this.ring.material as THREE.MeshBasicMaterial).color.set(ok ? 0x66ff66 : 0xff5555);
  }
  hideRing() { this.ring.visible = false; }

  /* ----- camera ----- */
  orbit(dx: number, dy: number) {
    const c = this.cs; c.auto = false;
    if (c.top) return;
    c.tTh -= dx * 0.006; c.tPh = THREE.MathUtils.clamp(c.tPh - dy * 0.005, 0.15, 1.35);
  }
  zoom(d: number) { this.cs.tR = THREE.MathUtils.clamp(this.cs.tR + d * 0.01, 8, 26); }
  stopAuto() { this.cs.auto = false; }

  /** Cinematic camera for the splash screen. snap=true jumps there instead of easing. */
  cinematic(o: { spin?: number; r?: number; ph?: number; ly?: number; snap?: boolean }) {
    const c = this.cs;
    if (o.spin !== undefined) c.spin = o.spin;
    if (o.r !== undefined) { c.tR = o.r; if (o.snap) c.r = o.r; }
    if (o.ph !== undefined) { c.tPh = o.ph; if (o.snap) c.ph = o.ph; }
    if (o.ly !== undefined) c.ly = o.ly;
  }
  /** -0.5..0.5 horizontal mouse position, nudges the camera angle. */
  setParallax(v: number) { this.cs.par = v; }
  toggleTop() {
    const c = this.cs; c.top = !c.top; c.auto = false;
    if (c.top) { c.tPh = 0.06; c.tTh = 0; c.tR = 19; } else { c.tPh = 1; c.tTh = 0.7; c.tR = 17; }
    return c.top;
  }

  /** Frame the island inside this part of the Phaser layout (e.g. the map, not the HUD panel). */
  setRegion(r: Rect) { this.region = r; this.resize(); }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    // where the region lands on screen, matching Phaser's FIT scaling and centring
    const k = Math.min(w / W, h / H), r = this.region;
    const rx = (w - W * k) / 2 + r.x * k, ry = (h - H * k) / 2 + r.y * k, rw = r.w * k, rh = r.h * k;
    // Field of view: 40 deg tall for an 800x540 region; widen it for narrower regions so the island still fits
    const t = Math.tan(THREE.MathUtils.degToRad(20)) * Math.max(1, (800 / 540) / (rw / rh)) * (h / rh);
    this.cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t));
    this.cam.aspect = w / h;
    this.cam.setViewOffset(w, h, w / 2 - (rx + rw / 2), h / 2 - (ry + rh / 2), w, h);   // centre the island in the region
    this.cam.updateProjectionMatrix();
  }

  render(dt: number, t: number) {
    const c = this.cs, k = Math.min(1, (dt / 1000) * 6);
    if (c.auto && !c.top) c.tTh += (dt / 1000) * c.spin;
    c.th += (c.tTh - c.th) * k; c.ph += (c.tPh - c.ph) * k; c.r += (c.tR - c.r) * k;
    const th = c.th + c.par * 0.35, ph = c.ph + Math.sin(t / 3000) * (c.auto ? 0.02 : 0);
    this.cam.position.set(c.r * Math.sin(ph) * Math.sin(th), c.r * Math.cos(ph), c.r * Math.sin(ph) * Math.cos(th));
    this.cam.lookAt(0, c.ly, 0);
    this.lilies.forEach((l, i) => { l.position.y = 0.08 + Math.sin(t / 600 + i * 2) * 0.012; });
    this.clouds.forEach(cl => { cl.position.x += (dt / 1000) * 0.3; if (cl.position.x > 16) cl.position.x = -16; });
    this.renderer.render(this.scene, this.cam);
  }
}
