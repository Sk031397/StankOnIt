import * as THREE from 'three';
import { W, H, type Rect } from './shared';
import type { MapDef, Theme } from '../shared/maps';
import type { Cosmetic } from '../shared/community';

const S = 40; // 40 map pixels = 1 world unit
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

/** A soft round glow texture for lamps, fireflies and stars. */
function glowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const cx = cv.getContext('2d')!, g = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = g; cx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export class World {
  readonly scene = new THREE.Scene();
  readonly dyn = new THREE.Group();            // ducks, geese, projectiles (cleared per run)
  readonly map: MapDef;
  private renderer: THREE.WebGLRenderer;
  private cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
  private host: HTMLElement;
  private curve: THREE.CatmullRomCurve3;
  private pathPts: THREE.Vector3[];
  readonly pathLen: number;
  private ring: THREE.Mesh;
  private anims: ((dt: number, t: number) => void)[] = [];   // per-frame scenery motion (lilies, clouds, snow...)
  private ray = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private region: Rect = { x: 0, y: 0, w: W, h: H };   // design-space area the island should fill
  private cs = { th: 0.7, ph: 1, r: 17, tTh: 0.7, tPh: 1, tR: 17, auto: true, top: false, spin: 0.06, par: 0, ly: 0 };

  constructor(host: HTMLElement, map: MapDef) {
    this.host = host;
    this.map = map;
    const T = map.theme;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.domElement.style.cssText =
      'position:absolute;left:0;top:0;width:100%;height:100%;z-index:1';
    host.appendChild(this.renderer.domElement);

    const sc = this.scene;
    sc.background = new THREE.Color(T.sky);
    sc.fog = new THREE.Fog(T.sky, T.fog[0], T.fog[1]);
    sc.add(new THREE.HemisphereLight(T.hemi[0], T.hemi[1], T.hemi[2]));
    const sun = new THREE.DirectionalLight(T.sun[0], T.sun[1]);
    sun.position.set(8, 14, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10 });
    sc.add(sun, this.dyn);

    // island + path
    sc.add(mk(new THREE.BoxGeometry(21, 1.2, 14.5), M(T.cliff), 0, -0.7, 0));
    sc.add(mk(new THREE.BoxGeometry(21, 0.2, 14.5), M(T.grass), 0, -0.1, 0));
    this.curve = new THREE.CatmullRomCurve3(map.path.map(p => w2(p[0], p[1])));
    this.pathPts = this.curve.getPoints(240);
    this.pathLen = this.curve.getLength();
    const edge = mk(new THREE.TubeGeometry(this.curve, 200, 0.72, 8), M(T.edge), 0, 0.02, 0);
    edge.scale.y = 0.06;
    const road = mk(new THREE.TubeGeometry(this.curve, 200, 0.58, 8), M(T.road), 0, 0.045, 0);
    road.scale.y = 0.06;
    sc.add(edge, road);

    this.buildScenery(T);

    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.97, 1, 64),
      new THREE.MeshBasicMaterial({ color: 0x66ff66, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.12; this.ring.visible = false;
    sc.add(this.ring);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  private buildScenery(T: Theme) {
    const sc = this.scene, m = this.map;
    const pc = w2(m.pond.x, m.pond.y), prx = m.pond.rx / S, pry = m.pond.ry / S;

    // pond (frozen in winter) with a rock ring
    const pond = mk(new THREE.CylinderGeometry(1, 1, 0.1, 40),
      M(T.water, T.ice ? { roughness: 0.08, metalness: 0.25 } : { roughness: 0.2, metalness: 0.1 }), pc.x, 0, pc.z);
    pond.scale.set(prx, 1, pry); sc.add(pond);
    if (T.lilies) {
      const lilies = [[-0.55, -0.35], [0.55, 0.65], [-0.15, 1.15]].map(([dx, dz]) => {
        const l = mk(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 14), M(0x3f9a45), pc.x + dx! * prx * 0.55, 0.08, pc.z + dz! * pry * 0.5);
        l.add(mk(new THREE.SphereGeometry(0.07, 8, 6), M(0xffffff), 0, 0.05, 0));
        sc.add(l);
        return l;
      });
      this.anims.push((_dt, t) => lilies.forEach((l, i) => { l.position.y = 0.08 + Math.sin(t / 600 + i * 2) * 0.012; }));
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.28;
      sc.add(mk(new THREE.DodecahedronGeometry(0.22 + Math.random() * 0.15), M(T.rock),
        pc.x + Math.cos(a) * (prx + 0.2), 0.1, pc.z + Math.sin(a) * (pry + 0.2)));
    }

    const tree = this.treeMaker(T);
    m.trees.forEach(([x, y, s]) => { const p = w2(x, y); tree(p.x, p.z, s); });
    m.decor.forEach(d => this.decor(d.kind, d.at, T));

    if (T.clouds !== null) {
      const clouds = [0, 1, 2].map(i => {
        const g = new THREE.Group();
        for (let k = 0; k < 4; k++)
          g.add(mk(new THREE.SphereGeometry(0.7 + Math.random() * 0.4, 10, 8),
            new THREE.MeshBasicMaterial({ color: T.clouds! }), k * 0.9, Math.random() * 0.3, 0));
        g.position.set(-14 + i * 10, 8.5 + i * 0.6, -5 + i * 3);
        sc.add(g);
        return g;
      });
      this.anims.push(dt => clouds.forEach(cl => { cl.position.x += (dt / 1000) * 0.3; if (cl.position.x > 16) cl.position.x = -16; }));
    }
    if (T.extras.includes('snow')) this.snow();
    if (T.extras.includes('stars')) this.stars();
    if (T.extras.includes('fireflies')) this.fireflies();
  }

  /** Tree builder for the map's style: pines, snowy pines or cacti. */
  private treeMaker(T: Theme) {
    const sc = this.scene;
    return (x: number, z: number, s: number) => {
      const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
      if (T.tree === 'cactus') {
        const green = M(T.leaves, { roughness: 0.7 });
        g.add(mk(new THREE.CapsuleGeometry(0.18, 0.9, 4, 10), green, 0, 0.63, 0));
        [-1, 1].forEach((side, i) => {
          const y = 0.55 + i * 0.18;
          const arm = mk(new THREE.CapsuleGeometry(0.1, 0.22, 4, 8), green, side * 0.24, y, 0);
          arm.rotation.z = Math.PI / 2; g.add(arm);
          g.add(mk(new THREE.CapsuleGeometry(0.1, 0.3, 4, 8), green, side * 0.36, y + 0.2, 0));
        });
      } else {
        g.add(mk(new THREE.CylinderGeometry(0.1, 0.14, 0.5), M(T.trunk), 0, 0.25, 0));
        [[0.55, 0.9], [0.42, 1.3], [0.3, 1.65]].forEach(([r, y]) => {
          g.add(mk(new THREE.ConeGeometry(r!, 0.7, 10), M(T.leaves), 0, y!, 0));
          if (T.tree === 'snowpine') g.add(mk(new THREE.ConeGeometry(r! * 0.62, 0.32, 10), M(0xffffff), 0, y! + 0.2, 0));
        });
      }
      sc.add(g);
    };
  }

  private decor(kind: MapDef['decor'][number]['kind'], at: [number, number] | undefined, T: Theme) {
    const sc = this.scene;
    if (kind === 'picnic' && at) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const cx = cv.getContext('2d')!;
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
        cx.fillStyle = (i + j) % 2 ? '#fff' : '#d9423e'; cx.fillRect(i * 8, j * 8, 8, 8);
      }
      const tex = new THREE.CanvasTexture(cv); tex.magFilter = THREE.NearestFilter;
      const b = w2(at[0], at[1]);
      const blanket = mk(new THREE.PlaneGeometry(1.7, 1.3), new THREE.MeshStandardMaterial({ map: tex }), b.x, 0.02, b.z);
      blanket.rotation.set(-Math.PI / 2, 0, 0.3);
      sc.add(blanket, mk(new THREE.BoxGeometry(0.5, 0.3, 0.4), M(0x7a4e2a), b.x, 0.17, b.z));
    }
    if (kind === 'snowman' && at) {
      const b = w2(at[0], at[1]), snow = M(0xffffff, { roughness: 0.9 }), g = new THREE.Group();
      g.position.copy(b);
      g.add(mk(new THREE.SphereGeometry(0.42, 16, 12), snow, 0, 0.38, 0));
      g.add(mk(new THREE.SphereGeometry(0.31, 16, 12), snow, 0, 0.98, 0));
      g.add(mk(new THREE.SphereGeometry(0.22, 14, 10), snow, 0, 1.44, 0));
      const nose = mk(new THREE.ConeGeometry(0.05, 0.25, 8), M(0xff8a1f), 0, 1.44, 0.3);
      nose.rotation.x = Math.PI / 2; g.add(nose);
      [-0.08, 0.08].forEach(x => g.add(mk(new THREE.SphereGeometry(0.03, 6, 6), M(0x111111), x, 1.52, 0.19)));
      g.add(mk(new THREE.CylinderGeometry(0.16, 0.16, 0.25, 12), M(0x222222), 0, 1.72, 0));
      g.rotation.y = 0.6;
      sc.add(g);
    }
    if (kind === 'palms') {
      // a ring of palms around the oasis
      const pc = w2(this.map.pond.x, this.map.pond.y), prx = this.map.pond.rx / S, pry = this.map.pond.ry / S;
      [0.5, 2.2, 3.6, 5.2].forEach((a, i) => {
        const g = new THREE.Group();
        g.position.set(pc.x + Math.cos(a) * (prx + 0.75), 0, pc.z + Math.sin(a) * (pry + 0.75));
        g.scale.setScalar(0.95 + (i % 2) * 0.2);
        for (let k = 0; k < 5; k++) g.add(mk(new THREE.CylinderGeometry(0.09, 0.11, 0.42, 8), M(T.trunk), k * 0.04, 0.21 + k * 0.4, 0));
        for (let k = 0; k < 6; k++) {
          const leaf = mk(new THREE.BoxGeometry(0.95, 0.04, 0.24), M(0x3f8f3a), 0, 0, 0);
          const pivot = new THREE.Group(); pivot.position.set(0.2, 2.05, 0); pivot.rotation.y = (k / 6) * Math.PI * 2;
          leaf.position.x = 0.42; leaf.rotation.z = -0.35; pivot.add(leaf); g.add(pivot);
        }
        sc.add(g);
      });
    }
    if (kind === 'lamps') {
      // lamp posts beside the path, alternating sides
      const tex = glowTexture();
      for (let i = 0; i < 8; i++) {
        const t = 0.08 + i * 0.12, p = this.curve.getPointAt(t), tg = this.curve.getTangentAt(t);
        const side = i % 2 ? 1 : -1, off = new THREE.Vector3(-tg.z, 0, tg.x).normalize().multiplyScalar(1.05 * side);
        const g = new THREE.Group(); g.position.copy(p).add(off);
        g.add(mk(new THREE.CylinderGeometry(0.04, 0.06, 1.2, 8), M(0x2b2b30, { metalness: 0.6 }), 0, 0.6, 0));
        g.add(mk(new THREE.SphereGeometry(0.11, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffe08a }), 0, 1.25, 0));
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xffd36b, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
        glow.scale.setScalar(1.3); glow.position.y = 1.25; g.add(glow);
        sc.add(g);
      }
    }
  }

  private snow() {
    // flakes stay over the island and below the camera, and use a soft round sprite instead of square points
    const n = 450, pos = new Float32Array(n * 3), top = 7;
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 22; pos[i * 3 + 1] = Math.random() * top; pos[i * 3 + 2] = (Math.random() - 0.5) * 16; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0xffffff, size: 0.12, map: glowTexture(), transparent: true, opacity: 0.95, depthWrite: false,
    }));
    this.scene.add(pts);
    this.anims.push((dt, t) => {
      for (let i = 0; i < n; i++) {
        let y = pos[i * 3 + 1]! - (dt / 1000) * (0.6 + (i % 5) * 0.08);
        if (y < 0) y += top;
        pos[i * 3 + 1] = y;
        pos[i * 3] = pos[i * 3]! + Math.sin(t / 900 + i) * 0.002;
      }
      geo.attributes.position!.needsUpdate = true;
    });
  }

  private stars() {
    const n = 500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2, ph = Math.random() * 1.2, r = 55;
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = r * Math.cos(ph) + 2; pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.35, fog: false, transparent: true, opacity: 0.85 })));
    const moon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshBasicMaterial({ color: 0xf3f0d8, fog: false }));
    moon.position.set(-22, 26, -30); this.scene.add(moon);
  }

  private fireflies() {
    const tex = glowTexture();
    const flies = Array.from({ length: 28 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: 0xd9ff7a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.scale.setScalar(0.22);
      const home = new THREE.Vector3((Math.random() - 0.5) * 19, 0.4 + Math.random() * 1.4, (Math.random() - 0.5) * 13);
      s.position.copy(home); this.scene.add(s);
      return { s, home, ph: Math.random() * 10 };
    });
    this.anims.push((_dt, t) => flies.forEach(f => {
      const k = t / 1000 + f.ph;
      f.s.position.set(f.home.x + Math.sin(k * 0.7) * 0.6, f.home.y + Math.sin(k * 1.3) * 0.25, f.home.z + Math.cos(k * 0.5) * 0.6);
      (f.s.material as THREE.SpriteMaterial).opacity = 0.35 + 0.65 * Math.max(0, Math.sin(k * 2.1));
    }));
  }

  /**
   * Spots for decorative ducks on the splash: beside the path, never on it or in the pond.
   * Returned in world coordinates.
   */
  ambientSpots(n: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < 40 && out.length < n; i++) {
      const t = 0.12 + ((i * 0.37) % 0.76), p = this.curve.getPointAt(t), tg = this.curve.getTangentAt(t);
      const v = p.clone().add(new THREE.Vector3(-tg.z, 0, tg.x).normalize().multiplyScalar((i % 2 ? 1 : -1) * 1.8));
      const mx = v.x * S + 400, my = v.z * S + 270, pd = this.map.pond;
      const inPond = ((mx - pd.x) / (pd.rx + 30)) ** 2 + ((my - pd.y) / (pd.ry + 30)) ** 2 < 1;
      if (mx < 30 || mx > 770 || my < 30 || my > 510 || inPond || this.nearPath(mx, my, 50)) continue;
      if (out.some(o => o.distanceTo(v) < 2.5)) continue;
      out.push(v);
    }
    return out;
  }

  /* ----- characters ----- */
  private ducks = new Set<THREE.Group>();
  private cosmetic: Cosmetic = 'none';

  /** Streak reward look for every duck, including ones already on the island. */
  setCosmetic(c: Cosmetic) {
    this.cosmetic = c;
    this.ducks.forEach(d => this.dress(d));
  }

  /** Party hat, crown or golden body, per the player's best daily streak. */
  private dress(g: THREE.Group) {
    const old = g.getObjectByName('cosmetic');
    if (old) g.remove(old);
    const body = g.userData.body as THREE.Mesh[] | undefined;
    const gold = this.cosmetic === 'gold';
    body?.forEach(m => {
      const mat = m.material as THREE.MeshStandardMaterial;
      g.userData.baseColor ??= mat.color.getHex();
      mat.color.setHex(gold ? 0xffc93c : g.userData.baseColor);
      mat.metalness = gold ? 0.75 : 0; mat.roughness = gold ? 0.3 : 0.8;
    });
    if (g.userData.kind === 'bread') return;
    if (this.cosmetic === 'party' || this.cosmetic === 'gold') {
      const hat = mk(new THREE.ConeGeometry(0.13, 0.32, 14), M(gold ? 0xffffff : 0xff5fa2), 0, 1.16, 0.26);
      hat.add(mk(new THREE.SphereGeometry(0.05, 8, 6), M(0xffe14d), 0, 0.17, 0));
      hat.name = 'cosmetic'; g.add(hat);
    } else if (this.cosmetic === 'crown') {
      const crown = new THREE.Group(); crown.name = 'cosmetic'; crown.position.set(0, 1.04, 0.28);
      const goldMat = M(0xffc93c, { metalness: 0.8, roughness: 0.25 });
      crown.add(mk(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 16, 1, true), goldMat, 0, 0, 0));
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        crown.add(mk(new THREE.ConeGeometry(0.035, 0.1, 6), goldMat, Math.cos(a) * 0.13, 0.08, Math.sin(a) * 0.13));
      }
      g.add(crown);
    }
  }

  makeDuck(k: string) {
    const g = new THREE.Group(), c = k === 'frost' ? 0xbfe8ff : 0xffd23c;
    const body = mk(new THREE.SphereGeometry(0.38, 16, 12), M(c), 0, 0.4, 0);
    body.scale.set(1, 0.85, 1.25); g.add(body);
    const head = mk(new THREE.SphereGeometry(0.22, 14, 10), M(c), 0, 0.82, 0.28);
    g.add(head);
    g.userData.body = [body, head];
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
    g.userData.kind = k;
    this.ducks.add(g);
    this.dress(g);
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
  remove(o: THREE.Object3D) { this.dyn.remove(o); this.ducks.delete(o as THREE.Group); }
  clearDynamic() { this.dyn.clear(); this.ducks.clear(); }

  /* ----- path helpers (t is 0..1 along the path) ----- */
  /** The path as map-pixel points, for 2D overviews like the minimap. */
  pathMap(): [number, number][] { return this.pathPts.map(p => [p.x * S + 400, p.z * S + 270]); }
  /** Where the camera sits around the island, as an angle in map space (0 = east, PI/2 = south). */
  cameraAngle() { return Math.atan2(this.cam.position.z, this.cam.position.x); }
  get topView() { return this.cs.top; }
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
  /** A world point's position in Phaser design coordinates (inverse of pick), e.g. to point a hint at it. */
  toScreen(v: THREE.Vector3) {
    const hw = this.host.clientWidth, hh = this.host.clientHeight, k = Math.min(hw / W, hh / H);
    const p = v.clone().project(this.cam);
    const sx = ((p.x + 1) / 2) * hw, sy = ((1 - p.y) / 2) * hh;
    return { x: (sx - (hw - W * k) / 2) / k, y: (sy - (hh - H * k) / 2) / k };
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
    this.anims.forEach(a => a(dt, t));
    this.renderer.render(this.scene, this.cam);
  }
}
