import { Store } from './shared';
import type { StatusResponse } from '../shared/api';
import type { Cosmetic } from '../shared/community';

const COSMETIC_KEY = 'duck_cosmetic';
let pending: Promise<StatusResponse | null> | null = null;

/** GET /api/status once per page (streak, community goal, yesterday). Null when offline / outside Devvit. */
export function fetchStatus(): Promise<StatusResponse | null> {
  pending ??= fetch('/api/status')
    .then(r => (r.ok ? (r.json() as Promise<StatusResponse>) : null))
    .then(s => { if (s?.streak) rememberCosmetic(s.streak.reward); return s; })
    .catch(() => null);
  return pending;
}

/** The streak cosmetic earned on this device's account, cached so ducks are dressed before the server answers. */
export const cachedCosmetic = (): Cosmetic => Store.get<Cosmetic>(COSMETIC_KEY, 'none');
export const rememberCosmetic = (c: Cosmetic) => Store.set(COSMETIC_KEY, c);
