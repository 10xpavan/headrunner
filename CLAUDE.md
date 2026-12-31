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
- Look (owner's latest update, 2026-12-31): **colourful, polished "real game" theme**, not minimal. Chosen theme: neon hyperspace racer. A sleek ship flies through a neon-grid tunnel; glowing gradient gate panels; gold gems; bloom glow; upbeat tropical-house / future-bass music. Cubes and pixel art are dropped. Never use assets, characters or names from existing games.
- The camera follows the player's lane smoothly (the view moves left and right with them).
- Graphics quality adapts by itself: glow (bloom) turns off, then resolution drops, if the frame rate is low. `?quality=low` forces low.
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

- **Position control (owner's update, 2026-12-31):** head left, centre or right puts the player directly in that lane (far left to far right is one movement). Dead zone in `src/head/gestures.ts` (`POS_ENTER` 0.55, `POS_LEAVE` 0.35, 60 ms confirm) so it never flickers. The game turns it on (`position: true` in `src/game3d/head.ts`); the head test page still uses one-move-per-tilt. Walls needing a two-lane move get extra time (`World.pickNext`). Up = jump, down = slide stay gestures.
- One move per gesture for jump and slide. Keyboard and swipe always work.
- Guided calibration before the first run, with a practice of each move, and one-tap recalibrate.
- Auto-pause if the face is lost or the tab is hidden, then 3-2-1 to resume.
- Hands-free start and restart that can't trigger by accident.
- Must work with glasses and in dim light; tell the owner how to test that.

## Music (owner's update, 2026-12-31)

- 2016-nostalgia upbeat vibe (tropical house, future bass). Only tracks free for games incl. commercial use, credited in CREDITS.md; no copyrighted songs. Chosen: original tracks synthesised in code (`src/game3d/music.ts`).
- Default: one upbeat track on a smooth loop.
- Each clean wall pass plays a musical hit on the beat. Energy rises with speed.
- **Mix mode** toggle (off by default; start screen, game over and pause menu; remembered in `nodrunner.mixMode`): every `MIX_EVERY` (8) clean passes, a beat-matched crossfade with a filter sweep into the next track, never a hard cut. "Add my songs" lives inside Mix mode: the player's own files are decoded and tempo-matched on the device (`src/game/bpm.ts`) and never uploaded.
- Keep the separate mute button (M key). Pause button and P/Esc open the pause menu.

## Privacy and safety (from the spec)

- Camera video never leaves the device. No personal data beyond a nickname.
- Head movements stay small. Show a break reminder after several runs.
- No rapid flashing effects.
