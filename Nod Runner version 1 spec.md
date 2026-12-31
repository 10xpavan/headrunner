# Nod Runner: version 1 spec

Pavan · 31 December 2026 · Draft for approval

## Goal

A free browser game you play with your head, built as an experiment and to reach as many players as possible. Solo project with no deadline. “Nod Runner” is a working name.

## Gameplay

You are an astronaut running along a space station, seen from behind, across 3 lanes.

- Jump over low barriers, slide under beams and switch lanes around walls.
- Collect coins. Speed rises slowly.
- Power-ups: a shield (survives one hit) and a magnet (pulls in coins).
- A near miss gives bonus points.
- Game over leads to an instant restart.
- The first run starts slowly and teaches each move.

## Controls

| Action | Head | Keyboard | Touch |
| --- | --- | --- | --- |
| Change lane | Tilt or lean left/right | Left/right arrows | Swipe left/right |
| Jump | Quick move up | Up arrow | Swipe up |
| Slide | Quick move down | Down arrow | Swipe down |

Tilt or lean will be decided after testing both. The camera is optional, so anyone can try the game straight away.

## Look and sound

- Bright, chunky 16-bit pixel art in the spirit of classic platformers, with original characters in a space setting.
- Scrolling starfield, particles, squash and stretch on jumps, and light screen shake.
- Music and sound effects with a mute button.
- Art starts as code-drawn sprites and is upgraded with free CC0 packs or hand-drawn sprites.

## Screens

Portrait on phones and landscape on laptops. Testing starts on a laptop, and phones must be tested before launch.

## Technology

| Part | Choice |
| --- | --- |
| Language | TypeScript |
| Game engine | Phaser |
| Head tracking | MediaPipe Face Landmarker, running in the browser |
| Hosting | Cloudflare, free plan |
| Leaderboard | Cloudflare Workers with a D1 database |

TypeScript is chosen over Rust because it is one language for the whole project, is quicker to debug for a beginner and needs no bridge to the head tracking.

## Leaderboard

Nickname only, with no login. Weekly and all-time top scores. The server rejects impossible scores and offensive nicknames. This will not stop every cheater.

## Getting players

- Play starts from a single link, with no install or sign-up.
- A score card to share after each run.
- A weekly leaderboard reset, so new players can reach the top.
- Free, cookie-free visitor statistics to see where players drop off.
- A short video of someone playing with their head, to post on social media.

## Privacy and safety

- Camera video never leaves the device.
- No personal data is asked for beyond a nickname.
- Head movements stay small, with a break reminder after several runs.
- No rapid flashing effects.

## Build order

1. Head controls test page.
2. Game with keyboard and touch.
3. Head controls connected to the game.
4. Art, sound and effects.
5. Put it online and get friends to try it.
6. Leaderboard and score sharing.

## Version 1 is done when

- A new player can start a run without any instructions from you.
- Head moves register reliably on your laptop, with no noticeable delay.
- The game runs smoothly while the camera is tracking.
- It is live at a public link with a working leaderboard.
