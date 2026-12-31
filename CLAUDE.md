# Nod Runner: rules and plan for Claude

The spec is `Nod Runner version 1 spec.md`. Progress and how to resume are in `PROGRESS.md`. Read both at the start of a session.

## Who the user is and how to work

- The user (Pavan) does not code or debug. Claude writes, runs, tests and fixes everything.
- Don't ask technical questions. Choose sensibly and say what was chosen in one line.
- When something needs the user (a password, a Cloudflare login, a payment, deleting something), explain it step by step in plain English.
- Keep everything free (free tiers, free assets, no paid services).
- Errors must be visible on screen with a "Copy error report" button (`src/ui/errors.ts`). Every page calls `installErrorReporter()` first.

## Each stage

1. Build it.
2. Test it: unit tests (`bun run test`), typecheck (`bun run typecheck`), build (`bun run build`) and headless browser tests (`bun run e2e`, needs the dev server running). Fix all failures before showing the user.
3. Commit to git.
4. Start the dev server (`bun run dev`, at http://127.0.0.1:5173), give the user the link and a plain-English list of exactly what to try.
5. Update `PROGRESS.md`, then wait for the user's feedback before starting the next stage.

## Build order (from the spec)

1. Head controls test page. (`/headtest.html`)
2. Game with keyboard and touch.
3. Head controls connected to the game, with the webcam preview (see below).
4. Art, sound and effects.
5. Put it online (Cloudflare free plan) and get friends to try it.
6. Leaderboard (Cloudflare Workers + D1) and score sharing.

## Tech choices

- TypeScript, Vite (dev server and build), Phaser (game, from stage 2), Bun (package manager, scripts, tests).
- Head tracking: MediaPipe Face Landmarker (`@mediapipe/tasks-vision`), running in the browser. The model is in `public/models/`. The wasm files are copied into `public/mediapipe/` by `bun run copy-wasm` (runs on install and on dev and build).
- `src/head/gestures.ts` holds the pure gesture logic (unit tested). `src/head/tracker.ts` handles the camera and MediaPipe. It tries the graphics card first and switches to the processor if detection is slow.
- Coordinates are mirrored, so "left" is always the player's left.
- Headless tests use a fake webcam video made by `scripts/make-test-video.ts` from MediaPipe's public test photo (in `tests/fixtures/`, gitignored, never shipped).

## Free assets and libraries (user's rules)

- Use free community resources instead of building everything from scratch: well-maintained open-source libraries, GitHub examples, and free art, fonts and sounds (Kenney, OpenGameArt, itch.io). Prefer these to code-drawn art wherever a good free asset exists.
- Licences: prefer CC0. CC-BY, MIT and Apache are fine with credit.
- Skip anything with no licence, non-commercial terms or GPL terms, and anything copied from real games (such as Mario).
- Check each licence on its source page. List every item with its link and licence in `CREDITS.md`.
- Don't run scripts from unknown repos.
- Keep one consistent pixel style and keep downloads small.
- Before adding art, show the user 2 or 3 style options with previews and let them choose.
- If a file must be downloaded by the user, give the link and say exactly where to put it.

## Webcam preview in the game (user's requirements, stage 3)

- Show the player's webcam feed in a small window in one corner during the game.
- Mirror it, so moving left looks like moving left.
- Make it react: a small marker on the face, and an arrow that lights up when LEFT, RIGHT, UP or DOWN registers.
- Show a clear warning if the face isn't found.
- It must never cover obstacles, coins or the score, in laptop landscape or phone portrait. Reserve layout space for it; don't overlay the play area.
- The player can hide it or make it smaller.
- The video stays on the device. Never record or upload it.
- Keep the game smooth with the preview on.

## Privacy and safety (from the spec)

- Camera video never leaves the device. No personal data beyond a nickname.
- Head movements stay small. Show a break reminder after several runs.
- No rapid flashing effects.
