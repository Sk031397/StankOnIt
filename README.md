# Duck Defense

A 3D tower-defense game for Reddit, built on [Devvit Web](https://developers.reddit.com/). Geese march across a pond-side island; place ducks to pop them before they reach the end. Survive 40 rounds.

## How it plays

- Pick a duck from the panel, then tap the grass to place it (not on the path).
- Press **Start** to send a round of geese. Each goose popped earns coins; geese that get through cost lives.
- Four ducks: **Quack** (balanced), **Bread** (heavy hits), **Frost** (rapid fire), **Laser** (long range, big damage).
- Tap a placed duck to **upgrade** it (up to Lv 3: +1 damage, +15% range, 15% faster each level) or **sell** it for 60% of what you spent.
- Three kinds of geese: regular geese, **Runners** from round 4 (fast, fragile) and **Armored** geese from round 8 (tough, every hit does half a point less), plus a boss.
- Drag to orbit the camera, pinch or scroll to zoom, or switch to a top-down view. Works in portrait on phones and landscape on desktop.
- A north-up **minimap** in the corner shows the whole island: path, ducks, geese (boss ringed in red), the selected duck's range and which side the camera is looking from. Tap it to collapse it to a small button.

## Daily challenge

Every day at 09:00 UTC the app posts **Duck Defense Daily #N** to the subreddit. Each day's rules are generated from its date, so everyone on that post plays the same challenge:

- One rule twist, e.g. *Goose Rush* (faster geese, bigger payouts), *Bread Shortage* (no Bread ducks), *Quack Attack* (Quack ducks only).
- A boss goose every 5 to 8 rounds.
- A small daily shift in goose health and speed.

Older posts keep their own day's rules.

## Levels

Four maps, each with its own path, scenery and look: **Pond Park**, **Frosty Fen** (snow and a frozen lake), **Desert Oasis** (cacti and palms) and **Moonlit Meadow** (lamps, fireflies, stars). Paths get shorter, and so harder, in that order.

- Each daily post uses one map in a fixed rotation, so consecutive days always differ and everyone on a post plays the same map.
- **Levels** on the splash screen lets players practice any unlocked map with standard rules. Practice runs never reach a leaderboard.
- Pond Park is always open; reaching round 10 on a map unlocks the next. Daily runs count too. Progress is stored on the device.
- Maps live in `src/shared/maps.ts`. After editing one, run `node --experimental-strip-types tools/check-maps.mjs` to check the path stays on the island, clear of the pond, trees and itself, and leaves enough room to build.

## Community

- **Leaderboards:** a board per daily post and an all-time board, ranked by round reached, then geese popped, under Reddit usernames. Each player keeps their best run.
- **Comment my score:** after a run, a player can post their result as a reply to the post's stickied score thread, from their own account. Only on an explicit tap, once per post.

## Moderator tools

- Subreddit menu **Open today's Duck Defense daily**: creates today's post, or opens it if it already exists.
- Installing the app creates today's post and its score thread.

## Development

Requires Node 24 (see `.nvmrc`).

| Command | What it does |
| --- | --- |
| `npm run dev` | Playtest live on Reddit (`devvit playtest`) |
| `npm run build` | Build client and server |
| `npm run test:types` | Type-check all projects |
| `npm run lint` | ESLint |
| `npm run deploy` | Type-check, lint, and upload a new version |
| `npm run launch` | Deploy and publish for review |
| `npm run login` | Log the CLI into Reddit |

### Layout

- `src/client/`: Phaser HUD (`splash.ts`, `game.ts`) over a Three.js scene (`world.ts`), plus leaderboard UI and Journeys telemetry.
- `src/server/`: Hono routes for the leaderboard and score comments (`routes/api.ts`), daily post creation (`core/post.ts`), the scheduler, install trigger, and menu.
- `src/shared/`: daily challenge generation (`daily.ts`) and API types (`api.ts`), shared by client and server.

Built with Devvit, Vite, Phaser, Three.js, Hono and TypeScript. Started from the [Devvit Phaser template](https://github.com/phaserjs/template-vite-ts).
