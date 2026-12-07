import * as THREE from 'three';
import { World, PROJECTILE_COLORS } from './world';

/** Decorative life for the splash screen: geese march along the path and a few ducks shoot at them. */
export class Ambient {
  private geese: {
    m: THREE.Group;
    kind: 'normal' | 'runner' | 'armored';
    t: number;
  }[] = [];
  private ducks: {
    m: THREE.Group;
    k: string;
    p: THREE.Vector3;
    cool: number;
  }[] = [];
  private shots: { m: THREE.Object3D; g: THREE.Object3D; t: number }[] = [];

  constructor(private world: World) {
    // four ducks, one of each kind, on open grass beside this map's path
    const spots = world.ambientSpots(4);
    (['quack', 'bread', 'frost', 'laser'] as const)
      .slice(0, spots.length)
      .forEach((k, i) => {
        const m = world.makeDuck(k),
          p = spots[i]!;
        m.position.copy(p);
        world.dyn.add(m);
        this.ducks.push({ m, k, p, cool: Math.random() * 600 });
      });
    for (let i = 0; i < 9; i++) {
      // a mixed parade on the splash previews the goose types players will meet
      const kind = (['normal', 'runner', 'normal', 'armored'] as const)[i % 4]!;
      const g = world.makeGoose(kind);
      g.group.scale.setScalar(
        kind === 'runner' ? 0.8 : kind === 'armored' ? 1.1 : 1
      );
      world.dyn.add(g.group);
      this.geese.push({ m: g.group, kind, t: -i * 0.045 });
    }
  }

  update(dt: number, _time: number) {
    const w = this.world;
    this.geese.forEach((g) => {
      g.t += ((dt / 1000) * 1.3) / w.pathLen;
      if (g.t > 1.05) g.t -= 1.15;
      const ok = g.t >= 0 && g.t <= 1;
      g.m.visible = ok;
      if (!ok) return;
      const p = w.pointAt(g.t),
        tg = w.tangentAt(g.t);
      g.m.position.copy(p);
      g.m.rotation.y = Math.atan2(tg.x, tg.z);
      w.waddle(g.m, g.kind, g.t * w.pathLen);
    });

    this.ducks.forEach((d) => {
      d.cool -= dt;
      let best: (typeof this.geese)[number] | null = null,
        bd = 4;
      this.geese.forEach((g) => {
        if (!g.m.visible) return;
        const dd = g.m.position.distanceTo(d.p);
        if (dd < bd) {
          bd = dd;
          best = g;
        }
      });
      if (best) {
        const tgt = (best as (typeof this.geese)[number]).m;
        d.m.rotation.y = Math.atan2(
          tgt.position.x - d.p.x,
          tgt.position.z - d.p.z
        );
        if (d.cool <= 0) {
          d.cool = 650 + Math.random() * 300;
          this.shots.push({
            m: w.addProjectile(PROJECTILE_COLORS[d.k]!, 0.09, d.p),
            g: tgt,
            t: 0,
          });
        }
      } else d.m.rotation.y += (dt / 1000) * 0.5;
    });

    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i]!;
      s.t += dt / 220;
      s.m.position.lerp(
        new THREE.Vector3(s.g.position.x, 0.8, s.g.position.z),
        Math.min(1, s.t * 0.6 + 0.1)
      );
      if (s.t >= 1) {
        w.remove(s.m);
        this.shots.splice(i, 1);
      }
    }
  }
}
