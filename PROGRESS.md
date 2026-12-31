# Progress

## Complete brief received (2026-12-31)

Pavan's complete brief replaced the spec (now `spec.md`). Main changes: Three.js replaces Phaser, voxel look, a new build order, engagement features, and a private GitHub backup.

Mapping of work already done to the new build order:
- New stage 1 (head controls, calibration, webcam window): gesture detection and the test page are done. Still to do: guided calibration with a practice of each move, one-tap recalibrate, and the webcam window component (mirrored, face marker, arrows, hide or smaller, face-lost warning).
- New stage 2 (game with keyboard and swipe): rules, tutorial, input and layout are done (`src/game/`) and engine independent. The Phaser drawing (`scene.ts`) must be replaced with Three.js.

## Current state (2026-12-31)

**Stage 1: head controls test page. DONE, approved by Pavan ("pretty good, feels fine").**

Decisions: left/right = tilting the head (lean stays as an option). Sensitivity 1.0 for both.

**Stage 2: game with keyboard and touch. Built and tested, waiting for Pavan's feedback.**

- Game: http://127.0.0.1:5173/ . Head test is still at /headtest.html.
- Placeholder shapes for now. Real art waits for the style choice (Kenney packs in asset-inbox/, not downloaded yet) and comes in stage 4.
- Code: `src/game/world.ts` (rules, no drawing), `tutorial.ts`, `layout.ts` (screen layout; webcam corner reserved top right), `input.ts` (keys and swipes), `scene.ts` (Phaser drawing and screens), `src/main.ts`.
- Phaser 4.3 (MIT). Build is 1.5 MB (420 KB gzipped), mostly Phaser.
- Tests: 45 unit tests (including a robot surviving 5 minutes on 20 random tracks, and the webcam corner never overlapping play at 14 screen sizes). Browser tests: the robot finishes the tutorial with real key presses, plays 25 s, crashes, restarts, pauses, swipes on a phone, resizes.
- Useful URL options: ?tutorial=1 forces the tutorial, ?tutorial=0 skips it, ?seed=N gives the same track every time, ?testerror shows the error panel.

### Things learned

- An emulated graphics card can be slower than the processor (9 vs 22+ fps in headless Chrome). The tracker measures speed on the first 30 frames and switches to the processor if it's slow, then recentres.
- Bug found and fixed: if the resting position was set slightly off-centre, one direction stopped working. The resting position now self-corrects for any steady pose below the trigger point.

### Feedback round 1 (real laptop: HP Wide Vision HD camera, 20 fps, 21 ms on graphics card)

- Pavan: left/right is perfect at sensitivity 1.0 (tilt mode); up/down was too sensitive.
- Report showed opposite moves in pairs about 0.5 s apart (left then right, slide then jump): the head swinging back past centre.
- Changes: up/down trigger raised (0.16 to 0.22 eye widths, speed 1.3 to 1.7); separate up/down sensitivity slider; for 0.45 s after a move ends, the opposite move needs 1.6x the motion; test report now includes a 15 s movement trace.

### Feedback round 3: slides sometimes missed

- Pavan saw the bar cross the down line without counting. Cause: a slide needed both position and speed at the same moment, and ducks slow down at the bottom. Their real ducks peaked at ~1.3 eye widths/s versus 1.7 needed.
- Fix (down only, up unchanged): peak speed over the last 300 ms counts; down speed needs 0.65x; down line 10% easier. Pavan asked not to be asked to retest this.

### Feedback round 2

- Felt fine. The trace showed swing-back damping working (blocked a -1.21 left at 64.5s right after a right).

## Stage 2 notes (asset research)

- Asked Pavan to download into asset-inbox/: Kenney Pixel Platformer, Pixel Platformer Industrial Expansion, 1-Bit Pack, Pixel Shmup, Kenney Fonts. When they arrive: unzip into asset-inbox/<pack>/, read each License.txt (expect CC0), build style preview mock-ups (scripts/ or a preview page), show 2 or 3 options.
- Checked on itch.io: ansimuz "Warped Space Station" is paid, so skip it. "Warped Sci-Fi Lab" and "Warped Space Shooter" are free but give only informal licence wording, no named licence, so avoid them unless Pavan wants them.
- No pack found has an astronaut seen from behind. Plan: hand-draw that sprite to match the chosen pack's palette.
- Before stage 4 art: show Pavan 2 or 3 pixel-art style options from free CC0 packs, with previews, and let them choose. See the asset rules in CLAUDE.md.

## How to resume

1. `bun install` (copies the MediaPipe wasm into public/).
2. `bun run dev` in the background.
3. Check: `bun run test`, `bun run typecheck` and `bun run e2e`.
