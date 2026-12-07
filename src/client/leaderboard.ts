import Phaser from 'phaser';
import { context, navigateTo } from '@devvit/web/client';
import {
  W,
  H,
  PORTRAIT,
  FONT,
  MODAL,
  px,
  modal,
  boardLines,
  woodButton,
  SFX,
  Store,
  type Score,
} from './shared';
import type {
  LeaderboardResponse,
  ScoreEntry,
  ShareResponse,
  Standing,
  SubmitScoreRequest,
  SubmitScoreResponse,
} from '../shared/api';
import { dailyForPost } from './daily';
import { challengeTag } from '../shared/daily';

/** Result of an API call: the parsed body, or the HTTP status (0 = network failure). */
type Result<T> =
  { ok: true; data: T } | { ok: false; status: number; message: string };

async function call<T>(path: string, body?: unknown): Promise<Result<T>> {
  try {
    const res = await fetch(
      path,
      body === undefined
        ? undefined
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
    );
    const json = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: json as T };
    return {
      ok: false,
      status: res.status,
      message: (json as { message?: string }).message ?? 'Request failed',
    };
  } catch {
    return { ok: false, status: 0, message: 'Offline' };
  }
}

export const submitScore = (run: SubmitScoreRequest) =>
  call<SubmitScoreResponse>('/api/score', run);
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
export const fmtRun = (s: { round: number; won: boolean; lives?: number }) =>
  s.won ? '♥' + (s.lives ?? 0) : 'R' + s.round;

const row = (e: ScoreEntry) =>
  (e.rank + '.').padEnd(3) +
  (e.username.length > 13 ? e.username.slice(0, 12) + '…' : e.username).padEnd(
    14
  ) +
  fmtRun(e).padStart(4) +
  String(e.kills).padStart(6) +
  (e.streak > 1 ? ' 🔥' + e.streak : '');

/** Reddit's compose page with the challenge filled in. The player reviews and sends it from their own account. */
function challengeUrl(
  target: ScoreEntry,
  me: Standing | null,
  myName: string | null
): string {
  const ch = dailyForPost();
  let post = '';
  try {
    post = context.postId
      ? `https://www.reddit.com/comments/${context.postId.replace(/^t3_/, '')}`
      : '';
  } catch {
    /* not inside Devvit */
  }
  const mineLine = me ? ` My best: ${fmtRun(me)}, ${me.kills} geese.` : '';
  const body =
    `Hi u/${target.username}! ${myName ? `It's u/${myName}. ` : ''}I'm challenging you on Duck Defense ${challengeTag(ch)} ` +
    `(${ch.twist.name} on ${ch.map.name}).${mineLine} You're #${target.rank} on the board (${fmtRun(target)}, ${target.kills} geese). Can you beat me?${post ? ` ${post}` : ''}`;
  return (
    `https://www.reddit.com/message/compose/?to=${encodeURIComponent(target.username)}` +
    `&subject=${encodeURIComponent(`Duck Defense ${challengeTag(ch)} challenge`)}&message=${encodeURIComponent(body)}`
  );
}

const mine = (label: string, s: Standing | null) =>
  s ? `${label} #${s.rank} (${fmtRun(s)}, ${s.kills})` : `${label} -`;

/** Leaderboard modal: this daily post and all-time side by side (stacked in portrait), your ranks below. */
export function showLeaderboard(s: Phaser.Scene, onClose?: () => void) {
  const c = modal(s, 'Leaderboard', 'Loading…', true, onClose);
  const body = c.list[3] as Phaser.GameObjects.Text;
  const ch = dailyForPost(); // the board is always this post's daily

  const load = () =>
    void fetchBoard().then((res) => {
      if (!c.active) return; // closed while loading
      if (!res.ok) {
        body.setText(
          `${res.status === 0 ? "You're offline." : 'The leaderboard is having trouble.'}\nScores on this device:\n\n${boardLines()}`
        );
        const retry = woodButton(
          s,
          W / 2,
          H / 2 + MODAL.h / 2 - 100,
          180,
          44,
          'Retry',
          () => {
            SFX.click();
            retry.destroy();
            body.setText('Loading...');
            load();
          }
        );
        c.add(retry);
        return;
      }
      const d = res.data;
      body.setText('');
      const top = H / 2 - MODAL.h / 2;
      const col = (x: number, y: number, title: string, rows: ScoreEntry[]) => {
        const head = s.add
          .text(x, y, title, {
            fontFamily: FONT,
            fontSize: px(19),
            fontStyle: 'bold',
            color: '#ffd34d',
          })
          .setOrigin(0.5, 0);
        const list = s.add
          .text(
            x,
            y + 29,
            rows.length
              ? rows.map(row).join('\n')
              : 'No scores yet.\nBe the first!',
            {
              fontFamily: 'monospace',
              fontSize: px(14),
              color: '#fff3d6',
              lineSpacing: 6,
            }
          )
          .setOrigin(0.5, 0);
        c.add([head, list]);
        // tap a row to pick that player; the Challenge button below then opens a prefilled message to them
        const lh = (list.height + 6) / Math.max(1, rows.length);
        rows.forEach((e, i) => {
          if (e.username === d.username) return;
          const hit = s.add
            .rectangle(
              x,
              y + 29 + lh * i + lh / 2,
              Math.max(list.width, 220),
              lh,
              0xffffff,
              0
            )
            .setInteractive({ useHandCursor: true });
          hit.on('pointerover', () => hit.setFillStyle(0xffffff, 0.12));
          hit.on('pointerout', () =>
            hit.setFillStyle(0xffffff, picked === e ? 0.2 : 0)
          );
          hit.on('pointerdown', () => {
            SFX.click();
            pick(e);
          });
          c.add(hit);
        });
      };
      let picked: ScoreEntry | null = null;
      const challengeY = top + MODAL.h - (PORTRAIT ? 150 : 130);
      const hint = s.add
        .text(W / 2, challengeY, 'Tap a player to challenge them.', {
          fontFamily: FONT,
          fontSize: px(14),
          color: '#fff3d6',
        })
        .setOrigin(0.5);
      let button: Phaser.GameObjects.Container | null = null;
      const pick = (e: ScoreEntry) => {
        picked = e;
        hint.setVisible(false);
        button?.destroy();
        const label = `Challenge u/${e.username.length > 14 ? e.username.slice(0, 13) + '…' : e.username}`;
        button = woodButton(s, W / 2, challengeY, 300, 44, label, () => {
          SFX.click();
          try {
            navigateTo(challengeUrl(e, d.me.daily, d.username));
          } catch {
            hint
              .setText('Could not open the message. Try again.')
              .setVisible(true);
          }
        });
        c.add(button);
      };
      c.add(hint);
      if (PORTRAIT) {
        col(W / 2, top + 78, `${challengeTag(ch)} · ${ch.map.name}`, d.daily);
        col(W / 2, top + 312, 'All-time', d.allTime);
      } else {
        col(
          W / 2 - 146,
          top + 75,
          `${challengeTag(ch)} · ${ch.map.name}`,
          d.daily
        );
        col(W / 2 + 146, top + 75, 'All-time', d.allTime);
      }
      const sep = PORTRAIT ? '\n' : '   ';
      const you = d.username
        ? `u/${d.username}${sep}${mine('Today', d.me.daily)}   ${mine('All-time', d.me.allTime)}`
        : 'Log in to Reddit to get on the board';
      c.add(
        s.add
          .text(W / 2, top + MODAL.h - 88, you, {
            fontFamily: FONT,
            fontSize: px(15),
            fontStyle: 'bold',
            color: '#cfe8c8',
            align: 'center',
          })
          .setOrigin(0.5)
      );
    });
  load();
  return c;
}
