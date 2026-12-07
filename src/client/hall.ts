import Phaser from 'phaser';
import { H, MODAL, px, modal, woodButton, SFX } from './shared';
import type { HallResponse } from '../shared/api';

const row = (e: HallResponse['recent'][number]) =>
  `${e.date.slice(5)}  ${(e.username.length > 14 ? e.username.slice(0, 13) + '…' : e.username).padEnd(14)} ${(e.won ? 'WIN ' + e.lives : 'R' + e.round).padEnd(6)}${e.kills}`;

/** Hall of fame: the last ten daily champions and the players who have won the most days. */
export function showHall(s: Phaser.Scene) {
  const c = modal(s, 'Hall of Fame', 'Loading...', true);
  const body = c.list[3] as Phaser.GameObjects.Text;
  const load = () => {
    body.setText('Loading...');
    void fetch('/api/hall')
      .then((r) => (r.ok ? (r.json() as Promise<HallResponse>) : null))
      .catch(() => null)
      .then((d) => {
        if (!c.active) return; // closed while loading
        if (!d) {
          body.setText("Can't reach Reddit right now.");
          const retry = woodButton(s, s.scale.width / 2, H / 2 + MODAL.h / 2 - 100, 180, 44, 'Retry', () => {
            SFX.click(); retry.destroy(); load();
          });
          c.add(retry);
          return;
        }
        if (!d.recent.length) { body.setText('No champions yet.\nBe the first to top a daily leaderboard!'); return; }
        const wins = d.wins.length ? '\n\nMost days won:\n' + d.wins.map((w) => `u/${w.username}: ${w.wins}`).join('   ') : '';
        body.setText('Date   Champion       Result Geese\n' + d.recent.map(row).join('\n') + wins);
        body.setFontSize(px(14));
      });
  };
  load();
  return c;
}