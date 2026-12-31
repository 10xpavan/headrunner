# Progress

## Current state (2026-12-31)

**Stage 1: head controls test page. DONE, approved by Pavan ("pretty good, feels fine").**

Decisions: left/right = tilting the head (lean stays as an option). Sensitivity 1.0 for both.

**Now: stage 2, step 1. Choosing an art style. Waiting for Pavan to download Kenney packs into `asset-inbox/`** (the Kenney and OpenGameArt sites block automated downloads; itch.io pages can be read).

- Page: http://127.0.0.1:5173/headtest.html (start the server with `bun run dev`).
- Detects left/right (by tilting the head or by leaning, switchable), jump (quick move up) and slide (quick move down).
- Shows counts, live meters, frame rate, detection time, and whether the graphics card or the processor is used.
- Sensitivity slider and the left/right mode are saved in the browser.
- Error panel with "Copy error report", plus a "Copy test report" button that sends the settings and numbers.
- Tests: 15 unit tests (gesture logic) and headless browser checks with a fake webcam video (tilt, lean, jump and slide all detected in order with no extras; error panel; blocked camera message).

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

## Next: stage 2 (game with keyboard and touch)

- Asked Pavan to download into asset-inbox/: Kenney Pixel Platformer, Pixel Platformer Industrial Expansion, 1-Bit Pack, Pixel Shmup, Kenney Fonts. When they arrive: unzip into asset-inbox/<pack>/, read each License.txt (expect CC0), build style preview mock-ups (scripts/ or a preview page), show 2 or 3 options.
- Checked on itch.io: ansimuz "Warped Space Station" is paid, so skip it. "Warped Sci-Fi Lab" and "Warped Space Shooter" are free but give only informal licence wording, no named licence, so avoid them unless Pavan wants them.
- No pack found has an astronaut seen from behind. Plan: hand-draw that sprite to match the chosen pack's palette.
- First show Pavan 2 or 3 pixel-art style options from free CC0 packs (for example Kenney), with previews, and let them choose. See the asset rules in CLAUDE.md.
- Then build the Phaser runner: 3 lanes, jump, slide, coins, speed ramp, shield, magnet, near miss bonus, instant restart and a tutorial on the first run.
- Keep space in the layout for the webcam preview, which is added in stage 3 (see CLAUDE.md).

## How to resume

1. `bun install` (copies the MediaPipe wasm into public/).
2. `bun run dev` in the background.
3. Check: `bun run test`, `bun run typecheck` and `bun run e2e`.
