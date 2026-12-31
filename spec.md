# Nod Runner: version 1 spec

31 December 2026 · Updated with the complete brief (this brief wins over earlier versions)

## Goal

A free browser game you play with your head, built as an experiment and to reach as many players as possible. Solo project with no deadline. "Nod Runner" is a working name.

## How we work

- the owner can't code or debug. Claude writes, runs, tests and fixes everything.
- After each stage: test it, commit, give the link and say what to try in plain English, then wait for feedback.
- Errors show on screen with a "Copy error report" button.
- Everything must be free. Never ask for a card or a paid plan.
- Backed up to a private GitHub repo.

## Game

- Seen from behind the runner, 3-lane endless runner.
- Jump, slide and switch lanes. Coins, shield and magnet.
- There is always a fair way through.
- **Look (owner's latest update):** colourful, polished game theme (neon hyperspace racer: sleek ship, neon-grid tunnel, glowing gates and gems, upbeat tropical-house and future-bass music). Cubes and pixel style dropped. The camera slides left and right with the player's lane.
- **Core gameplay (owner's update, replaces the open track and separate obstacles):** the whole run is inside a closed, tight blocky tunnel (walls, floor, ceiling). Walls of blocks come at the player, each with one opening: move left or right into a side gap, jump through a high gap, or slide under through a low gap. Sometimes the opening is straight ahead.
- On a clean pass the edges of the opening glow brightly with a satisfying sound; combos make it bigger. Hitting a wall is a crash unless the shield is active.
- Cramped, edge-of-the-seat feel: low close camera, walls rushing past, speed lines, music that rises with speed, a heartbeat at high speed, a jolt on near misses.
- Colourful; each zone is a different tunnel. The next opening must be visible early enough to react with a head movement. No rapid flashing or violent camera shake.

## Technology

| Part | Choice |
| --- | --- |
| Language | TypeScript |
| 3D engine | Three.js (replaces Phaser) |
| Head tracking | MediaPipe Face Landmarker, in the browser |
| Hosting, leaderboard | Cloudflare free plan (Pages, Workers, D1) |

## Look

- Original blocky voxel style with crisp pixel textures, like a block-building game, but no Minecraft assets, characters or names.
- Super colourful, cheerful space theme. Blocky astronaut hero.
- Zones: space station, asteroid belt, candy alien planet.
- Obstacles stand out clearly, with one colour per action.
- Squash and stretch, block-burst particles, coin trails, light screen shake, score popups, chiptune music and sounds, mute button.
- Use free assets and libraries (Kenney, OpenGameArt, GitHub). Prefer CC0; credit others in CREDITS.md. Skip unclear, non-commercial or GPL licences.
- Show the owner 2 or 3 style previews before adding art.

## Controls

| Action | Head | Keyboard | Touch |
| --- | --- | --- | --- |
| Pick a lane | Head position: tilted left, straight or right puts you straight into that lane | Left/right arrows | Swipe left/right |
| Jump | Quick move up | Up arrow | Swipe up |
| Slide | Quick move down | Down arrow | Swipe down |

- **Position control (owner's update, 2026-12-31):** head left, centre or right puts the player directly in that lane, so far left to far right is one movement. A small dead zone (enter a side lane at 55% of the tilt threshold, back to centre below 35%, held 60 ms) stops flickering between lanes. Walls that need a two-lane move get extra time. Up = jump and down = slide stay quick gestures.
- One move per gesture for jump and slide. Keyboard and swipe always work.
- Guided calibration before the first run, with a practice of each move, and one-tap recalibrate.
- Auto-pause if the face is lost or the tab is hidden, then 3-2-1 to resume.
- Hands-free start and restart that can't trigger by accident.
- Small mirrored webcam window in a corner, with a face marker and arrows that light up. It never covers gameplay and can be hidden or made smaller.
- Works with glasses and in dim light, with instructions on how to test.

## Music (owner's update, 2026-12-31)

- Vibe: 2016-nostalgia, upbeat (tropical house, future bass). Only music that is free to use in games, including commercially, credited in CREDITS.md. No copyrighted songs.
  - Chosen: four original tracks composed for this game and played by a synth in code (`src/game3d/music.ts`: Island Hop, Sunset Drive, Lagoon Lights, Skyline Bloom). Nothing third-party, so nothing to license, and no downloads.
- **Default: one upbeat background track on a smooth loop.**
- Each clean wall pass plays a musical hit in time with the beat (a chord stab on the next eighth note that climbs with the combo).
- Music energy rises with speed (a slightly faster tempo, a brighter filter, more instruments, chopped chords), plus the heartbeat at high speed.
- **Mix mode** (optional toggle, off by default, on the start screen, game over and the pause menu; the choice is remembered):
  - Every 8 clean passes (`MIX_EVERY` in `src/game3d/music.ts`, easy to change), it blends into the next track: a beat-matched 2-bar crossfade on a bar line with a filter sweep (the old track sweeps down, the new one rises in, plus a noise riser). No hard cuts.
  - "Add my songs" (only inside Mix mode): players can pick songs from their own device to mix the same way. Tempo and first beat are found on the device (`src/game/bpm.ts`) and the songs are time-stretched to match. Songs are never uploaded.
- The mute button (and M key) is separate and stays.
- A pause button (and P or Esc) opens the pause menu.

## Engagement

- Playing within seconds, restart in one action.
- Easy first 20 seconds, then waves of intensity with short breathers.
- Combos and near-miss bonuses that build a multiplier.
- 3 active missions that refresh when completed.
- Coins unlock skins and trails. No real money.
- A "your best" flag on the track, and "only X m short" on game over.
- Daily challenge with the same course for everyone, and a daily bonus with no penalty for missed days.
- New zones as milestones.
- Weekly and all-time leaderboard: nickname only, reject impossible scores and rude names.
- Shareable score card, "beat my score" link and link preview image.

## Safety and quality

- Camera video never leaves the device. No personal data beyond a nickname.
- Small head movements, a gentle break reminder, no rapid flashing.
- Smooth on a normal laptop first, then portrait on a mid-range phone. Small download.

## Build order

1. Head controls, calibration and webcam window.
2. Game with keyboard and swipe.
3. Connect head controls and auto-pause.
4. Art, sound and effects.
5. Missions, unlocks and combos.
6. Put online, then leaderboard, daily challenge and sharing.

## Version 1 is done when

- A new player can start a run without any instructions.
- Head moves register reliably on a laptop, with no noticeable delay.
- The game runs smoothly while the camera is tracking.
- It is live at a public link with a working leaderboard.
