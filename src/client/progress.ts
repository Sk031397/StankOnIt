import { Store } from './shared';
import { MAPS, UNLOCK_ROUND, type MapDef } from '../shared/maps';

/**
 * Level progress on this device: the best round reached on each map, from daily or practice runs.
 * Pond Park is always open; each next map unlocks at UNLOCK_ROUND on the one before it.
 */
const KEY = 'duck_levels';
type Progress = Record<string, number>;

const load = () => Store.get<Progress>(KEY, {});

export const bestRound = (id: string) => load()[id] ?? 0;

export function isUnlocked(map: MapDef) {
  const i = MAPS.indexOf(map);
  return i <= 0 || bestRound(MAPS[i - 1]!.id) >= UNLOCK_ROUND;
}

/** Record a finished run; returns the map this run unlocked, if any. */
export function recordRun(map: MapDef, round: number): MapDef | null {
  const p = load();
  const before = MAPS.filter(isUnlocked);
  if (round > (p[map.id] ?? 0)) {
    p[map.id] = round;
    Store.set(KEY, p);
  }
  return MAPS.find((m) => isUnlocked(m) && !before.includes(m)) ?? null;
}
