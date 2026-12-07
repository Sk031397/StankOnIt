# Duck Defense

A 3D tower-defense game for Reddit, built on [Devvit Web](https://developers.reddit.com/). Geese march across a pond-side island; place ducks to pop them before they reach the end. Survive 5 rounds, each on its own map layout.

## How it plays

- First-time players get a step-by-step hint (pick a duck, place it, press Start, upgrade), with a Skip link.
- Pick a duck from the panel, then tap the grass to place it (not on the path).
- Press **Start** to send a round of geese. Each goose popped earns coins. You have 20 lives: each goose that gets through costs 1, a boss costs 5.
- **Power-ups:** from round 2 some geese carry one, marked by a glowing ring and an icon: ⚡ Sprint (50% faster), 🛡️ Shield (absorbs the first 1.5 damage), 💚 Regen (heals itself) and 📣 Honk (speeds up geese around it). They are seeded by date and round, so everyone on a daily post faces the same ones.
- **Gate and lemonade stand:** every wave enters through a themed gate (a bobbing arrow marks it while you plan, and a green dot on the minimap) and steps out of it onto the road, which ends at the lemonade stand. Each goose that reaches the stand lunges at it, costs a life, and breaks a piece off it (sign, awning, jug, lemons, posts...). At 0 lives the stand collapses and the run is over. Between rounds a **Repair** button floats beside the stand: it rebuilds the lives the stand lost in the round you just played, for 35 coins each. Damage you leave unrepaired when you press Start is permanent. If you survive every round your ducks rebuild the stand as they march over to it.
- **Retry a failed round:** if you lose, the Game Over screen offers **Retry Round N**, which puts your coins, lives, stand and every duck back as they were just before that round and plays it again on the same map. You can still start over from round 1. The round counter reads 1 before the first round starts, and always shows the round you are about to play or are playing. Each failed attempt is saved as its own run on the leaderboards, and only your best run counts.
- Four ducks: **Quack** (balanced), **Bread** (heavy hits), **Frost** (rapid fire), **Laser** (long range, big damage).
- Geese peck any duck standing within about 56 pixels of the path (boss geese hit harder). A hurt duck shows a health bar, upgrading heals it to full, and a duck that reaches 0 health is destroyed for good: it is removed and the coins spent on it are lost. Ducks set back from the path stay safe.
- Tap a placed duck to **upgrade** it (up to Lv 3: +1 damage, +15% range, 15% faster each level) or **sell** it for 60% of what you spent.
- Three kinds of geese: regular geese, **Runners** from round 2 (fast, fragile) and **Armored** geese from round 3 (tough, every hit does half a point less), plus a boss.
- Drag to orbit the camera, pinch or scroll to zoom, or switch to a top-down view. Works in portrait on phones and landscape on desktop.
- A north-up **minimap** in the corner shows the whole island: path, ducks, geese (boss ringed in red), the selected duck's range and which side the camera is looking from. Tap it to collapse it to a small button.

## Daily challenge

Every day at 09:00 UTC (or the hour a moderator picks in the schedule form) the app posts **Duck Defense Daily #N** to the subreddit. Each day's rules are generated from its date, so everyone on that post plays the same challenge:

- One rule twist, e.g. _Goose Rush_ (faster geese, bigger payouts), _Bread Shortage_ (no Bread ducks), _Quack Attack_ (Quack ducks only).
- A boss goose every 3 to 4 rounds, and always in round 5.
- A small daily shift in goose health and speed.

Older posts keep their own day's rules.

## Levels

Four worlds, each with its own look and a signature rule (Picnic Basket, Black Ice, Hot Sand, Night Watch). A world has 5 rounds and every round is played on a different map layout, 20 in all, each with its own path, pond, trees and lemonade stand spot. Between rounds the island changes. A banner at the start of each round names the new map, and any duck the new road, pond or stand now covers pulses amber. Tap a duck and press **Move**, then tap a free spot (green ring) to move it for free; this works for every duck between rounds. Ducks still on the new road when you press Start are picked up and refunded in full. The worlds: **Pond Park**, **Frosty Fen** (snow and a frozen lake), **Desert Oasis** (cacti and palms) and **Moonlit Meadow** (lamps, fireflies, stars). Each is harder than the last: shorter paths and tougher geese (health ×1.0 / 1.1 / 1.2 / 1.3).

- Each daily post uses one map in a fixed rotation, so consecutive days always differ and everyone on a post plays the same map.
- **Levels** on the splash screen lets players practice any unlocked map with standard rules. Practice runs never reach a leaderboard.
- Pond Park is always open; reaching round 4 on a map unlocks the next. Daily runs count too. Progress is stored on the device.
- Layouts live in `src/shared/maps.ts` (five per world; most scenery is placed from a seed). After editing one, run `node --experimental-strip-types tools/check-maps.mjs` to check the path stays on the island, clear of the pond, trees and itself, and leaves enough room to build.

## Community

- **Leaderboards:** a board per daily post and an all-time board under Reddit usernames. Wins rank first (by lives left, then geese popped), then losses by round reached and geese popped. Each player keeps their best run.
- **Community goal:** every run on a daily post adds its geese and ducks to the subreddit's total, shown on the splash as "r/sub today: 3,412 / 5,000 geese popped · 128 ducks deployed". The goal is about 15% above the previous day's total (5,000 on the first day, never below 2,000), so it stays reachable for small and large subreddits.
- **Daily streaks:** playing the daily on consecutive days builds a 🔥 streak, shown on the splash, the Game Over screen and the leaderboard. Streak rewards are cosmetic so the leaderboard stays fair: 🎉 party hats at 2 days, 👑 crowns at 4, ✨ golden ducks at 7. Rewards stay unlocked once earned.
- **Yesterday's recap:** each new daily post records how the previous day went (players, community total vs goal, top 3). The splash shows it, and the stickied score thread opens with **yesterday's champions**: username, result and map.
- **Comment my score:** after a run, a player can post their result as a reply to the post's stickied score thread, from their own account. Only on an explicit tap, once per post.

## Challenge posts

- Any member can use the subreddit menu item **Create a Duck Defense challenge**: pick a world, a twist (or "Surprise me") and an optional message. The app makes a new post of the same game with its own leaderboard and its own community boss (2,000 HP), and takes the creator to it.
- Scores on a challenge count toward the all-time leaderboard, but challenges never build or extend daily streaks.
- Limits: 3 challenges per player and 30 per subreddit each UTC day.

## Your subreddit's identity

- **Names from your community:** the lemonade stand sign reads "r/yoursub Lemonade", the weekly boss is "The Great r/yoursub Goose", and every other day's boss is named after the previous day's champion ("u/name's Goose").
- **Make Duck Defense yours** (moderator menu): set the boss name, the stand sign, a theme line shown on the title screen, rename up to three twists with your own names and descriptions, and switch on champion flair. New posts copy these settings when they are made, so older posts keep their look.
- **Vote on tomorrow's twist:** each daily post gets three twist comments from the app. The one with the most upvotes (at least one beyond the app's own, and no tie) becomes the next day's twist, and the splash says "Voted in by the community!". A moderator's own choice in the schedule form always wins.
- **Hall of Fame** (button on the title screen): the last ten daily champions and the players who have won the most days. If champion flair is on, the day's winner gets the flair "Goose Slayer". The app needs moderator permission to set flair; if it lacks it, the flair is skipped and the error is logged.
- **Holiday twists:** on New Year's Day, Valentine's Day, April Fools, July 4, Halloween and Christmas the day's twist is replaced by a themed one (New Year Rush, Love Honk, Goose Day, Fireworks Night, Spooky Honk, Duck-mas).
## Moderator tools


- Subreddit menu **Create Duck Defense example posts**: makes a Weekly post (the most recent weekly day), a Daily post (the most recent ordinary day) and a Challenge post, so new players and reviewers have something to open. Pressing it again does not duplicate them.- Subreddit menu **Open today's Duck Defense daily**: creates today's post, or opens it if it already exists.
- Installing the app creates today's post and its score thread.
- The scheduler runs every hour and creates today's post once its hour (09:00 UTC by default) has come. It creates each daily post with yesterday's recap and posts the stickied score thread with yesterday's champions.

## Development

Requires Node 24 (see `.nvmrc`).

| Command              | What it does                                |
| -------------------- | ------------------------------------------- |
| `npm run dev`        | Playtest live on Reddit (`devvit playtest`) |
| `npm run build`      | Build client and server                     |
| `npm run test:types` | Type-check all projects                     |
| `npm run lint`       | ESLint                                      |
| `npm run deploy`     | Type-check, lint, and upload a new version  |
| `npm run launch`     | Deploy and publish for review               |
| `npm run login`      | Log the CLI into Reddit                     |

### Balance

All gameplay numbers live in `src/shared/balance.ts`. `node --experimental-strip-types --no-warnings tools/balance-sim.mjs` plays every map with an optimising bot and a random-placement bot using the same formulas and path geometry, and reports wins, lives left and how far a casual player gets. `SIM_TUNE='{"hp":{"perRound":1}}'` tries a variant without editing the file.

### Layout

- `src/client/`: Phaser HUD (`splash.ts`, `game.ts`) over a Three.js scene (`world.ts`), plus leaderboard UI and Journeys telemetry.
- `src/server/`: Hono routes for the leaderboard and score comments (`routes/api.ts`), daily post creation (`core/post.ts`), the scheduler, install trigger, and menu.
- `src/shared/`: daily challenge generation (`daily.ts`), maps (`maps.ts`), balance numbers (`balance.ts`), streaks and community goal (`community.ts`) and API types (`api.ts`), shared by client and server.

Built with Devvit, Vite, Phaser, Three.js, Hono and TypeScript. Started from the [Devvit Phaser template](https://github.com/phaserjs/template-vite-ts).
