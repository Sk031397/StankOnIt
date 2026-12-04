import { requestExpandedMode } from '@devvit/web/client';

const $ = (id: string) => document.getElementById(id)!;

$('start-button').addEventListener('click', (e) => requestExpandedMode(e, 'game'));
$('leaderboard-button').addEventListener('click', (e) => requestExpandedMode(e, 'leaderboard'));
$('howto-button').addEventListener('click', () => ($('howto') as HTMLDialogElement).showModal());
$('howto-close').addEventListener('click', () => ($('howto') as HTMLDialogElement).close());
