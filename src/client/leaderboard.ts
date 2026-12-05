import Phaser from 'phaser';
import { W, H, PORTRAIT, FONT, MODAL, px, modal, boardLines, Store, type Score } from './shared';
import type {
  LeaderboardResponse, ScoreEntry, ShareResponse, Standing, SubmitScoreRequest, SubmitScoreResponse,
} from '../shared/api';
import { dailyForPost } from './daily';

/** Result of an API call: the parsed body, or the HTTP status (0 = network failure). */
type Result<T> = { ok: true; data: T } | { ok: false; status: number; message: string };

async function call<T>(path: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(path, body === undefined ? undefined : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: json as T };
    return { ok: false, status: res.status, message: (json as { message?: string }).message ?? 'Request failed' };
  } catch {
    return { ok: false, status: 0, message: 'Offline' };
  }
}

export const submitScore = (run: SubmitScoreRequest) => call<SubmitScoreResponse>('/api/score', run);
export const shareScore = () => call<ShareResponse>('/api/share', {});
const fetchBoard = () => call<LeaderboardResponse>('/api/leaderboard');

/** Fallback when the server is unreachable (e.g. local preview): keep the run on this device. */
export function saveLocal(run: SubmitScoreRequest) {
  const s = Store.get<Score[]>('duck_scores', []);
  s.push({ name: 'You', round: run.round, kills: run.kills });
  s.sort((a, b) => b.round - a.round || b.kills - a.kills);
  Store.set('duck_scores', s.slice(0, 10));
}

/** "R7" for a loss, "♥14" (lives left) for surviving every round. */
export const fmtRun = (s: { round: number; won: boolean; lives?: number }) => (s.won ? '♥' + (s.lives ?? 0) : 'R' + s.round);

const row = (e: ScoreEntry) =>
  (e.rank + '.').padEnd(3) + (e.username.length > 13 ? e.username.slice(0, 12) + '…' : e.username).padEnd(14) +
  fmtRun(e).padStart(4) + String(e.kills).padStart(6) + (e.streak > 1 ? ' 🔥' + e.streak : '');

const mine = (label: string, s: Standing | null) => (s ? `${label} #${s.rank} (${fmtRun(s)}, ${s.kills})` : `${label} -`);

/** Leaderboard modal: this daily post and all-time side by side (stacked in portrait), your ranks below. */
export function showLeaderboard(s: Phaser.Scene, onClose?: () => void) {
  const c = modal(s, 'Leaderboard', 'Loading…', true, onClose);
  const body = c.list[3] as Phaser.GameObjects.Text;
  const ch = dailyForPost();                                 // the board is always this post's daily

  void fetchBoard().then(res => {
    if (!c.active) return;                                   // closed while loading
    if (!res.ok) { body.setText('Leaderboard unavailable.\nScores on this device:\n\n' + boardLines()); return; }
    const d = res.data;
    body.setText('');
    const top = H / 2 - MODAL.h / 2;
    const col = (x: number, y: number, title: string, rows: ScoreEntry[]) => {
      const head = s.add.text(x, y, title, {
        fontFamily: FONT, fontSize: px(19), fontStyle: 'bold', color: '#ffd34d',
      }).setOrigin(0.5, 0);
      const list = s.add.text(x, y + 29, rows.length ? rows.map(row).join('\n') : 'No scores yet.\nBe the first!', {
        fontFamily: 'monospace', fontSize: px(14), color: '#fff3d6', lineSpacing: 6,
      }).setOrigin(0.5, 0);
      c.add([head, list]);
    };
    if (PORTRAIT) {
      col(W / 2, top + 78, `Daily #${ch.day} · ${ch.map.name}`, d.daily);
      col(W / 2, top + 312, 'All-time', d.allTime);
    } else {
      col(W / 2 - 146, top + 75, `Daily #${ch.day} · ${ch.map.name}`, d.daily);
      col(W / 2 + 146, top + 75, 'All-time', d.allTime);
    }
    const sep = PORTRAIT ? '\n' : '   ';
    const you = d.username
      ? `u/${d.username}${sep}${mine('Today', d.me.daily)}   ${mine('All-time', d.me.allTime)}`
      : 'Log in to Reddit to get on the board';
    c.add(s.add.text(W / 2, top + MODAL.h - 88, you, {
      fontFamily: FONT, fontSize: px(15), fontStyle: 'bold', color: '#cfe8c8', align: 'center',
    }).setOrigin(0.5));
  });
  return c;
}
