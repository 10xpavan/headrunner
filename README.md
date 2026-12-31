# Headrunner (working title: Nod Runner)

A free browser game you play **with your head**. Tilt your head to switch lanes, move it up quickly to jump and down quickly to slide, and dive through the openings in walls of blocks rushing at you down a tight, colourful voxel tunnel.

No install, no sign-up, no controller: open a link, allow the camera, and play. Keyboard and touch swipes always work too.

> **Status:** early development. Head controls, guided calibration and the webcam window work on a test page. The 3D game runs with keyboard and swipe. See [Roadmap](#roadmap).

## How it works

- Your webcam is read by [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker), which runs **entirely in your browser**.
- A small gesture detector turns face movement into game moves: tilt left/right, quick move up or down. It ignores slow drifts like slouching and only fires once per move.
- **Your camera video never leaves your device.** Nothing is recorded or uploaded.

## Roadmap

1. ✅ Head controls, guided calibration and webcam window.
2. ✅ 3D tunnel runner with keyboard and swipe (Three.js, voxel look): walls with one opening, glowing clean passes, combos, chiptune music, three zones. Being tested now.
3. Head controls in the game, auto-pause when your face is lost.
4. Art, chiptune music, sound and effects.
5. Missions, unlockable skins and trails, combos.
6. Online: weekly and all-time leaderboard, daily challenge, shareable score cards.

The full plan is in [spec.md](spec.md).

## Try it locally

You need [Bun](https://bun.sh).

```sh
bun install
bun run dev
```

Then open:
- http://127.0.0.1:5173/ for the game
- http://127.0.0.1:5173/headtest.html for the head controls test

## Tests

```sh
bun run test       # game rules, gestures, tutorial, layout
bun run typecheck
bun run e2e        # headless browser play-throughs (needs `bun run dev` running)
```

The browser tests use a fake webcam video of a face that tilts, leans, jumps and slides, so head controls are checked automatically.

## Built with

TypeScript, Three.js, Vite, MediaPipe Tasks Vision and Bun. Pixel textures and chiptune sounds are made in code. Every third-party library and asset, with its licence, is listed in [CREDITS.md](CREDITS.md).

## Privacy and safety

- Camera video stays on your device. The only personal data ever asked for is a nickname for the leaderboard.
- Small head movements, gentle break reminders and no rapid flashing.
