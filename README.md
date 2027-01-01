# Headrunner (working title: Nod Runner)

A free browser game you play **with your head**. Tilt your head to switch lanes, move it up quickly to jump and down quickly to slide, and fly a neon ship through the gaps in walls rushing at you down a glowing hyperspace tunnel.

No install, no sign-up, no controller: open a link, allow the camera, and play. Keyboard and touch swipes always work too.

**▶ Play it now: https://usehead.pages.dev** (free, works on laptops and phones)

> **Status:** version 1 is live. The game is playable with your head, keyboard or touch. See [Roadmap](#roadmap).

## How it works

- Your webcam is read by [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker), which runs **entirely in your browser**.
- A small gesture detector turns face movement into game moves: tilt left/right, quick move up or down. It ignores slow drifts like slouching and only fires once per move.
- **Your camera video never leaves your device.** Nothing is recorded or uploaded.

## Roadmap

1. ✅ Head controls, guided calibration and webcam window.
2. ✅ 3D neon tunnel racer with keyboard and swipe: walls with one opening, glowing clean passes, combos, three zones.
3. ✅ Head controls in the game, hands-free start, auto-pause when your face is lost.
4. ✅ Art, sound and effects. 18 upbeat tracks by Kevin MacLeod (CC BY 4.0), every clean pass plays a hit on the beat, optional **Mashup** that blends into a new track every 8 clean passes, and **MY SONGS** to play your own music (saved on your device, never uploaded).
5. ✅ Missions, a hangar of unlockable ships and trails, near-miss combos, a "your best" flag and a daily gem bonus. Plus: pilot ranks that unlock rewards, a rare treasure drone to catch, golden walls, ghost races against a friend's run (or your best daily run), and pre-run boosters. The menu starts simple and opens up as you play.
6. ✅ Online at https://usehead.pages.dev (Cloudflare's free plan): weekly and all-time leaderboard, daily challenge (same course for everyone), shareable score cards and "beat my score" links.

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

To let friends on the same Wi-Fi play (webcam included), run `bun run share` and give them the "Network" https address it prints. Their browser will warn that the connection isn't private (the certificate is self-made); they choose Advanced → Proceed.

## Tests

```sh
bun run test       # game rules, gestures, tutorial, layout
bun run typecheck
bun run e2e        # headless browser play-throughs (needs `bun run dev` running)
bun run smoke-live # quick browser check of the live site (sends no scores or stats)
bun run stats-review # summary of the anonymous player stats (needs Cloudflare sign-in)
```

The browser tests use a fake webcam video of a face that tilts, leans, jumps and slides, so head controls are checked automatically.

## Built with

TypeScript, Three.js, Vite, MediaPipe Tasks Vision, the Orbitron font and Bun. 3D models, textures and sounds are made in code. Every third-party library and asset, with its licence, is listed in [CREDITS.md](CREDITS.md).

## Privacy and safety

- Camera video stays on your device. The only personal data ever asked for is a nickname for the leaderboard.
- The game sends one small **anonymous** record per run (camera allowed or not, controls, device type, smoothness, run length, score, which wall ended it, whether you played again) to find where players struggle. No names, IDs, IP addresses or video. Details in [privacy.html](privacy.html).
- Small head movements, gentle break reminders and no rapid flashing.
