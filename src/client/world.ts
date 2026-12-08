import * as THREE from 'three';
import { W, H, type Rect } from './shared';
import { GATE_T, STAND_T, type Layout, type MapDef, type Theme } from '../shared/maps';
import type { Cosmetic, MainDuck } from '../shared/community';
import { POWER, type PowerUp } from '../shared/balance';

const S = 40; // 40 map pixels = 1 world unit
export const PROJECTILE_COLORS: Record<string, number> = {
  quack: 0xfff0a0,
  bread: 0xd9a05b,
  frost: 0x8fe3ff,
  laser: 0xff4040,
};

const M = (c: number, o: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o });
const mk = (
  g: THREE.BufferGeometry,
  m: THREE.Material,
  x = 0,
  y = 0,
  z = 0
) => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
};
export const w2 = (x: number, y: number) =>
  new THREE.Vector3((x - 400) / S, 0, (y - 270) / S);

/** A soft round glow texture for lamps, fireflies and stars. */
function glowTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const cx = cv.getContext('2d')!,
    g = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  cx.fillStyle = g;
  cx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(cv);
}

export class World {
  readonly scene = new THREE.Scene();
  readonly dyn = new THREE.Group(); // ducks, geese, projectiles (cleared per run)
  readonly map: MapDef;
  private renderer: THREE.WebGLRenderer;
  private cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 100);
  private host: HTMLElement;
  private curve!: THREE.CatmullRomCurve3;
  private pathPts: THREE.Vector3[] = [];
  pathLen = 0;
  private layout!: Layout; // this round's map
  private layoutIndex = 0;
  private stage = new THREE.Group(); // everything that belongs to the current round's map (rebuilt by setLayout)
  private ring: THREE.Mesh;
  private anims: ((dt: number, t: number) => void)[] = []; // per-frame scenery motion (lilies, clouds, snow...)
  private ray = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private region: Rect = { x: 0, y: 0, w: W, h: H }; // design-space area the island should fill
  private cs = {
    th: 0.7,
    ph: 1,
    r: 17,
    tTh: 0.7,
    tPh: 1,
    tR: 17,
    auto: true,
    top: false,
    spin: 0.06,
    par: 0,
    ly: 0,
  };

  /** Text on the lemonade stand's sign (set once: the subreddit's name, or what its moderators chose). */
  private standText: string;

  constructor(host: HTMLElement, map: MapDef, standText = 'LEMONADE') {
    this.standText = standText;
    this.host = host;
    this.map = map;
    const T = map.theme;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    // The 3D scene is not kept inside the pinned box: it covers the whole frame and a quarter of its height more below,
    // so when the frame grows (toolbars sliding away) the new space shows more of the world instead of a flat strip.
    // The island itself stays put: its position comes from the pinned box (see screen()), not from the canvas size.
    this.renderer.domElement.id = 'world';
    document.body.appendChild(this.renderer.domElement);

    const sc = this.scene;
    sc.background = new THREE.Color(T.sky);
    document.body.style.background = '#' + T.sky.toString(16).padStart(6, '0'); // any strip beside the game box matches the sky
    sc.fog = new THREE.Fog(T.sky, T.fog[0], T.fog[1]);
    sc.add(new THREE.HemisphereLight(T.hemi[0], T.hemi[1], T.hemi[2]));
    const sun = new THREE.DirectionalLight(T.sun[0], T.sun[1]);
    sun.position.set(8, 14, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -14,
      right: 14,
      top: 10,
      bottom: -10,
    });
    sc.add(sun, this.dyn);

    sc.add(this.stage);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.97, 1, 64),
      new THREE.MeshBasicMaterial({
        color: 0x66ff66,
        transparent: true,
        opacity: 0.8,
        side: THREE.DoubleSide,
      })
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.12;
    this.ring.visible = false;
    sc.add(this.ring);
    this.setLayout(0);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** How many round maps this world has, and which one is showing. */
  get layoutCount() {
    return this.map.layouts.length;
  }
  get layoutNow() {
    return this.layoutIndex;
  }
  get pond() {
    return this.layout.pond;
  }

  /**
   * Rebuild the island for another round's map: ground, road, pond, trees, decoration and the
   * lemonade stand. The sky, lights, camera and the ducks and geese in `dyn` stay as they are.
   */
  setLayout(index: number) {
    const T = this.map.theme,
      layouts = this.map.layouts;
    this.layoutIndex = Math.max(0, Math.min(layouts.length - 1, index));
    this.layout = layouts[this.layoutIndex]!;
    this.stage.traverse((o) => {
      // free the old map's GPU memory
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const mat = mesh.material as
        THREE.Material | THREE.Material[] | undefined;
      (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
    });
    this.stage.clear();
    this.anims = [];
    const sc = this.stage;

    sc.add(mk(new THREE.BoxGeometry(21, 1.2, 14.5), M(T.cliff), 0, -0.7, 0));
    sc.add(mk(new THREE.BoxGeometry(21, 0.2, 14.5), M(T.grass), 0, -0.1, 0));
    this.curve = new THREE.CatmullRomCurve3(
      this.layout.path.map((p) => w2(p[0], p[1]))
    );
    this.pathPts = this.curve.getPoints(240);
    this.pathLen = this.curve.getLength();
    // the road stops at the lemonade stand: build it from the part of the path the geese actually walk
    const walked = this.curve.getSpacedPoints(400).slice(0, Math.round(400 * STAND_T) + 3);
    const roadCurve = new THREE.CatmullRomCurve3(walked);
    const edge = mk(new THREE.TubeGeometry(roadCurve, 200, 0.72, 8), M(T.edge), 0, 0.02, 0);
    edge.scale.y = 0.06;
    const road = mk(new THREE.TubeGeometry(roadCurve, 200, 0.58, 8), M(T.road), 0, 0.045, 0);
    road.scale.y = 0.06;
    sc.add(edge, road);

    this.buildScenery(T);
    this.buildStand();
    this.buildGate();
  }
  private buildScenery(T: Theme) {
    const sc = this.stage,
      m = this.layout;
    const pc = w2(m.pond.x, m.pond.y),
      prx = m.pond.rx / S,
      pry = m.pond.ry / S;

    // pond (frozen in winter) with a rock ring
    const pond = mk(
      new THREE.CylinderGeometry(1, 1, 0.1, 40),
      M(
        T.water,
        T.ice
          ? { roughness: 0.08, metalness: 0.25 }
          : { roughness: 0.2, metalness: 0.1 }
      ),
      pc.x,
      0,
      pc.z
    );
    pond.scale.set(prx, 1, pry);
    sc.add(pond);
    if (T.lilies) {
      const lilies = [
        [-0.55, -0.35],
        [0.55, 0.65],
        [-0.15, 1.15],
      ].map(([dx, dz]) => {
        const l = mk(
          new THREE.CylinderGeometry(0.24, 0.24, 0.03, 14),
          M(0x3f9a45),
          pc.x + dx! * prx * 0.55,
          0.08,
          pc.z + dz! * pry * 0.5
        );
        l.add(
          mk(new THREE.SphereGeometry(0.07, 8, 6), M(0xffffff), 0, 0.05, 0)
        );
        sc.add(l);
        return l;
      });
      this.anims.push((_dt, t) =>
        lilies.forEach((l, i) => {
          l.position.y = 0.08 + Math.sin(t / 600 + i * 2) * 0.012;
        })
      );
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.28;
      sc.add(
        mk(
          new THREE.DodecahedronGeometry(0.22 + Math.random() * 0.15),
          M(T.rock),
          pc.x + Math.cos(a) * (prx + 0.2),
          0.1,
          pc.z + Math.sin(a) * (pry + 0.2)
        )
      );
    }

    const tree = this.treeMaker(T);
    m.trees.forEach(([x, y, s]) => {
      const p = w2(x, y);
      tree(p.x, p.z, s);
    });
    m.decor.forEach((d) => this.decor(d.kind, d.at, T));

    if (T.clouds !== null) {
      const clouds = [0, 1, 2].map((i) => {
        const g = new THREE.Group();
        for (let k = 0; k < 4; k++)
          g.add(
            mk(
              new THREE.SphereGeometry(0.7 + Math.random() * 0.4, 10, 8),
              new THREE.MeshBasicMaterial({ color: T.clouds! }),
              k * 0.9,
              Math.random() * 0.3,
              0
            )
          );
        g.position.set(-14 + i * 10, 8.5 + i * 0.6, -5 + i * 3);
        sc.add(g);
        return g;
      });
      this.anims.push((dt) =>
        clouds.forEach((cl) => {
          cl.position.x += (dt / 1000) * 0.3;
          if (cl.position.x > 16) cl.position.x = -16;
        })
      );
    }
    if (T.extras.includes('snow')) this.snow();
    if (T.extras.includes('stars')) this.stars();
    if (T.extras.includes('fireflies')) this.fireflies();
  }

  /** Tree builder for the map's style: pines, snowy pines or cacti. */
  private treeMaker(T: Theme) {
    const sc = this.stage;
    return (x: number, z: number, s: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.scale.setScalar(s);
      if (T.tree === 'cactus') {
        const green = M(T.leaves, { roughness: 0.7 });
        g.add(
          mk(new THREE.CapsuleGeometry(0.18, 0.9, 4, 10), green, 0, 0.63, 0)
        );
        [-1, 1].forEach((side, i) => {
          const y = 0.55 + i * 0.18;
          const arm = mk(
            new THREE.CapsuleGeometry(0.1, 0.22, 4, 8),
            green,
            side * 0.24,
            y,
            0
          );
          arm.rotation.z = Math.PI / 2;
          g.add(arm);
          g.add(
            mk(
              new THREE.CapsuleGeometry(0.1, 0.3, 4, 8),
              green,
              side * 0.36,
              y + 0.2,
              0
            )
          );
        });
      } else {
        g.add(
          mk(new THREE.CylinderGeometry(0.1, 0.14, 0.5), M(T.trunk), 0, 0.25, 0)
        );
        [
          [0.55, 0.9],
          [0.42, 1.3],
          [0.3, 1.65],
        ].forEach(([r, y]) => {
          g.add(mk(new THREE.ConeGeometry(r!, 0.7, 10), M(T.leaves), 0, y!, 0));
          if (T.tree === 'snowpine')
            g.add(
              mk(
                new THREE.ConeGeometry(r! * 0.62, 0.32, 10),
                M(0xffffff),
                0,
                y! + 0.2,
                0
              )
            );
        });
      }
      sc.add(g);
    };
  }

  private decor(
    kind: Layout['decor'][number]['kind'],
    at: [number, number] | undefined,
    T: Theme
  ) {
    const sc = this.stage;
    if (kind === 'picnic' && at) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const cx = cv.getContext('2d')!;
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) {
          cx.fillStyle = (i + j) % 2 ? '#fff' : '#d9423e';
          cx.fillRect(i * 8, j * 8, 8, 8);
        }
      const tex = new THREE.CanvasTexture(cv);
      tex.magFilter = THREE.NearestFilter;
      const b = w2(at[0], at[1]);
      const blanket = mk(
        new THREE.PlaneGeometry(1.7, 1.3),
        new THREE.MeshStandardMaterial({ map: tex }),
        b.x,
        0.02,
        b.z
      );
      blanket.rotation.set(-Math.PI / 2, 0, 0.3);
      sc.add(
        blanket,
        mk(new THREE.BoxGeometry(0.5, 0.3, 0.4), M(0x7a4e2a), b.x, 0.17, b.z)
      );
    }
    if (kind === 'snowman' && at) {
      const b = w2(at[0], at[1]),
        snow = M(0xffffff, { roughness: 0.9 }),
        g = new THREE.Group();
      g.position.copy(b);
      g.add(mk(new THREE.SphereGeometry(0.42, 16, 12), snow, 0, 0.38, 0));
      g.add(mk(new THREE.SphereGeometry(0.31, 16, 12), snow, 0, 0.98, 0));
      g.add(mk(new THREE.SphereGeometry(0.22, 14, 10), snow, 0, 1.44, 0));
      const nose = mk(
        new THREE.ConeGeometry(0.05, 0.25, 8),
        M(0xff8a1f),
        0,
        1.44,
        0.3
      );
      nose.rotation.x = Math.PI / 2;
      g.add(nose);
      [-0.08, 0.08].forEach((x) =>
        g.add(
          mk(new THREE.SphereGeometry(0.03, 6, 6), M(0x111111), x, 1.52, 0.19)
        )
      );
      g.add(
        mk(
          new THREE.CylinderGeometry(0.16, 0.16, 0.25, 12),
          M(0x222222),
          0,
          1.72,
          0
        )
      );
      g.rotation.y = 0.6;
      sc.add(g);
    }
    if (kind === 'palms') {
      // a ring of palms around the oasis
      const pc = w2(this.layout.pond.x, this.layout.pond.y),
        prx = this.layout.pond.rx / S,
        pry = this.layout.pond.ry / S;
      [0.5, 2.2, 3.6, 5.2].forEach((a, i) => {
        const g = new THREE.Group();
        g.position.set(
          pc.x + Math.cos(a) * (prx + 0.75),
          0,
          pc.z + Math.sin(a) * (pry + 0.75)
        );
        g.scale.setScalar(0.95 + (i % 2) * 0.2);
        for (let k = 0; k < 5; k++)
          g.add(
            mk(
              new THREE.CylinderGeometry(0.09, 0.11, 0.42, 8),
              M(T.trunk),
              k * 0.04,
              0.21 + k * 0.4,
              0
            )
          );
        for (let k = 0; k < 6; k++) {
          const leaf = mk(
            new THREE.BoxGeometry(0.95, 0.04, 0.24),
            M(0x3f8f3a),
            0,
            0,
            0
          );
          const pivot = new THREE.Group();
          pivot.position.set(0.2, 2.05, 0);
          pivot.rotation.y = (k / 6) * Math.PI * 2;
          leaf.position.x = 0.42;
          leaf.rotation.z = -0.35;
          pivot.add(leaf);
          g.add(pivot);
        }
        sc.add(g);
      });
    }
    if (kind === 'lamps') {
      // lamp posts beside the path, alternating sides
      const tex = glowTexture();
      for (let i = 0; i < 8; i++) {
        const t = 0.08 + i * 0.12,
          p = this.curve.getPointAt(t),
          tg = this.curve.getTangentAt(t);
        const side = i % 2 ? 1 : -1,
          off = new THREE.Vector3(-tg.z, 0, tg.x)
            .normalize()
            .multiplyScalar(1.05 * side);
        const g = new THREE.Group();
        g.position.copy(p).add(off);
        g.add(
          mk(
            new THREE.CylinderGeometry(0.04, 0.06, 1.2, 8),
            M(0x2b2b30, { metalness: 0.6 }),
            0,
            0.6,
            0
          )
        );
        g.add(
          mk(
            new THREE.SphereGeometry(0.11, 12, 10),
            new THREE.MeshBasicMaterial({ color: 0xffe08a }),
            0,
            1.25,
            0
          )
        );
        const glow = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: tex,
            color: 0xffd36b,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
          })
        );
        glow.scale.setScalar(1.3);
        glow.position.y = 1.25;
        g.add(glow);
        sc.add(g);
      }
    }
  }

  private snow() {
    // flakes stay over the island and below the camera, and use a soft round sprite instead of square points
    const n = 450,
      pos = new Float32Array(n * 3),
      top = 7;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 22;
      pos[i * 3 + 1] = Math.random() * top;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 16;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.12,
        map: glowTexture(),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );
    this.stage.add(pts);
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
    const n = 500,
      pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const th = Math.random() * Math.PI * 2,
        ph = Math.random() * 1.2,
        r = 55;
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.cos(ph) + 2;
      pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.stage.add(
      new THREE.Points(
        geo,
        new THREE.PointsMaterial({
          color: 0xffffff,
          size: 0.35,
          fog: false,
          transparent: true,
          opacity: 0.85,
        })
      )
    );
    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 24, 16),
      new THREE.MeshBasicMaterial({ color: 0xf3f0d8, fog: false })
    );
    moon.position.set(-22, 26, -30);
    this.stage.add(moon);
  }

  private fireflies() {
    const tex = glowTexture();
    const flies = Array.from({ length: 28 }, () => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: tex,
          color: 0xd9ff7a,
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      s.scale.setScalar(0.22);
      const home = new THREE.Vector3(
        (Math.random() - 0.5) * 19,
        0.4 + Math.random() * 1.4,
        (Math.random() - 0.5) * 13
      );
      s.position.copy(home);
      this.stage.add(s);
      return { s, home, ph: Math.random() * 10 };
    });
    this.anims.push((_dt, t) =>
      flies.forEach((f) => {
        const k = t / 1000 + f.ph;
        f.s.position.set(
          f.home.x + Math.sin(k * 0.7) * 0.6,
          f.home.y + Math.sin(k * 1.3) * 0.25,
          f.home.z + Math.cos(k * 0.5) * 0.6
        );
        (f.s.material as THREE.SpriteMaterial).opacity =
          0.35 + 0.65 * Math.max(0, Math.sin(k * 2.1));
      })
    );
  }

  /**
   * Spots for decorative ducks on the splash: beside the path, never on it or in the pond.
   * Returned in world coordinates.
   */
  ambientSpots(n: number): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < 40 && out.length < n; i++) {
      const t = 0.12 + ((i * 0.37) % 0.76),
        p = this.curve.getPointAt(t),
        tg = this.curve.getTangentAt(t);
      const v = p
        .clone()
        .add(
          new THREE.Vector3(-tg.z, 0, tg.x)
            .normalize()
            .multiplyScalar((i % 2 ? 1 : -1) * 1.8)
        );
      const mx = v.x * S + 400,
        my = v.z * S + 270,
        pd = this.layout.pond;
      const inPond =
        ((mx - pd.x) / (pd.rx + 30)) ** 2 + ((my - pd.y) / (pd.ry + 30)) ** 2 <
        1;
      if (
        mx < 30 ||
        mx > 770 ||
        my < 30 ||
        my > 510 ||
        inPond ||
        this.nearPath(mx, my, 50)
      )
        continue;
      if (out.some((o) => o.distanceTo(v) < 2.5)) continue;
      out.push(v);
    }
    return out;
  }

  /* ----- characters ----- */
  private ducks = new Set<THREE.Group>();
  private cosmetic: Cosmetic = 'none';
  private mainDuck: MainDuck = 'all';

  /** The player's outfit, worn by their main duck type (or every duck), including ducks already on the island. */
  setLoadout(l: { outfit: Cosmetic; main: MainDuck }) {
    this.cosmetic = l.outfit;
    this.mainDuck = l.main;
    this.ducks.forEach((d) => this.dress(d));
  }

  /** Party hat, crown, halo, comet sparkle or golden body, on the ducks that wear the player's outfit. */
  private dress(g: THREE.Group) {
    const old = g.getObjectByName('cosmetic');
    if (old) g.remove(old);
    const wears = this.mainDuck === 'all' || g.userData.kind === this.mainDuck;
    const outfit: Cosmetic = wears ? this.cosmetic : 'none';
    const gold = outfit === 'gold',
      comet = outfit === 'comet';
    const body = g.userData.body as THREE.Mesh[] | undefined;
    body?.forEach((m) => {
      const mat = m.material as THREE.MeshStandardMaterial;
      g.userData.baseColor ??= mat.color.getHex();
      mat.color.setHex(
        gold ? 0xffc93c : comet ? 0xd6ecff : g.userData.baseColor
      );
      mat.metalness = gold ? 0.75 : 0;
      mat.roughness = gold ? 0.3 : 0.8;
    });
    if (g.userData.kind === 'bread') return;
    if (outfit === 'party' || gold) {
      const hat = mk(
        new THREE.ConeGeometry(0.13, 0.32, 14),
        M(gold ? 0xffffff : 0xff5fa2),
        0,
        1.16,
        0.26
      );
      hat.add(
        mk(new THREE.SphereGeometry(0.05, 8, 6), M(0xffe14d), 0, 0.17, 0)
      );
      hat.name = 'cosmetic';
      g.add(hat);
    } else if (outfit === 'crown') {
      const crown = new THREE.Group();
      crown.name = 'cosmetic';
      crown.position.set(0, 1.04, 0.28);
      const goldMat = M(0xffc93c, { metalness: 0.8, roughness: 0.25 });
      crown.add(
        mk(
          new THREE.CylinderGeometry(0.14, 0.14, 0.08, 16, 1, true),
          goldMat,
          0,
          0,
          0
        )
      );
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        crown.add(
          mk(
            new THREE.ConeGeometry(0.035, 0.1, 6),
            goldMat,
            Math.cos(a) * 0.13,
            0.08,
            Math.sin(a) * 0.13
          )
        );
      }
      g.add(crown);
    } else if (comet) {
      // a pale, icy body, a golden sparkle above the head and a short tail of glowing beads
      const s = new THREE.Group();
      s.name = 'cosmetic';
      const gold = new THREE.MeshBasicMaterial({ color: 0xffe14d });
      const top = mk(new THREE.ConeGeometry(0.07, 0.2, 4), gold, 0, 1.3, 0.28);
      const bottom = mk(new THREE.ConeGeometry(0.07, 0.2, 4), gold, 0, 1.1, 0.28);
      bottom.rotation.x = Math.PI;
      s.add(top, bottom);
      [0.14, 0.11, 0.08].forEach((r, i) =>
        s.add(mk(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.85 - i * 0.2 }), 0, 0.5, -0.6 - i * 0.28))
      );
      g.add(s);    } else if (outfit === 'halo') {
      const halo = mk(
        new THREE.TorusGeometry(0.16, 0.025, 8, 24),
        M(0xffe14d, { metalness: 0.6, roughness: 0.3 }),
        0,
        1.2,
        0.28
      );
      halo.rotation.x = Math.PI / 2;
      halo.name = 'cosmetic';
      g.add(halo);
    }
  }
  makeDuck(k: string) {
    const g = new THREE.Group(),
      c = k === 'frost' ? 0xbfe8ff : 0xffd23c;
    const body = mk(new THREE.SphereGeometry(0.38, 16, 12), M(c), 0, 0.4, 0);
    body.scale.set(1, 0.85, 1.25);
    g.add(body);
    const head = mk(
      new THREE.SphereGeometry(0.22, 14, 10),
      M(c),
      0,
      0.82,
      0.28
    );
    g.add(head);
    g.userData.body = [body, head];
    g.add(
      mk(new THREE.BoxGeometry(0.2, 0.07, 0.16), M(0xff8a1f), 0, 0.78, 0.5)
    );
    [-0.09, 0.09].forEach((x) =>
      g.add(
        mk(new THREE.SphereGeometry(0.035, 6, 6), M(0x111111), x, 0.88, 0.45)
      )
    );
    if (k === 'bread') {
      g.add(
        mk(
          new THREE.CylinderGeometry(0.15, 0.17, 0.22, 12),
          M(0xffffff),
          0,
          1.12,
          0.28
        )
      );
      g.add(
        mk(new THREE.SphereGeometry(0.2, 10, 8), M(0xffffff), 0, 1.28, 0.28)
      );
    }
    if (k === 'frost') {
      const t = mk(
        new THREE.TorusGeometry(0.2, 0.06, 6, 14),
        M(0x4aa3e0),
        0,
        0.66,
        0.26
      );
      t.rotation.x = Math.PI / 2;
      g.add(t);
    }
    if (k === 'laser')
      g.add(
        mk(new THREE.BoxGeometry(0.36, 0.08, 0.05), M(0x111111), 0, 0.88, 0.5)
      );
    g.userData.kind = k;
    this.ducks.add(g);
    this.dress(g);
    return g;
  }
  /* ----- the Blast duck's shockwave ----- */
  private waves: { m: THREE.Mesh; r: number; t: number }[] = [];

  /** A ring of fire that sweeps out to the blast's range (in map pixels), with a flash of sparks at the duck. */
  blastWave(at: THREE.Vector3, rangePx: number) {
    const m = mk(
      new THREE.RingGeometry(0.85, 1, 48),
      new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.9, side: THREE.DoubleSide }),
      at.x, 0.15, at.z
    );
    m.rotation.x = -Math.PI / 2;
    m.scale.setScalar(0.1);
    this.dyn.add(m);
    this.waves.push({ m, r: rangePx / S, t: 0 });
    this.featherBurst(new THREE.Vector3(at.x, 0.9, at.z), 10, 0xffb03a);
  }

  private updateWaves(dt: number) {
    this.waves = this.waves.filter((w) => {
      w.t += dt / 380;
      const f = Math.min(1, w.t);
      w.m.scale.setScalar(Math.max(0.1, w.r * f));
      (w.m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - f);
      if (f < 1) return true;
      this.dyn.remove(w.m);
      w.m.geometry.dispose();
      (w.m.material as THREE.Material).dispose();
      return false;
    });
  }

  /* ----- duck shields ----- */

  /** Show or hide a duck's shield bubble. `frac` is how much shield is left (0..1): the bubble fades as it wears down. */
  setDuckShield(duck: THREE.Group, frac: number) {
    let bubble = duck.getObjectByName('shield') as THREE.Mesh | undefined;
    if (frac <= 0) {
      if (bubble) duck.remove(bubble);
      return;
    }
    if (!bubble) {
      bubble = mk(
        new THREE.SphereGeometry(0.7, 20, 14),
        new THREE.MeshBasicMaterial({ color: 0x5aa8ff, transparent: true, opacity: 0.35, depthWrite: false }),
        0, 0.6, 0.05
      );
      bubble.name = 'shield';
      duck.add(bubble);
    }
    (bubble.material as THREE.MeshBasicMaterial).opacity = 0.12 + 0.28 * Math.min(1, frac);
  }

  /** Goose model. Runners are small and brown; armored geese are steel grey with a helmet. */
  makeGoose(kind: 'normal' | 'runner' | 'armored' = 'normal') {
    const g = new THREE.Group(),
      inner = new THREE.Group();
    g.add(inner);
    const c =
      kind === 'runner' ? 0xb59a78 : kind === 'armored' ? 0x8f98a3 : 0xffffff;
    const mat =
      kind === 'armored' ? M(c, { metalness: 0.6, roughness: 0.35 }) : M(c);
    const b = mk(new THREE.SphereGeometry(0.34, 14, 10), mat, 0, 0.5, 0);
    b.scale.set(1, 0.9, 1.3);
    inner.add(b);
    inner.add(
      mk(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 8), mat, 0, 0.9, 0.3)
    );
    inner.add(mk(new THREE.SphereGeometry(0.13, 10, 8), mat, 0, 1.18, 0.34));
    inner.add(
      mk(new THREE.BoxGeometry(0.1, 0.05, 0.14), M(0xff8a1f), 0, 1.15, 0.5)
    );
    if (kind === 'armored') {
      inner.add(
        mk(
          new THREE.CylinderGeometry(0.15, 0.17, 0.1, 12),
          M(0x3d434b, { metalness: 0.7, roughness: 0.3 }),
          0,
          1.3,
          0.34
        )
      );
    }
    if (kind === 'runner') {
      [-0.16, 0.16].forEach((x) =>
        inner.add(
          mk(
            new THREE.BoxGeometry(0.04, 0.04, 0.28),
            M(0xffffff),
            x,
            0.52,
            -0.42
          )
        )
      ); // speed streaks
    }
    // webbed orange feet, outside inner so they stay planted on the ground while the body rocks
    const feet = [-0.14, 0.14].map((x) => {
      const f = mk(
        new THREE.BoxGeometry(0.14, 0.04, 0.22),
        M(0xff8a1f),
        x,
        0.04,
        0.04
      );
      g.add(f);
      return f;
    });
    g.userData.inner = inner;
    g.userData.feet = feet;
    const bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x222222 }));
    bg.scale.set(0.7, 0.09, 1);
    bg.position.y = 1.55;
    g.add(bg);
    const fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xe84040 }));
    fg.scale.set(0.66, 0.06, 1);
    fg.position.y = 1.55;
    g.add(fg);
    return { group: g, inner, bar: fg };
  }

  /**
   * Waddle a goose along its path. `dist` is how far it has walked (world units), so the steps
   * match its speed: a slow armored goose plods, a runner scurries. The body rocks onto the
   * planted foot, twists a little, dips between steps, and the feet swing in turn.
   */
  waddle(
    goose: THREE.Group,
    kind: 'normal' | 'runner' | 'armored',
    dist: number,
    boss = false
  ) {
    const inner = goose.userData.inner as THREE.Group | undefined,
      feet = goose.userData.feet as THREE.Mesh[] | undefined;
    if (!inner || !feet) return;
    const w = boss
      ? { step: 0.8, rock: 0.16 }
      : kind === 'runner'
        ? { step: 0.3, rock: 0.17 }
        : kind === 'armored'
          ? { step: 0.55, rock: 0.24 }
          : { step: 0.45, rock: 0.22 };
    const phase = (dist / w.step) * Math.PI; // one half-turn of the wave per step
    const s = Math.sin(phase),
      c = Math.cos(phase);
    inner.rotation.z = s * w.rock; // rock side to side
    inner.rotation.y = s * 0.09; // shoulders twist with each step
    inner.rotation.x = Math.abs(c) * -0.04; // slight forward lean as it pushes off
    inner.position.x = s * 0.05; // sway over the planted foot
    inner.position.y = Math.abs(c) * 0.06; // lift between steps
    feet[0]!.position.z = 0.04 + s * 0.14;
    feet[0]!.position.y = 0.04 + Math.max(0, c) * 0.07;
    feet[1]!.position.z = 0.04 - s * 0.14;
    feet[1]!.position.y = 0.04 + Math.max(0, -c) * 0.07;
  }

  /**
   * Show a duck's health: a bar above it once it is hurt, and a brief red flash on each hit.
   * `frac` is health / max health (0..1).
   */
  setDuckHealth(duck: THREE.Group, frac: number, flash = false) {
    let bar = duck.getObjectByName('hpbar') as THREE.Group | undefined;
    if (!bar) {
      bar = new THREE.Group();
      bar.name = 'hpbar';
      bar.position.y = 1.5;
      const bg = new THREE.Sprite(
        new THREE.SpriteMaterial({ color: 0x222222 })
      );
      bg.scale.set(0.7, 0.09, 1);
      const fg = new THREE.Sprite(
        new THREE.SpriteMaterial({ color: 0x5ed25e })
      );
      fg.name = 'fill';
      fg.scale.set(0.66, 0.06, 1);
      bar.add(bg, fg);
      duck.add(bar);
    }
    const f = Math.max(0.001, Math.min(1, frac)),
      fill = bar.getObjectByName('fill') as THREE.Sprite;
    bar.visible = frac < 0.999;
    fill.scale.x = 0.66 * f;
    fill.position.x = -0.33 * (1 - f); // shrink toward the left edge
    (fill.material as THREE.SpriteMaterial).color.setHex(
      f > 0.5 ? 0x5ed25e : f > 0.25 ? 0xf2b632 : 0xe84040
    );
    if (flash) duck.userData.flash = 1;
  }

  /** Mark a duck as needing attention (the new road runs through it): it pulses amber until it is moved. */
  setDuckAlert(duck: THREE.Group, on: boolean) {
    duck.userData.alert = on;
  }

  private updateDuckFlash(dt: number) {
    const now = performance.now();
    this.ducks.forEach((d) => {
      const f = (d.userData.flash as number | undefined) ?? 0;
      const alert = !!d.userData.alert;
      if (f <= 0 && !d.userData.flashing && !alert && !d.userData.alerting) return;
      const next = Math.max(0, f - dt / 250);
      d.userData.flash = next;
      d.userData.flashing = next > 0;
      d.userData.alerting = alert;
      // a hit flashes red; a duck on the new road pulses amber (a hit wins while it lasts)
      const hit = next > 0, pulse = alert ? 0.45 + 0.35 * Math.sin(now / 160) : 0;
      (d.userData.body as THREE.Mesh[] | undefined)?.forEach((m) => {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.emissive.setHex(hit ? 0xff2020 : 0xffa000);
        mat.emissiveIntensity = hit ? next * 0.8 : pulse;
      });
    });
  }
  /* ----- the lemonade stand at the end of the path: what the geese are trying to reach ----- */
  private stand = new THREE.Group();
  private standBase = new THREE.Vector3();
  private standShake = 0;
  private standCheer = false;
  private standBurstAt = 0;

  /** One breakable piece of the stand: it sits at `home`, and drops to `fallen` when the stand takes damage. */
  private standParts: { obj: THREE.Group; homeP: THREE.Vector3; fallP: THREE.Vector3; homeR: THREE.Euler; fallR: THREE.Euler; k: number; broken: boolean }[] = [];
  private standBody: THREE.Mesh | null = null;
  private standCollapsed = false;

  /**
   * The lemonade stand: it sits on the road where it ends, facing the oncoming geese. Geese that reach it break it up piece
   * by piece (see setStandHealth), and ducks rebuild it between rounds.
   */
  private buildStand() {
    const g = this.stand,
      end = this.curve.getPointAt(STAND_T),
      tg = this.curve.getTangentAt(STAND_T);
    g.clear();
    this.standParts = [];
    this.standCollapsed = false;
    g.rotation.set(0, 0, 0);
    // on the road, just past where the geese stop, with its front toward them
    const pos = end.clone().addScaledVector(tg, 0.85);
    g.position.set(pos.x, 0, pos.z);
    this.standBase.copy(g.position);
    g.rotation.y = Math.atan2(-tg.x, -tg.z);

    const wood = M(0x9a6a3a),
      stripeA = M(0xffe14d),
      stripeB = M(0xffffff);
    this.standBody = mk(new THREE.BoxGeometry(1.6, 0.75, 0.8), wood, 0, 0.375, 0); // the counter itself never breaks off, but collapses at the end
    g.add(this.standBody);

    // a piece is a group placed at its pivot; `fall` is where it ends up on the ground in front of the stand
    const rand = (n: number) => (Math.random() - 0.5) * n;
    const part = (x: number, y: number, z: number, build: (p: THREE.Group) => void) => {
      const p = new THREE.Group();
      p.position.set(x, y, z);
      build(p);
      g.add(p);
      this.standParts.push({
        obj: p,
        homeP: p.position.clone(),
        fallP: new THREE.Vector3(x + rand(0.9), 0.07, 0.75 + Math.random() * 0.6),
        homeR: p.rotation.clone(),
        fallR: new THREE.Euler(rand(2.4), rand(3), rand(2.4)),
        k: 0,
        broken: false,
      });
    };
    // breaking order, first to last
    part(0.4, 0.86, -0.15, (p) => [-0.1, 0.1].forEach((x) => p.add(mk(new THREE.CylinderGeometry(0.05, 0.04, 0.1, 8), M(0xffffff), x, 0, 0)))); // cups
    part(0.3, 0.86, 0.2, (p) => [-0.2, 0.05, 0.3].forEach((x, i) => p.add(mk(new THREE.SphereGeometry(0.075, 10, 8), M(0xffe033), x, 0, (i % 2) * 0.1)))); // lemons
    part(-0.4, 0.98, 0.05, (p) => p.add(mk(new THREE.CylinderGeometry(0.14, 0.12, 0.34, 12), M(0xfff27a, { roughness: 0.2 }), 0, 0, 0))); // jug
    const awning = (from: number, to: number, cx: number) => (p: THREE.Group) => {
      for (let i = from; i < to; i++) {
        const s = mk(new THREE.BoxGeometry(0.22, 0.05, 1.1), i % 2 ? stripeB : stripeA, -0.77 + i * 0.22 - cx, 0, 0);
        s.rotation.x = 0.28;
        p.add(s);
      }
    };
    part(0.4, 1.62, 0.1, awning(4, 8, 0.4)); // awning, right half
    part(0, 1.45, 0.62, (p) => {
      // the sign: a board with the name on it (the subreddit's, or the moderators' choice)
      p.add(mk(new THREE.BoxGeometry(1.76, 0.22, 0.04), M(0xffffff), 0, 0, 0));
      const cv = document.createElement('canvas');
      cv.width = 512;
      cv.height = 60;
      const cx = cv.getContext('2d');
      if (cx) {
        cx.fillStyle = '#ffffff';
        cx.fillRect(0, 0, 512, 60);
        cx.fillStyle = '#e8a800';
        cx.textAlign = 'center';
        cx.textBaseline = 'middle';
        let size = 46; // shrink long names until they fit the board
        do { cx.font = `bold ${size}px sans-serif`; size -= 2; } while (cx.measureText(this.standText).width > 480 && size > 14);
        cx.fillText(this.standText, 256, 33);
      }
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv) }));
      sign.position.set(0, 0, 0.025);
      p.add(sign);
    });
    part(-0.4, 1.62, 0.1, awning(0, 4, -0.4)); // awning, left half
    part(0.75, 0.8, -0.35, (p) => p.add(mk(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 8), wood, 0, 0, 0))); // right post
    part(-0.75, 0.8, -0.35, (p) => p.add(mk(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 8), wood, 0, 0, 0))); // left post
    part(0, 0.78, 0, (p) => p.add(mk(new THREE.BoxGeometry(1.7, 0.06, 0.9), M(0xc89a62), 0, 0, 0))); // counter top
    this.stage.add(g);

    this.anims.push((dt, t) => {
      // pieces fall to the ground when broken and fly back up when repaired
      const ease = Math.min(1, (dt / 1000) * 7);
      this.standParts.forEach((p) => {
        p.k += ((p.broken ? 1 : 0) - p.k) * ease;
        p.obj.position.lerpVectors(p.homeP, p.fallP, p.k);
        p.obj.rotation.set(
          p.homeR.x + (p.fallR.x - p.homeR.x) * p.k,
          p.homeR.y + (p.fallR.y - p.homeR.y) * p.k,
          p.homeR.z + (p.fallR.z - p.homeR.z) * p.k
        );
      });
      if (this.standBody) {
        const down = this.standCollapsed ? 1 : 0;
        this.standBody.rotation.z += (down * 0.4 - this.standBody.rotation.z) * ease;
        this.standBody.position.y += (0.375 - down * 0.2 - this.standBody.position.y) * ease;
      }
      if (this.standShake > 0) {
        this.standShake = Math.max(0, this.standShake - dt);
        const k = this.standShake / 400;
        g.position.x = this.standBase.x + Math.sin(t / 22) * 0.07 * k;
        g.position.z = this.standBase.z + Math.cos(t / 27) * 0.07 * k;
        if (this.standShake === 0) g.position.copy(this.standBase);
      }
      if (this.standCheer) {
        // victory bounce and a spray of lemon-yellow confetti
        g.position.y = Math.abs(Math.sin(t / 180)) * 0.12;
        if (t - this.standBurstAt > 380) {
          this.standBurstAt = t;
          this.featherBurst(new THREE.Vector3(g.position.x, 1.2, g.position.z), 8, 0xffe033);
        }
      }
    });
  }

  /**
   * Show the stand's damage. `frac` is stand health, 0..1 (lives left over lives at the start): the more it has lost, the more
   * pieces are on the ground. Called whenever lives change; going up again (a repair) puts pieces back with a sparkle.
   */
  setStandHealth(frac: number, snap = false) {
    const f = Math.max(0, Math.min(1, frac)), n = this.standParts.length;
    const broken = f >= 1 ? 0 : Math.min(n, Math.ceil((1 - f) * n));
    this.standParts.forEach((p, i) => {
      const now = i < broken;
      if (now === p.broken) return;
      p.broken = now;
      if (snap) { p.k = now ? 1 : 0; return; } // a new map was just built: show the damage as it is, without the fall
      const at = new THREE.Vector3().setFromMatrixPosition(p.obj.matrixWorld);
      this.featherBurst(at.y > 0 ? at : new THREE.Vector3(this.standBase.x, 0.8, this.standBase.z), now ? 7 : 5, now ? 0xffe033 : 0xffffff);
    });
    if (f > 0 && this.standCollapsed) this.standCollapsed = false;
  }

  /** The last life is gone: everything falls and the counter caves in. */
  collapseStand() {
    this.standParts.forEach((p) => { p.broken = true; });
    this.standCollapsed = true;
    this.standShake = 700;
    this.featherBurst(new THREE.Vector3(this.standBase.x, 0.8, this.standBase.z), 26, 0x9a6a3a);
  }

  /** Where a goose stands to attack the stand (in front of the counter). */
  standTop() { return new THREE.Vector3(this.standBase.x, 1.9, this.standBase.z); }

  /* ----- the entry gate: where every wave comes from ----- */
  private gate = new THREE.Group();
  private gateDoors: THREE.Group[] = [];
  private gateOpen = false;
  private gateMarker: THREE.Mesh | null = null;
  private gateMarkerOn = true;

  /** Where on the island the geese enter, as a compass word for the round banner. */
  entryDir(): string {
    const p = this.curve.getPointAt(GATE_T);
    return Math.abs(p.x) / 10.5 > Math.abs(p.z) / 7.25 ? (p.x < 0 ? 'west' : 'east') : p.z < 0 ? 'north' : 'south';
  }
  /** The gate's position on the map, in map pixels, and which way the road leaves it (for the minimap arrow). */
  gateMap() {
    const p = this.curve.getPointAt(GATE_T), q = this.curve.getPointAt(GATE_T + 0.03);
    return { x: p.x * S + 400, y: p.z * S + 270, dx: q.x - p.x, dy: q.z - p.z };
  }

  /** Swing the doors open for a wave, closed afterwards. */
  openGate(open: boolean) { this.gateOpen = open; }
  /** A bobbing arrow over the gate while the player is planning: "they come from here". */
  setGateMarker(on: boolean) { this.gateMarkerOn = on; if (this.gateMarker) this.gateMarker.visible = on; }

  private buildGate() {
    const g = this.gate, id = this.map.id;
    g.clear();
    this.gateDoors = [];
    const p = this.curve.getPointAt(GATE_T), tg = this.curve.getTangentAt(GATE_T);
    g.position.set(p.x, 0, p.z);
    g.rotation.y = Math.atan2(tg.x, tg.z); // +z runs along the road, away from the island edge
    const col = id === 'frosty-fen' ? 0xcfe9f7 : id === 'desert-oasis' ? 0xd9b27c : id === 'moonlit-meadow' ? 0x6f7684 : 0x8b5a2b;
    const stone = M(col, id === 'frosty-fen' ? { roughness: 0.15, metalness: 0.2 } : {});
    const hw = 0.95;
    [-hw, hw].forEach((x) => g.add(mk(new THREE.BoxGeometry(0.28, 1.9, 0.28), stone, x, 0.95, 0)));
    g.add(mk(new THREE.BoxGeometry(hw * 2 + 0.5, 0.3, 0.34), stone, 0, 1.95, 0));
    if (id === 'frosty-fen') g.add(mk(new THREE.BoxGeometry(hw * 2 + 0.3, 0.14, 0.4), M(0xffffff), 0, 2.16, 0)); // snow on top
    if (id === 'desert-oasis') [-0.6, -0.2, 0.2, 0.6].forEach((x, i) => g.add(mk(new THREE.BoxGeometry(0.34, 0.5, 0.04), M(i % 2 ? 0xe04b3a : 0xffe14d), x, 1.6, 0.18))); // hanging cloth
    if (id === 'moonlit-meadow') {
      const lamp = mk(new THREE.SphereGeometry(0.13, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffe08a }), 0, 2.28, 0);
      g.add(lamp);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffd36b, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(1.5); glow.position.y = 2.28; g.add(glow);
    }
    // two doors, hinged on the posts: closed across the road, swung open for a wave
    [-1, 1].forEach((s) => {
      const hinge = new THREE.Group();
      hinge.position.set(s * (hw - 0.14), 0.75, 0);
      hinge.add(mk(new THREE.BoxGeometry(hw - 0.1, 1.4, 0.07), M(id === 'frosty-fen' ? 0xa9dcf2 : 0x6b4a2b), -s * (hw - 0.1) / 2, 0, 0));
      hinge.userData.side = s;
      g.add(hinge);
      this.gateDoors.push(hinge);
    });
    // marker arrow
    this.gateMarker = mk(new THREE.ConeGeometry(0.22, 0.45, 4), new THREE.MeshBasicMaterial({ color: 0xffd34d }), 0, 3.0, 0);
    this.gateMarker.rotation.x = Math.PI; // points down at the gate
    this.gateMarker.visible = this.gateMarkerOn;
    g.add(this.gateMarker);
    this.stage.add(g);
    this.anims.push((dt, t) => {
      const ease = Math.min(1, (dt / 1000) * 8);
      this.gateDoors.forEach((d) => {
        const s = d.userData.side as number, target = this.gateOpen ? s * 1.5 : 0; // swing back toward the island edge
        d.rotation.y += (target - d.rotation.y) * ease;
      });
      if (this.gateMarker) this.gateMarker.position.y = 3.0 + Math.sin(t / 260) * 0.15;
    });
  }

  /** Where the stand is, in map pixels (ducks can't be built on it). */
  standMap() {
    return { x: this.standBase.x * S + 400, y: this.standBase.z * S + 270 };
  }
  /** A goose got through: the stand jolts. */
  standHit() {
    this.standShake = 400;
  }
  cheerStand(on = true) {
    this.standCheer = on;
    if (!on) this.stand.position.y = 0;
  }

  /* ----- victory march: every duck waddles to the stand ----- */
  private marchers: {
    m: THREE.Group;
    from: THREE.Vector3;
    to: THREE.Vector3;
    ms: number;
    t: number;
    yaw: number;
    steps: number;
  }[] = [];
  /** Called when a marching duck puts a foot down. The game hooks its footstep sound here. */
  onFootstep: (() => void) | null = null;
  private lastStepAt = 0;

  /** Rock a duck from side to side as it walks. `dist` is how far it has gone. */
  private waddleDuck(m: THREE.Group, dist: number) {
    const s = Math.sin((dist / 0.4) * Math.PI);
    m.rotation.z = s * 0.2;
    m.position.y = Math.abs(Math.cos((dist / 0.4) * Math.PI)) * 0.07;
  }

  /**
   * Send these ducks waddling to gather around the lemonade stand. Resolves to how long the walk
   * takes in ms (the slowest duck, at most about 4.5 s) so the caller can wait for it.
   */
  marchDucks(ducks: THREE.Group[]): number {
    const c = this.standBase,
      inward = Math.atan2(-c.z, -c.x);
    let longest = 0;
    ducks.forEach((m, i) => {
      const a =
          inward +
          (ducks.length > 1
            ? (i / (ducks.length - 1) - 0.5) * Math.PI * 0.95
            : 0),
        r = 2.1 + (i % 3) * 0.55;
      const to = new THREE.Vector3(
          c.x + Math.cos(a) * r,
          0,
          c.z + Math.sin(a) * r
        ),
        from = m.position.clone();
      const ms = Math.min(
        4500,
        Math.max(1500, (from.distanceTo(to) / 2.2) * 1000)
      );
      longest = Math.max(longest, ms);
      this.marchers.push({
        m,
        from,
        to,
        ms,
        t: 0,
        yaw: Math.atan2(to.x - from.x, to.z - from.z),
        steps: 0,
      });
    });
    this.cheerStand(true);
    return longest;
  }

  private updateMarch(dt: number, time: number) {
    this.marchers.forEach((k) => {
      k.t = Math.min(k.ms, k.t + dt);
      const f = k.t / k.ms,
        e = f * f * (3 - 2 * f) * 0.4 + f * 0.6; // quick start, gentle arrival
      if (f < 1) {
        k.m.position.set(
          k.from.x + (k.to.x - k.from.x) * e,
          0,
          k.from.z + (k.to.z - k.from.z) * e
        );
        k.m.rotation.y = k.yaw;
        const walked = k.from.distanceTo(k.to) * e;
        this.waddleDuck(k.m, walked);
        const steps = Math.floor(walked / 0.4); // one tick per step, but at most one every 70 ms across the whole crowd
        if (steps > k.steps) {
          k.steps = steps;
          if (time - this.lastStepAt > 70) {
            this.lastStepAt = time;
            this.onFootstep?.();
          }
        }
      } else {
        // arrived: turn to the stand and hop
        k.m.rotation.z = 0;
        k.m.rotation.y = Math.atan2(
          this.standBase.x - k.m.position.x,
          this.standBase.z - k.m.position.z
        );
        k.m.position.y = Math.abs(Math.sin(time / 170 + k.yaw * 3)) * 0.12;
      }
    });
  }

  /* ----- power-up markers on geese ----- */
  private iconCache = new Map<PowerUp, THREE.CanvasTexture>();

  /** A glowing ring on the ground and an icon above the goose, so a power-up is easy to spot. */
  addPowerMark(goose: THREE.Group, p: PowerUp) {
    const def = POWER[p];
    const ring = mk(
      new THREE.TorusGeometry(0.55, 0.05, 8, 28),
      new THREE.MeshBasicMaterial({
        color: def.color,
        transparent: true,
        opacity: 0.9,
      }),
      0,
      0.07,
      0
    );
    ring.rotation.x = Math.PI / 2;
    ring.name = 'powerring';
    goose.add(ring);
    let tex = this.iconCache.get(p);
    if (!tex) {
      const cv = document.createElement('canvas');
      cv.width = cv.height = 64;
      const cx = cv.getContext('2d');
      if (cx) {
        cx.font = '44px sans-serif';
        cx.textAlign = 'center';
        cx.textBaseline = 'middle';
        cx.fillText(def.emoji, 32, 36);
      }
      tex = new THREE.CanvasTexture(cv);
      this.iconCache.set(p, tex);
    }
    const icon = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
      })
    );
    icon.scale.set(0.42, 0.42, 1);
    icon.position.set(0, 1.95, 0);
    icon.name = 'powericon';
    goose.add(icon);
  }
  /** Pulse the ring so it reads as "active". */
  pulsePowerMark(goose: THREE.Group, t: number) {
    const ring = goose.getObjectByName('powerring');
    if (ring?.visible) ring.scale.setScalar(1 + Math.sin(t / 160) * 0.12);
  }
  /** The power-up is used up (a broken shield): hide its marks. */
  clearPowerMark(goose: THREE.Group) {
    goose.getObjectByName('powerring')?.removeFromParent();
    goose.getObjectByName('powericon')?.removeFromParent();
  }

  /** Level badge on a placed duck: none at Lv 1, a silver ring at Lv 2, gold at Lv 3. */
  setDuckLevel(duck: THREE.Group, lv: number) {
    const old = duck.getObjectByName('badge');
    if (old) duck.remove(old);
    if (lv < 2) return;
    const ring = mk(
      new THREE.TorusGeometry(0.48, 0.05, 8, 28),
      M(lv >= 3 ? 0xffc93c : 0xd9dde3, { metalness: 0.8, roughness: 0.25 }),
      0,
      0.05,
      0
    );
    ring.rotation.x = Math.PI / 2;
    ring.name = 'badge';
    duck.add(ring);
  }

  addDuck(key: string, wx: number, wz: number) {
    const m = this.makeDuck(key);
    m.position.set(wx, 0, wz);
    m.scale.setScalar(0.01);
    this.dyn.add(m);
    return m;
  }
  addProjectile(color: number, size: number, from: THREE.Vector3) {
    const m = mk(
      new THREE.SphereGeometry(size, 8, 8),
      new THREE.MeshBasicMaterial({ color })
    );
    m.position.set(from.x, 0.9, from.z);
    this.dyn.add(m);
    return m;
  }
  remove(o: THREE.Object3D) {
    this.dyn.remove(o);
    this.ducks.delete(o as THREE.Group);
  }
  clearDynamic() {
    this.dyn.clear();
    this.ducks.clear();
    this.feathers = [];
    this.shakeLeft = 0;
    this.marchers = [];
    this.waves = [];
    this.cheerStand(false);
  }

  /* ----- juice: camera shake and feather bursts ----- */
  private shakeLeft = 0;
  private shakeMs = 1;
  private shakePower = 0;
  private feathers: {
    m: THREE.Mesh;
    v: THREE.Vector3;
    spin: number;
    life: number;
  }[] = [];
  private featherGeo = new THREE.SphereGeometry(0.06, 6, 4);
  private featherMats = [0xffffff, 0xeeeeee, 0xdddddd].map(
    (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true })
  );

  /** Shake the camera. `power` is in world units (about 0.05 for a nudge, 0.15 for a big hit). Keeps the stronger shake if one is running. */
  shake(power: number, ms: number) {
    if (
      this.shakeLeft > 0 &&
      this.shakePower * (this.shakeLeft / this.shakeMs) > power
    )
      return;
    this.shakePower = power;
    this.shakeLeft = ms;
    this.shakeMs = ms;
  }

  /** A puff of white feathers from a popped goose. */
  featherBurst(at: THREE.Vector3, count = 10, color?: number) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(
        this.featherGeo,
        this.featherMats[i % this.featherMats.length]!.clone()
      );
      if (color !== undefined)
        (m.material as THREE.MeshBasicMaterial).color.setHex(color);
      m.scale.set(1, 0.3, 2.2);
      m.position.set(at.x, at.y + 0.5, at.z);
      const a = Math.random() * Math.PI * 2,
        s = 1.2 + Math.random() * 1.8;
      this.dyn.add(m);
      this.feathers.push({
        m,
        v: new THREE.Vector3(
          Math.cos(a) * s,
          2.2 + Math.random() * 1.8,
          Math.sin(a) * s
        ),
        spin: (Math.random() - 0.5) * 12,
        life: 0,
      });
    }
  }

  private updateFeathers(dt: number) {
    const s = dt / 1000;
    this.feathers = this.feathers.filter((f) => {
      f.life += s;
      f.v.y -= 7 * s;
      f.v.multiplyScalar(1 - 1.5 * s); // gravity and air drag: they drift down
      f.m.position.addScaledVector(f.v, s);
      f.m.rotation.x += f.spin * s;
      f.m.rotation.z += f.spin * s;
      (f.m.material as THREE.MeshBasicMaterial).opacity = Math.max(
        0,
        1 - f.life / 0.9
      );
      if (f.life >= 0.9 || f.m.position.y < 0.05) {
        this.dyn.remove(f.m);
        (f.m.material as THREE.Material).dispose();
        return false;
      }
      return true;
    });
  }

  /* ----- path helpers (t is 0..1 along the path) ----- */
  /** The path as map-pixel points, for 2D overviews like the minimap. */
  pathMap(): [number, number][] {
    return this.pathPts.map((p) => [p.x * S + 400, p.z * S + 270]);
  }
  /** Where the camera sits around the island, as an angle in map space (0 = east, PI/2 = south). */
  cameraAngle() {
    return Math.atan2(this.cam.position.z, this.cam.position.x);
  }
  get topView() {
    return this.cs.top;
  }
  pointAt(t: number) {
    return this.curve.getPointAt(Math.min(t, 1));
  }
  tangentAt(t: number) {
    return this.curve.getTangentAt(Math.min(t, 1));
  }
  nearPath(x: number, y: number, d: number) {
    const p = w2(x, y);
    return this.pathPts.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < d / S);
  }

  /* ----- picking & range ring ----- */
  /**
   * Where things are on screen: the 3D canvas size (cw, ch, from the frame's top-left corner) and how Phaser's design
   * coordinates land on it (design x -> canvas x is ox + x * k). Phaser scales the design to FIT the pinned box and
   * centres it there, so this follows the box, not the canvas: a bigger canvas only adds world around the edges.
   */
  private screen() {
    const box = this.host.getBoundingClientRect(),
      hw = box.width || window.innerWidth,
      hh = box.height || window.innerHeight,
      k = Math.min(hw / W, hh / H);
    return {
      cw: Math.max(1, Math.round(window.innerWidth)),
      ch: Math.max(1, Math.round(window.innerHeight * 1.25)),
      ox: box.left + (hw - W * k) / 2,
      oy: box.top + (hh - H * k) / 2,
      k,
    };
  }

  pick(px: number, py: number) {
    const { cw, ch, ox, oy, k } = this.screen();
    const sx = ox + px * k,
      sy = oy + py * k;
    this.ray.setFromCamera(
      new THREE.Vector2((sx / cw) * 2 - 1, -((sy / ch) * 2 - 1)),
      this.cam
    );
    const v = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.ground, v)
      ? { x: v.x * S + 400, y: v.z * S + 270, v }
      : null;
  }
  /** A world point's position in Phaser design coordinates (inverse of pick), e.g. to point a hint at it. */
  toScreen(v: THREE.Vector3) {
    const { cw, ch, ox, oy, k } = this.screen();
    const p = v.clone().project(this.cam);
    const sx = ((p.x + 1) / 2) * cw,
      sy = ((1 - p.y) / 2) * ch;
    return { x: (sx - ox) / k, y: (sy - oy) / k };
  }
  showRing(v: THREE.Vector3, radiusPx: number, ok: boolean) {
    this.ring.visible = true;
    this.ring.position.set(v.x, 0.12, v.z);
    this.ring.scale.setScalar(radiusPx / S);
    (this.ring.material as THREE.MeshBasicMaterial).color.set(
      ok ? 0x66ff66 : 0xff5555
    );
  }
  hideRing() {
    this.ring.visible = false;
  }

  /* ----- camera ----- */
  orbit(dx: number, dy: number) {
    const c = this.cs;
    c.auto = false;
    if (c.top) return;
    c.tTh -= dx * 0.006;
    c.tPh = THREE.MathUtils.clamp(c.tPh - dy * 0.005, 0.15, 1.35);
  }
  zoom(d: number) {
    this.cs.tR = THREE.MathUtils.clamp(this.cs.tR + d * 0.01, 8, 26);
  }
  stopAuto() {
    this.cs.auto = false;
  }

  /** Cinematic camera for the splash screen. snap=true jumps there instead of easing. */
  cinematic(o: {
    spin?: number;
    r?: number;
    ph?: number;
    ly?: number;
    snap?: boolean;
  }) {
    const c = this.cs;
    if (o.spin !== undefined) c.spin = o.spin;
    if (o.r !== undefined) {
      c.tR = o.r;
      if (o.snap) c.r = o.r;
    }
    if (o.ph !== undefined) {
      c.tPh = o.ph;
      if (o.snap) c.ph = o.ph;
    }
    if (o.ly !== undefined) c.ly = o.ly;
  }
  /** -0.5..0.5 horizontal mouse position, nudges the camera angle. */
  setParallax(v: number) {
    this.cs.par = v;
  }
  toggleTop() {
    const c = this.cs;
    c.top = !c.top;
    c.auto = false;
    if (c.top) {
      c.tPh = 0.06;
      c.tTh = 0;
      c.tR = 19;
    } else {
      c.tPh = 1;
      c.tTh = 0.7;
      c.tR = 17;
    }
    return c.top;
  }

  /** Frame the island inside this part of the Phaser layout (e.g. the map, not the HUD panel). */
  setRegion(r: Rect) {
    this.region = r;
    this.resize();
  }

  private resize() {
    const { cw: w, ch: h, ox, oy, k } = this.screen();
    if (!w || !h) return;
    this.renderer.setSize(w, h, true); // also sets the canvas's CSS size
    // where the region lands on screen, matching Phaser's FIT scaling and centring inside the pinned box
    const r = this.region;
    const rx = ox + r.x * k,
      ry = oy + r.y * k,
      rw = r.w * k,
      rh = r.h * k;
    // Field of view: 40 deg tall for an 800x540 region; widen it for narrower regions so the island still fits
    const t =
      Math.tan(THREE.MathUtils.degToRad(20)) *
      Math.max(1, 800 / 540 / (rw / rh)) *
      (h / rh);
    this.cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(t));
    this.cam.aspect = w / h;
    this.cam.setViewOffset(
      w,
      h,
      w / 2 - (rx + rw / 2),
      h / 2 - (ry + rh / 2),
      w,
      h
    ); // centre the island in the region
    this.cam.updateProjectionMatrix();
  }

  render(dt: number, t: number) {
    const c = this.cs,
      k = Math.min(1, (dt / 1000) * 6);
    if (c.auto && !c.top) c.tTh += (dt / 1000) * c.spin;
    c.th += (c.tTh - c.th) * k;
    c.ph += (c.tPh - c.ph) * k;
    c.r += (c.tR - c.r) * k;
    const th = c.th + c.par * 0.35,
      ph = c.ph + Math.sin(t / 3000) * (c.auto ? 0.02 : 0);
    this.cam.position.set(
      c.r * Math.sin(ph) * Math.sin(th),
      c.r * Math.cos(ph),
      c.r * Math.sin(ph) * Math.cos(th)
    );
    if (this.shakeLeft > 0) {
      // decaying random offset, so the island jolts without drifting
      this.shakeLeft = Math.max(0, this.shakeLeft - dt);
      const p = this.shakePower * (this.shakeLeft / this.shakeMs);
      this.cam.position.x += (Math.random() - 0.5) * 2 * p;
      this.cam.position.y += (Math.random() - 0.5) * 2 * p;
      this.cam.position.z += (Math.random() - 0.5) * 2 * p;
    }
    this.cam.lookAt(0, c.ly, 0);
    this.updateFeathers(dt);
    this.updateDuckFlash(dt);
    this.updateWaves(dt);
    this.updateMarch(dt, t);
    this.anims.forEach((a) => a(dt, t));
    this.renderer.render(this.scene, this.cam);
  }
}
