# Headrunner (working title: Nod Runner)

A free browser game you play **with your head**. Tilt your head to switch lanes, move it up quickly to jump and down quickly to slide, and fly a neon ship through the gaps in walls rushing at you down a glowing hyperspace tunnel.

No install, no sign-up, no controller: open a link, allow the camera, and play. Keyboard and touch swipes always work too.

> **Status:** early development. The game is playable with your head, keyboard or touch. See [Roadmap](#roadmap).

## How it works

- Your webcam is read by [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker), which runs **entirely in your browser**.
- Where your head is picks your lane: tilt left, keep straight or tilt right. A quick move up jumps and a quick move down slides. Slow drifts like slouching are ignored.
- **Your camera video never leaves your device.** Nothing is recorded or uploaded.

## Roadmap

1. ✅ Head controls, guided calibration and webcam window.
2. ✅ 3D neon tunnel racer with keyboard and swipe: walls with one opening, glowing clean passes, combos, three zones.
3. ✅ Head controls in the game (head position picks the lane), hands-free start, auto-pause when your face is lost.
4. ✅ Art, sound and effects. Original upbeat tropical-house / future-bass music; every clean pass plays a hit on the beat. Optional **Mix mode** blends into a new track every 8 clean passes, and can mix songs from your own device (they never leave it).
5. ✅ Missions, a hangar of unlockable ships and trails, near-miss combos, a "your best" flag and a daily gem bonus. Being tested now.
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

TypeScript, Three.js, Vite, MediaPipe Tasks Vision, the Orbitron font and Bun. 3D models, textures and sounds are made in code. Every third-party library and asset, with its licence, is listed in [CREDITS.md](CREDITS.md).

## Privacy and safety

- Camera video stays on your device. The only personal data ever asked for is a nickname for the leaderboard.
- Small head movements, gentle break reminders and no rapid flashing.
