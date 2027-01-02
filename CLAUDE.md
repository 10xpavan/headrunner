# Nod Runner: rules and plan for Claude

The spec is `spec.md` (updated 2026-12-31 with the owner's complete brief, which wins over anything older). Progress and how to resume are in `PROGRESS.md`. Read both at the start of a session.

## Who the user is and how to work

- The user (the owner) does not code or debug. Claude writes, runs, tests and fixes everything.
- Don't ask technical questions. Choose sensibly and say what was chosen in one line.
- When something needs the user (a password, a Cloudflare login, a payment, deleting something), explain it step by step in plain English.
- Keep everything free (free tiers, free assets, no paid services). Never ask for a card or a paid plan.
- Back up to the PUBLIC GitHub repo https://github.com/10xpavan/headrunner (`gh` is signed in as 10xpavan). Push after each commit. Keep README.md up to date so visitors know what the project is.
- The repo is public: never commit personal data (emails, real names, paths, device details, error reports pasted by the owner, keys or passwords). Commits use the GitHub noreply email (set in this repo's git config). Check `git log --format='%ae'` before pushing.
- The old repo `headrunner-old-private` must stay private; the owner may delete it.
- Errors must be visible on screen with a "Copy error report" button (`src/ui/errors.ts`). Every page calls `installErrorReporter()` first.

## Each stage

1. Build it.
2. Test it: unit tests (`bun run test`), typecheck (`bun run typecheck`), build (`bun run build`) and headless browser tests (`bun run e2e`, needs the dev server running). Fix all failures before showing the user.
3. Commit to git and push to GitHub.
4. Start the dev server (`bun run dev`, at http://127.0.0.1:5173), give the user the link and a plain-English list of exactly what to try.
5. Update `PROGRESS.md`, then wait for the user's feedback before starting the next stage.

## Build order (from the spec)

1. Head controls, calibration and webcam window.
2. Game with keyboard and swipe (Three.js).
3. Connect head controls and auto-pause.
4. Art, sound and effects.
5. Missions, unlocks and combos.
6. Put online (Cloudflare free plan), then leaderboard, daily challenge and sharing.

## Tech choices

- TypeScript, Vite (dev server and build), Three.js (3D game, with its bloom post-processing add-on), Bun (package manager, scripts, tests). Font: Orbitron (OFL) from @fontsource.
- Glow kept soft (owner, 2027-01-02: strong glow strained their eyes by 13,000 points): bloom strength 0.5, screen-edge flash on each pass at most 35%, no white-hot gate flare. Don't raise these.
- Look (owner's latest update, 2026-12-31): **colourful, polished "real game" theme**, not minimal. Chosen theme: neon hyperspace racer. A sleek ship flies through a neon-grid tunnel; glowing gradient gate panels; gold gems; bloom glow; upbeat electronic music. Cubes and pixel art are dropped. Never use assets, characters or names from existing games.
- The camera follows the player's lane smoothly (the view moves left and right with them).
- Graphics quality adapts by itself: glow (bloom) turns off, then resolution drops, if the frame rate is low. Phones (coarse pointer) start at medium (no glow) since 2027-01-01, as phones averaged ~30 fps vs ~59 on laptops. `?quality=high|medium|low` forces a level.
- Head tracking: MediaPipe Face Landmarker (`@mediapipe/tasks-vision`), running in the browser. The model is in `public/models/`. The wasm files are copied into `public/mediapipe/` by `bun run copy-wasm` (runs on install and on dev and build).
- `src/head/gestures.ts` holds the pure gesture logic (unit tested). `src/head/tracker.ts` handles the camera and MediaPipe. It tries the graphics card first and switches to the processor if detection is slow.
- Head settings the owner likes: tilt for left/right, both sensitivities 1.0. Down needs less speed than up (people duck more gently).
- `src/game/world.ts` holds the game rules with no drawing (unit tested, including a robot that must survive random tracks). Keep rules separate from drawing.
- Coordinates are mirrored, so "left" is always the player's left.
- Headless tests use a fake webcam video made by `scripts/make-test-video.ts` from MediaPipe's public test photo (in `tests/fixtures/`, gitignored, never shipped).

## Free assets and libraries (user's rules)

- Use free community resources (Kenney, OpenGameArt, GitHub) instead of building everything from scratch: well-maintained open-source libraries, GitHub examples, and free art, fonts and sounds (Kenney, OpenGameArt, itch.io). Prefer these to code-drawn art wherever a good free asset exists.
- Licences: prefer CC0. CC-BY, MIT and Apache are fine with credit.
- Skip anything with no licence, non-commercial terms or GPL terms, and anything copied from real games (such as Mario).
- Check each licence on its source page. List every item with its link and licence in `CREDITS.md`.
- Don't run scripts from unknown repos.
- Keep one consistent style (neon hyperspace) and keep downloads small.
- UPDATE (the owner, 2026-12-31): the owner has choice paralysis. Do NOT show style options; Claude picks the assets and fetches them. the owner may later supply replacements to swap in.
- Kenney and OpenGameArt block automated downloads; never work around that (no fake browser user agents). Use sources that allow automated fetching (GitHub releases and raw files, npm, Google Fonts), or generate original pixel textures and sounds in code.
- If a file must be downloaded by the user, give the link and say exactly where to put it.

## Core gameplay: tunnel and walls (owner's design, replaces the open track)

- The whole run is inside a closed, tight blocky tunnel (walls, floor, ceiling).
- Walls of blocks fill the tunnel except one opening: a side gap (change lane), a high gap (jump), a low gap (slide), sometimes straight ahead. Rules: `World.spawnGate` and `World.gates` in `src/game/world.ts`.
- A clean pass makes the opening's edges glow (colour of the move: blue lane, orange jump, magenta slide) with a sound; combos make it bigger. Hitting a wall is a crash unless shielded.
- Cramped and tense: low close camera, walls rushing past, speed lines, music that rises with speed, heartbeat at high speed, a small jolt on near misses.
- Each zone is a differently coloured tunnel (`src/game3d/zones.ts`). The next opening must be visible early enough to react with the head (walls are at least about 1.1 s apart, more when the opening moves two lanes).
- No rapid flashing (one smooth glow per pass) and no violent camera shake.

## Webcam window (user's requirements; built in stage 1, shown in the game from stage 3)

- Show the player's webcam feed in a small window in one corner during the game.
- Mirror it, so moving left looks like moving left.
- Make it react: a small marker on the face, and an arrow that lights up when LEFT, RIGHT, UP or DOWN registers.
- Show a clear warning if the face isn't found.
- It must never cover obstacles, coins or the score, in laptop landscape or phone portrait. Reserve layout space for it; don't overlay the play area.
- The player can hide it or make it smaller.
- The video stays on the device. Never record or upload it.
- Keep the game smooth with the preview on.

## Head controls (from the brief)

- Lanes: one lane per tilt (original). Position control (head position picks the lane) exists in `src/head/gestures.ts` (`position` setting) but is OFF: the owner tried it on 2026-12-31 and said it made steering worse. The lane-switch issue is to be solved later; don't turn it back on without asking.
- Up/down = head moving up/down plus nodding (tipping back/forward). The nod is the nose's distance below the eye line (`nod` feature, `NOD_WEIGHT` in `src/head/gestures.ts`), so it ignores sideways tilt. Added 2026-12-31 because nods were being missed.
- One move per gesture. Keyboard and swipe always work.
- Guided calibration before the first run, with a practice of each move, and one-tap recalibrate. Styled like the game, short words ("Tilt LEFT", "Nod UP"). The practice measures each player's natural tilt and fits the trigger to ~2/3 of it (7° to 13°, `tunedSensitivity`); phones start at sensitivity 1.3 (~10°) because phone players tilt less (owner, 2027-01-01: tilts weren't recognised on phones).
- Tutorial (`src/game/tutorial.ts`, owner 2027-01-01: "complex and messy"): a big coach card in the sky band (icon, "MOVE RIGHT" / "JUMP" / "SLIDE", how for the current controls, progress dots). Each wall stops just in front until the move is made (`waitZ`, once per wall). Score, gems and pop-ups are hidden during it. With head controls on it always teaches head moves (a smiley acts them out), whatever was pressed to start.
- Auto-pause if the face is lost or the tab is hidden, then 3-2-1 to resume.
- Hands-free start and restart that can't trigger by accident.
- Must work with glasses and in dim light; tell the owner how to test that. Dim light (owner, 2027-01-01: tilt response was bad): tilt comes from whole-eye centres (4 points per eye, `roll`); when the picture is darker than 70/255 the tracker sees a brightened copy (canvas filter; the preview is untouched) and the points are smoothed with a One Euro filter (`SampleSmoother`); confidence limits 0.4. In good light behaviour is unchanged.
- Starting head controls (2027-01-01, owner found it slow): the camera question is asked first while the face tracker (~7 MB compressed) downloads at the same time; on laptops, and for players who used head controls before, the tracker is fetched in the background from the home screen; `public/_headers` keeps it cached for a week (if @mediapipe/tasks-vision is upgraded, rename the folder). In app browsers (Instagram, Facebook, etc.) a message says to open the link in Chrome/Safari.

## Music (owner's updates, 2026-12-31)

- Only music licensed for free use in games incl. commercial use, credited in CREDITS.md. No copyrighted songs, even if the owner asks for trending Instagram/film songs (explain kindly: those belong to labels; players can add their own copies with MY SONGS).
- Built in: Kevin MacLeod tracks from incompetech.com (CC BY 4.0; its `pieces.json` gives licence and credit per track; the site allows automated downloads). Listed in `src/game3d/tracks.ts`, files in `public/music/` (96 kbps). ccMixter refuses automated downloads (403) and Free Music Archive's robots.txt blocks AI fetchers: don't use them.
- Mashup is ON by default (owner, 2026-12-31). With it off: one track on a smooth loop. Each clean pass plays a hit on the beat. Energy rises with speed.
- Mashup toggle (on by default, remembered in `nodrunner.mashup`) next to the sound button and in the menu panel: every `MIX_EVERY` (8) clean passes, a beat-matched crossfade with a filter sweep, never a hard cut.
- MY SONGS: the player's own files, saved on the device in IndexedDB (`src/game3d/songstore.ts`), never uploaded; once added, only they play. Tempo found by `src/game/bpm.ts`.
- Keep the separate mute button (M key). Pause button and P/Esc open the pause menu.

## Gamification (owner-approved, 2026-12-31; white hat only: no loot boxes, countdown timers, streak punishment or FOMO)

- Evolved UI (`src/game/reveal.ts`): a first visit shows only Play; missions/hangar/rank after run 1, daily/leaderboard/songs after run 2, with NEW! tags. The first mission is an easy one.
- Pilot rank (`src/game/rank.ts`): points every run; each rank gives a reward (gems, trails, ships; boosters at rank 4).
- Treasure drone and golden walls (rules in `World`): the drone flies in the next opening's lane and only gets closer while you stay in its lane; golden walls (about 6%) count double. The owner didn't understand the drone (2027-01-01), so while it's on screen a hint says "Gold drone! Move left/right to follow it" / "Stay in its lane"; it shrinks away instead of flickering.
- Ghost race (`src/game/ghost.ts`): share links carry `gs` (course seed) and `g` (packed moves); friends race a see-through ghost. The daily races your own best daily run. Courses depend only on the seed (`World.sd`), never on frame rate.
- Boosters (`src/game/boosters.ts`): Turbo start / Shield / Mega magnet, one free a day, others cost gems; never in the daily challenge.

## Stage 6: online (Cloudflare free plan)

- Hosting: Cloudflare Pages project `usehead` (https://usehead.pages.dev, renamed from nod-runner on 2027-01-01 at the owner's request), static `dist/` + Pages Functions in `functions/` + a D1 database `nod-runner-scores` (binding `DB`, schema in `migrations/`). Settings in `wrangler.toml`.
- Wrangler is a dev dependency and needs Node, which this machine lacks: run it through Bun with `bun run cf <command>` (works for login, d1 and deploy). `wrangler pages dev` does NOT work under Bun, so the server is unit-tested with Bun's SQLite as a stand-in (`tests/unit/scores-api.test.ts`) and the game UI is browser-tested with a simulated server (scripts/e2e-game.ts section 3d).
- The old project `nod-runner` only forwards to usehead.pages.dev (a `_redirects` file deployed from a scratch folder, so no functions or database go with it). Keep it so shared links keep working.
- Deploy: `bun run deploy` (builds, applies migrations to the real database, uploads). Live since 2027-01-01. After a deploy, run `bun run smoke-live` (browser check of the live site; blocks score sending). Never leave test scores on the real board: delete them with `bun run cf d1 execute nod-runner-scores --remote --command "DELETE ..."`.
- Shared rules in `src/game/online.ts`: impossible-score check, nickname check (2-16 chars, rude-word filter incl. Hindi), UTC day/week keys, daily seed. The server stores only nickname, score, distance, week, day and time; the flood limit is in memory only (no IP addresses stored).
- Game side in `src/game3d/online.ts`: leaderboard screen (this week / all time / today's challenge), nickname, auto-submit after each run (50+ points, not the tutorial), score card picture + "beat my score" link (`?beat=&by=&daily=`). Link preview picture `public/og.jpg` made by `scripts/make-og.ts`.

## Menus: keep it simple (owner, 2027-01-01: "be like Elon Musk, cut and remove stuff")

- Crash screen: only CRASHED / NEW BEST!, the big score, best + gems gained, finished missions (if any), Play again, a switch button ("🙂 Use head" / "⌨ Use keys instead"), Menu, and a small Share. Nothing else.
- ⚙ Settings (top bar, always there; pauses a run first): Controls Head / Keys-touch, "Head not responding? Set it up again", sound, mashup, my songs, privacy. The owner asked for it (2027-01-01) and for switching controls at any time.
- Home screen holds everything else: head / keyboard buttons, pilot rank, missions, boosters (rank 4+), Daily, Leaderboard, Hangar, My songs, music credit, privacy note. With head on, home offers "⌨ Use keys instead".
- Pause: Resume, plus "Head not responding? Set it up again" when head controls are on (this replaced the unclear "Redo head setup" button).
- Before adding anything to a screen, ask whether a new player needs it right now. If not, it goes on the home screen or nowhere.

## Player stats (owner, 2027-01-01; anonymous, no feedback button)

- One small record per run (or per visit that never reached a run): camera allowed/denied/failed, head setup done/abandoned/skipped, head/keys/touch, device type (from pointer + screen size only), average fps, run length, score, what ended it (lane/jump/slide wall, quit mid-run), played again, tutorial. Rules and summaries in `src/game/stats.ts`; game side `src/game3d/stats.ts` (sent with sendBeacon when the next run starts or the page is hidden/left); server `functions/api/stats.ts`; table in `migrations/0002_stats.sql` (only the UTC day, no times, no names/IDs/IPs). Rows older than 180 days are deleted. Added 2027-01-01 (`migrations/0003_stats_tracking.sql`, optional fields so old copies still validate): graphics level `gq`, and for head runs only: face lost count `lost`, tracker checks/s `tfps`, ms per check `tms`, picture brightness `light` (one number); -1 = not recorded.
- Limits: validation, 1 request per 2 s and 120 an hour per address (in memory only), at most 20,000 records a day (counter table) so the free D1 limits stay safe. Any failure is ignored by the game.
- Left out: anything not on exactly usehead.pages.dev (previews, local, `bun run share`), automated browsers, `?nostats`, and any device that has signed in to the stats page (`nodrunner.nostats` in localStorage). `bun run smoke-live` blocks the requests.
- Private page: https://usehead.pages.dev/stats (password = Cloudflare secret `STATS_PASSWORD` on project `usehead`; never commit it). To change it: `printf 'NEWPASSWORD' | bun --bun wrangler pages secret put STATS_PASSWORD --project-name usehead`, then `bun run deploy`. Five wrong tries lock an address out for 10 minutes.
- Privacy page `privacy.html` (linked from the home screen) describes exactly what is collected. Keep it in step with any change.

### "review the stats" (owner's command)

When the owner says "review the stats": run `bun run stats-review` (add a number of days, default 30, or `all`). Then tell the owner, in plain English:
1. The three biggest problems (where players drop off or struggle most), biggest first.
2. How confident you are in each, given the number of runs (under 20: too few to tell; under 100: a first hint; under 500: fairly reliable; more: reliable), with the ± margin.
3. What you'd change for each.
Then WAIT for the owner's approval before changing anything.

## Privacy and safety (from the spec)

- Camera video never leaves the device. No personal data beyond a nickname (the anonymous stats above hold nothing personal).
- Head movements stay small. Show a break reminder after several runs.
- No rapid flashing effects.
