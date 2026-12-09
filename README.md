# Duck Defense

A daily 3D tower-defense game that lives in a subreddit post. Waves of geese march out of a gate and head for a lemonade stand; players place ducks along the road to pop them before the stand is wrecked. Every day brings a new post with its own rule twist, the whole community works together to beat a shared boss, and everyone's scores go on a leaderboard.

## Overview

**What it does.** The app adds an interactive game post type to a subreddit. Each day the app creates a **Duck Defense Daily** post (and a **Weekly** post every seventh day). Everyone who opens the same post plays the same challenge: the same world, the same twist and the same waves. Scores go on a per-post leaderboard and an all-time leaderboard under Reddit usernames. Every goose a player pops also damages the post's community boss, so the subreddit wins or loses together.

**Who it is for.** Subreddits that want a light, recurring community game, and the people in them: players who like a quick tower-defense run (about 5 to 10 minutes) on a phone or desktop, and moderators who want a daily post that brings people back without any upkeep.

**Critical operational notes**

- **Installing creates today's post** and its score thread. After that the app posts the next daily by itself, at a random hour each day. The pinned score thread on each daily says when the next one goes up.
- **Who posts what.** The _app account_ creates the daily, weekly, challenge and example posts, the stickied score thread, and three "vote for tomorrow's twist" comments on each daily post. A player's own account is used **only** when that player taps **Comment my score**, which posts their result as a reply to the score thread. Nothing is posted, commented or subscribed on a player's behalf automatically.
- **Moderator permission is optional.** If the app is a moderator it can sticky the score thread; without that the thread is simply not stickied.
- **No outside services.** The app does not fetch from external sites, does not use any AI model, and does not send players off Reddit. The only link it opens is Reddit's own message-compose page, and only when a player taps **Challenge** on the leaderboard, so the player reviews and sends that message themselves.
- **Free text is limited.** Players choose from lists (world, twist, outfit, duck). The only free text is typed by moderators in the settings form.
- **Anonymous usage events.** The app sends Devvit Journeys events (for example "round cleared", "duck placed") to Reddit's analytics. They contain no usernames or personal data.

## For moderators

Open the subreddit menu (the three dots, or the app menu on mobile). Items marked "mods" are only shown to moderators.

| Menu item | Who | What it does |
| --- | --- | --- |
| Open today's Duck Defense daily | mods | Creates today's post, or opens it if it already exists. |
| When is the next Duck Defense daily? | mods | Shows when today's and tomorrow's dailies go up, in your own timezone. |
| Make Duck Defense yours | mods | Set a boss name, the lemonade stand's sign, a theme line for the title screen, and rename up to three twists. Leave anything empty to keep the default. These settings are copied into each new post, so older posts keep their look. |
| Create Duck Defense example posts | mods | Makes one Weekly, one Daily and one Challenge post, so new visitors have something to open. Pressing it again does not duplicate them. |
| Create a Duck Defense challenge | everyone | Makes a new post of the same game on a world and twist the member chooses. It has its own leaderboard and its own community boss. Limits: 3 per player and 30 per subreddit each UTC day. |

By default, with no setup at all, the lemonade stand's sign reads "r/yoursub Lemonade", the weekly boss is "The Great r/yoursub Goose", and each other day's boss is named after the previous day's champion.

**Scheduling.** A scheduler task runs at the start of every hour. It creates today's post once that day's hour has come. Each day gets its own random hour (any time, 0:00 to 23:00 UTC), and the pinned score thread on each daily says when tomorrow's goes up. A missed run is caught up by the next one.

## How it plays

- Pick a duck from the panel, then tap the grass to place it (not on the road). The first game on a device runs a short guided tutorial (with a Skip link); **How to Play** shows four illustrated tips and can play the tutorial again.
- The title screen keeps to the essentials: the game name, today's daily and date, who it is for, community stats, **Play**, **How to Play**, **Leaderboard** and **More** (Levels, Locker, Hall of Fame).
- Press **Start** to send a round. The geese step out of a themed gate (a bobbing arrow marks it while you plan) and walk the road to the **lemonade stand**. Each goose that reaches it costs a life (a boss costs 5) and breaks a piece off the stand. At 0 lives the stand collapses and the run is over.
- **Repair.** Between rounds a Repair button floats beside the stand. It rebuilds the lives the stand lost in the round you just played, for 35 coins each. Damage you leave when you press Start is permanent.
- **Ducks.** Quack (balanced), Bread (heavy hits), Frost (rapid fire), Laser (long range, big damage).
- **Blast.** During a round, tap any duck and press the blast button: a shockwave hits every goose within that duck's range for big damage (6, plus 3 per upgrade level). Then that duck needs 15 seconds to recharge; the button counts down.
- **Shields.** Tap a duck and press the shield button to give it a shield bubble that takes the pecks before its own health (120 coins). Popping a goose that carries a power-up drops a free shield charge, shown under your coins. A duck pecked to 0 health is gone for good. Tap a placed duck to upgrade it (up to Lv 3, which also heals it), sell it for 60% of what you spent, or **Move** it for free between rounds.
- **Geese** peck any duck standing within about 56 pixels of the road. A duck at 0 health is destroyed for good, with no refund. There are regular geese, fast **Runners**, tough **Armored** geese (every hit does half a point less), and a boss. Some geese carry a power-up, shown by a glowing ring and an icon: Sprint (faster), Shield (absorbs damage), Regen (heals) and Honk (speeds up nearby geese).
- **5 rounds, 5 maps.** Every round is played on a different map layout. Between rounds the island changes; a banner names the new map, and any duck the new road covers pulses amber so you can move it. Ducks still on the road when you press Start are refunded in full.
- **Save and comment any time.** Between rounds, **Save score** puts your run so far (round reached and geese popped) on the leaderboards, and **Comment** posts it in the score thread from your account. The buttons hide while geese are on the road, so nothing distracts from the round. Saving the same run again never counts its geese twice toward the community boss,
- **Result card.** Each game ends on one card: the result, round and geese, rank, streak and boss progress, one main button (**Retry Round N** after a loss, **Play Again** after a win), **Leaderboard** and **Comment score**, small **Home** and **Start over** links, and a **Join r/yoursub for tomorrow's daily** prompt that subscribes the player only when they tap it.
- **Retry.** If you lose, the Game Over screen offers **Retry Round N**, which puts your coins, lives, stand and every duck back as they were just before that round, or **Home** to go back to the title screen. You can also start over from round 1, and you can still comment your score.
- **Worlds.** Pond Park, Frosty Fen (snow), Desert Oasis (cacti and palms) and Moonlit Meadow (lamps and fireflies), each harder than the last and each with a signature rule (Picnic Basket, Black Ice, Hot Sand, Night Watch). The **Levels** menu lets players play any unlocked world with standard rules, and those runs count on the leaderboards like any other. Reaching round 4 on a world unlocks the next one.
- **Controls.** Drag to orbit the camera, pinch or scroll to zoom, or switch to a top-down view. There is a pause button, a 1x/2x/3x speed button, a round preview, and a minimap showing the road, ducks, geese, the gate (green dot) and the stand (yellow square). The game opens full screen from the post.

## Community features

- **Daily twists.** Each day has one rule twist generated from its date (for example Front Page Rush: faster geese, bigger payouts; Bread Shortage: no Bread ducks). On New Year's Day, Valentine's Day, April Fools, July 4, Halloween and Christmas the twist is a themed holiday one.
- **Vote on tomorrow's twist.** Each daily post gets three twist comments from the app. The one with the most upvotes (at least one beyond the app's own, and no tie) becomes the next day's twist. 
- **Community boss.** Every goose a player pops is damage to the post's boss. Its health is about 15% above the previous day's total, so it stays reachable for small and large subreddits. The weekly boss has double health. Players who help defeat a boss earn rewards.
- **Leaderboards.** A board per post and an all-time board. Wins rank first (by lives left, then geese popped), then losses by round reached and geese popped. Each player keeps their best run. Tap a player's row, then **Play their world**, to open the world they set that score in; a banner shows their score before you start, and saving or finishing tells you whether you beat it.
- **Streaks and outfits.** Playing the daily on consecutive days builds a streak that unlocks cosmetic outfits (party hats, crowns, golden ducks, the Comet duck). Boss wins unlock the Comet duck and, on weekly posts, a halo. Outfits are cosmetic only, so the leaderboard stays fair. Choose your outfit and which duck wears it in the **Locker**.
- **Hall of Fame.** The last ten daily champions and the players who have won the most days.
- **Yesterday's recap and score thread.** Each new daily records how the previous day went, and the stickied score thread opens with yesterday's champions. Players can comment their score in that thread from their own account at any time: during a game with **Comment**, or on the Game Over screen with **Comment my score**. It is never automatic, and it says which account will post before you press it. Anyone who replies **yes** to a score comment takes that score on: the app replies to confirm, and their next **Play** on the post starts in that world with the challenge banner (it lasts a day). A player can comment as often as they like.

## Data and privacy

The app stores the following in Devvit's Redis storage, for this subreddit only. Nothing leaves Reddit.

- Per post: the leaderboard (Reddit usernames and best scores), the community boss totals and each player's damage, the score thread's comment id, and (for daily posts) which game day the post is for.
- Per player: their daily streak, unlocked and chosen outfit, which posts they have shared a score on, and short-lived rate-limit counters.
- Hall of Fame: the daily champion's username, result and map for each day.
- Moderator settings: the boss name, sign text, theme line and twist names.

**Accounts that no longer exist.** A daily task (03:30 UTC) checks a few players at a time, each about every two weeks, and clears the data of any account Reddit can no longer find: their scores on every board, outfit, streak, damage totals and Hall of Fame entries. An account must be missing on two checks a day apart before anything is removed. Suspended accounts look the same to the app, so they are cleared too. Technical problems are never treated as a deleted account.

**Deletions.** When a post is deleted, the app deletes its leaderboard, boss totals, score thread record, per-player records for that post, and that day's Hall of Fame entry. When a player deletes their score comment, the app forgets the share so they can post again. A player's best score on the all-time leaderboard is their own game result and stays.

**Reporting.** To report a problem with the app or a rule violation, message the app's developer through Reddit modmail or the contact link on the app's page in the Reddit Developer Platform directory.

## Development

Requires Node 24 (see `.nvmrc`).

| Command | What it does |
| --- | --- |
| `npm run dev` | Playtest live on Reddit (`devvit playtest`) |
| `npm run build` | Build client and server |
| `npm run test:types` | Type-check all projects |
| `npm run lint` | ESLint |
| `npm run test:unit` | Unit tests (waves, scores, streaks, seeds, text cleaning, maps) |
| `npm run test:server` | Server tests: the real routes, forms, menus and triggers against an in-memory Redis and a recording Reddit client (score checks, sharing, outfits, boss rewards, streaks, the twist vote, scheduling, challenges, customizing, the hall of fame, and deletion and account cleanup) |
| `npm run test:e2e` | Builds, then plays the real game in headless Chrome: title screen, a full round, the stand breaking and its repair, moving and refunding ducks on a new map, and retrying a lost round. Needs Google Chrome (or set `E2E_BROWSER=msedge`). |
| `npm run check:maps` | Check all 20 map layouts (on the island, clear of the pond and themselves, room to build) |
| `npm run sim` | Balance simulator: plays every world with an optimising bot and a random bot |
| `npm run deploy` | Type-check, lint, and upload a new version |
| `npm run launch` | Deploy and publish for review |
| `npm run login` | Log the CLI into Reddit |

**Balance.** All gameplay numbers live in `src/shared/balance.ts`. `SIM_TUNE='{"hp":{"perRound":1}}' npm run sim` tries a variant without editing the file. Per-world wave plans are in `src/shared/waves.ts`.

**Layout**

- `src/client/`: a Phaser HUD (`splash.ts`, `game.ts`) over a Three.js scene (`world.ts`), plus the leaderboard, Locker and Hall of Fame UI, and Journeys telemetry.
- `src/server/`: Hono routes for the leaderboard and score comments (`routes/api.ts`), daily and challenge post creation (`core/post.ts`), the scheduler, menu items, forms and deletion triggers.
- `src/shared/`: daily challenge generation (`daily.ts`), maps (`maps.ts`), balance numbers (`balance.ts`), wave plans (`waves.ts`), streaks, goals and identity (`community.ts`) and API types (`api.ts`), shared by client and server.
- `tests/`: unit tests, `tests/server` server tests (with `fake-devvit.ts` standing in for Devvit), and `tests/e2e` browser tests. `tools/`: the balance simulator, map checker, and the trimmed Phaser build the client uses (`phaser-lite.js`).

Built with Devvit, Vite, Phaser, Three.js, Hono and TypeScript. Started from the [Devvit Phaser template](https://github.com/phaserjs/template-vite-ts).
