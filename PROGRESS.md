# Progress

## Current state (2026-12-31)

**Stage 1: head controls test page. Built and tested, waiting for Pavan's feedback.**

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

### Waiting on Pavan

- Retest after round 1 changes: is up/down right now at 1.0? Do the swing-back double moves still happen? Has leaning been tried?
- Any false triggers, or moves that need too much effort? (Sensitivity setting that felt right.)

## Next: stage 2 (game with keyboard and touch)

- First show Pavan 2 or 3 pixel-art style options from free CC0 packs (for example Kenney), with previews, and let them choose. See the asset rules in CLAUDE.md.
- Then build the Phaser runner: 3 lanes, jump, slide, coins, speed ramp, shield, magnet, near miss bonus, instant restart and a tutorial on the first run.
- Keep space in the layout for the webcam preview, which is added in stage 3 (see CLAUDE.md).

## How to resume

1. `bun install` (copies the MediaPipe wasm into public/).
2. `bun run dev` in the background.
3. Check: `bun run test`, `bun run typecheck` and `bun run e2e`.
