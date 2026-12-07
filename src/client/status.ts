import { Store } from './shared';
import type { LoadoutRequest, StatusResponse } from '../shared/api';
import type { Cosmetic, Loadout, MainDuck } from '../shared/community';

const LOOK_KEY = 'duck_loadout';
let pending: Promise<StatusResponse | null> | null = null;

/** GET /api/status once per page (streak, community boss, yesterday, outfit). Null when offline / outside Devvit. */
export function fetchStatus(): Promise<StatusResponse | null> {
  pending ??= fetch('/api/status')
    .then((r) => (r.ok ? (r.json() as Promise<StatusResponse>) : null))
    .then((s) => {
      if (s?.loadout) rememberLook(s.loadout);
      return s;
    })
    .catch(() => null);
  return pending;
}

export type Look = { outfit: Cosmetic; main: MainDuck };

/** The outfit worn on this device's account, cached so ducks are dressed before the server answers. */
export const cachedLook = (): Look =>
  Store.get<Look>(LOOK_KEY, { outfit: 'none', main: 'all' });
export const rememberLook = (l: Look) =>
  Store.set(LOOK_KEY, { outfit: l.outfit, main: l.main });

/** Save the player's choice. Resolves to the saved loadout, or null if it could not be saved. */
export async function saveLook(req: LoadoutRequest): Promise<Loadout | null> {
  try {
    const res = await fetch('/api/loadout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req),
    });
    return res.ok ? ((await res.json()) as Loadout) : null;
  } catch {
    return null;
  }
}
