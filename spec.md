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
- **Look (owner's latest update):** colourful, polished game theme (neon hyperspace racer: sleek ship, neon-grid tunnel, glowing gates and gems, upbeat electronic music). Cubes and pixel style dropped. The camera slides left and right with the player's lane.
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
| Hosting, leaderboard, stats | Cloudflare free plan (Pages, Workers, D1) at https://usehead.pages.dev |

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
| Change lane | Tilt left/right (one lane per tilt) | Left/right arrows | Swipe left/right |
| Jump | Quick move up | Up arrow | Swipe up |
| Slide | Quick move down | Down arrow | Swipe down |

- Position control (head position picks the lane) was tried on 2026-12-31 and the owner asked to revert it: it made steering worse. Back to one lane per tilt. The lane-switch issue will be solved later.
- Up/down count both moving the head up/down and nodding it (tipping back or forward), measured from how far the nose sits below the eye line (owner, 2026-12-31: up/down tilts weren't working well).
- One move per gesture. Keyboard and swipe always work.
- Guided calibration before the first run, with a practice of each move, and one-tap recalibrate.
- Auto-pause if the face is lost or the tab is hidden, then 3-2-1 to resume.
- Hands-free start and restart that can't trigger by accident.
- Small mirrored webcam window in a corner, with a face marker and arrows that light up. It never covers gameplay and can be hidden or made smaller.
- Works with glasses and in dim light, with instructions on how to test.

## Music (owner's updates, 2026-12-31)

- The owner asked for trending Instagram / film songs (Bollywood, Tollywood, Tamil, Hollywood). Those are all copyrighted (owned by labels and studios), and Instagram's licence covers use inside Instagram only, so they can't be shipped in a public game. Rule: **only music licensed for free use in games, including commercial use, credited in CREDITS.md. No copyrighted songs.**
- Built in: 18 upbeat tracks by Kevin MacLeod (incompetech.com, CC BY 4.0), including 3 Indian-style tracks (Vadodora, Naraina, Jalandhar). Files in `public/music/` (re-encoded to 96 kbps), list in `src/game3d/tracks.ts`. Loaded one at a time when needed.
- **MY SONGS:** players can add songs from their own device (for example the trending songs they own). They are saved in the browser on that device (IndexedDB) and never uploaded. Once added, **only their songs play** (loop and Mashup). "Remove them" goes back to the built-in tracks.
- **Mashup is ON by default** (owner, 2026-12-31). With it off: one track on a smooth loop (near the end it crossfades into its own start).
- Each clean wall pass plays a musical hit on the beat.
- Music energy rises with speed (a filter opens up; the synth stand-in also speeds up).
- **Mashup toggle** (on by default, remembered in `nodrunner.mashup`): next to the sound button on the main screen (top-left corner, always there) and also in the menu panel (start, pause, game over). Every 8 clean passes (`MIX_EVERY` in `src/game3d/music.ts`) it blends into the next track: a 2-bar crossfade on a bar line with a filter sweep and a riser, beat-matched when the tempos are within 7%. No hard cuts.
- The mute button (and M key) is separate. A pause button (⏸, or P / Esc) sits in the same corner row.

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

- Camera video never leaves the device. No personal data beyond a nickname. Game stats are anonymous.
- Small head movements, a gentle break reminder, no rapid flashing.
- Smooth on a normal laptop first, then portrait on a mid-range phone. Small download.

## Simple screens (owner, 2027-01-01)

- The crash screen was overwhelming (best score, gems, settings, head setup, boosters). Rule: cut everything a player doesn't need right then.
- Crash screen: the score (big), best and gems gained, any mission just finished, **Play again**, **Menu**, and a small Share.
- Home screen: play buttons, pilot rank, missions, boosters, and small buttons for Daily, Leaderboard, Hangar and My songs, with the music credit and a privacy note.
- Switch between head and keys/touch at any time: a button on the crash screen and home screen, and in ⚙ Settings (top bar: controls, set up head again, sound, mashup, my songs, privacy).
- The gold drone explains itself with a live hint (which way to move to follow it).
- "Redo head setup" was unclear, so it's gone. When head controls are on, the pause menu offers "Head not responding? Set it up again".

## Player stats (owner, 2027-01-01)

- Automatic, anonymous stats to see where people struggle. No feedback button.
- One small request per run (also sent if the player leaves early, and once for a visit that never starts a run): camera allowed or denied, head setup finished or abandoned, head or keyboard/touch, device type and average frame rate, run length and score, the wall type that ended the run, and whether they pressed play again.
- No names, IDs, IP addresses or video. Explained on the privacy page (linked from the home screen).
- Head runs also record how well tracking worked: tracker speed, picture brightness (one number), how often the face was lost; plus the graphics level. So "review the stats" can tell dark rooms, slow phones and tilt problems apart.
- Checked and rate-limited on the server, capped per day to stay within Cloudflare's free limits. If saving fails, the game carries on normally.
- A private, password-protected stats page (https://usehead.pages.dev/stats) with simple charts and plain-English explanations. The owner's own devices and test copies are left out.
- "Review the stats": on request, Claude reports the three biggest problems, how confident it is given the number of runs, and what it would change, then waits for approval.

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
- It is live at a public link with a working leaderboard. ✅ https://usehead.pages.dev (2027-01-01)

## Gamification (owner-approved 2026-12-31)

Ideas from the Octalysis framework ("Actionable Gamification", Yu-kai Chou), white hat only (no loot boxes, countdown timers, streak punishment or fear of missing out):
1. The menu starts simple and opens up as you play (NEW! tags); an easy first mission.
2. Pilot rank: points every run; each rank unlocks something.
3. A rare treasure drone to catch for gems; rare golden walls count double.
4. Ghost race: a "beat my score" link lets a friend race your see-through ghost on the same course; the daily challenge races your own best daily run.
5. Pre-run boosters (from rank 4): Turbo start, Shield, Mega magnet; one free a day, others cost gems; not in the daily challenge.
