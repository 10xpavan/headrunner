# Progress

## NEXT UP (owner's plan, agreed 2026-12-31). When the owner says "start the work", continue from here.

Gamification ideas from the book "Actionable Gamification" by Yu-kai Chou (Octalysis framework). The owner's private
reference copy is kept outside version control (see Claude's private notes); never commit it.
Agreed order (white-hat only: no loot boxes, timers, streak punishment or FOMO):
1. ✅ DONE (src/game/reveal.ts). Evolved UI + Beginner's Luck: first visit shows only Play; missions/hangar after run 1, daily/leaderboard/songs after run 2, with a NEW! tag; an easy first mission.
2. ✅ DONE (src/game/rank.ts). Pilot rank (Milestone Unlock): rank XP every run, each rank unlocks something (gems, trails, ships, boosters at rank 4); progress bar with the next unlock on menus; RANK UP popup.
3. ✅ DONE (World drone + golden gates). Treasure drone (Easter Egg + Evanescent Opportunity): a rare golden drone flies ahead a few seconds, catch it for gems or it escapes; rare golden walls count double for the combo.
4. ✅ DONE (src/game/ghost.ts; courses now depend only on the seed). Ghost race: the "beat my score" link carries the course seed + a compact path; the friend races a see-through ghost. Daily challenge: race your own best daily ghost.
5. ✅ DONE (src/game/boosters.ts; not used in the daily). Pre-run booster pick (Meaningful Choice + Boosters): head start / opening shield / strong magnet; one free a day, others cost gems; unlocked at rank 4.
Then: Cloudflare (the owner signs in with `! bun run cf login`, planned for 2027-01-01 / 2027-01-02), create the D1 database, put its id in wrangler.toml, `bun run deploy`, test the live leaderboard.
All 5 done and pushed on 2026-12-31. ✅ LIVE on 2027-01-01 (now https://usehead.pages.dev; D1 database created, tables applied, leaderboard save/read/delete tested on the real server, `bun run smoke-live` passes on laptop and phone sizes).
2027-01-01 (later): moved to https://usehead.pages.dev (old address forwards), anonymous player stats + private stats page (/stats) + "review the stats" command, and much simpler crash screen (see CLAUDE.md "Menus" and "Player stats").
2027-01-01 (later still): a friend's phone refused the camera and saw a red error box telling them to "paste to Claude". Fixed: refusing the camera (or no/busy camera) shows a friendly line on the home screen with how to allow it, no error box; the error box wording never mentions Claude (a test checks the page). The owner chose to keep the GitHub repo public as is.
Then: head controls start faster (camera asked first, tracker prefetched and cached), ⚙ Settings, switch head/keys any time (crash screen, home, settings), gold drone hint.
Then (phones + tutorial): stats showed phone runs avg 11 s vs 81 s on laptops (16 runs). Head tilt now fits each player's natural tilt in the setup practice, phones start more sensitive; new tutorial with a coach card that waits for each move; setup guide restyled.
Then: tutorial teaches head moves when head is on (it showed arrows before); dim light: steadier tilt, brightened picture for the tracker, smoothing.
Then: stats record head-tracking quality (tracker speed, light, face lost, graphics level; stats page "Head tracking" charts); phones start on medium graphics (no glow).
NEXT: the owner tries the live game on a laptop and a real phone (swipe and head), signs in once to /stats on each of their devices (so their runs are left out), and reports back. Later, on request, "review the stats".

## Current state (updated 2027-01-01)

**Stage 6 is LIVE (2027-01-01): https://usehead.pages.dev** (renamed from nod-runner the same day; the old address forwards). Player stats page: https://usehead.pages.dev/stats (password given to the owner in chat; a Cloudflare secret, never committed). Cloudflare signed in (wrangler login on this machine). Pages project `usehead`, D1 `nod-runner-scores` (id in wrangler.toml). Redeploy any time with `bun run deploy`; check the live site with `bun run smoke-live` (it blocks score sending, so the board stays clean). The public board started empty (a test score was deleted). Waiting for the owner to try it on a laptop and a real phone.

## Earlier state (2026-12-31, after the complete brief)

**Gamification (all 5 items, 2026-12-31): built, tested, pushed; waiting for the owner's feedback.** Checks in scripts/e2e-game.ts sections 1b (first visit), 3e (rank), 3f (drone), 3g (ghost), 3h (boosters). The browser tests start as a returning player (everything unlocked) unless `open(..., fresh = true)`. Courses are now built from the seed only (`World.sd`), so they're identical on any frame rate.

**Stage 6 (online): built and tested locally; waiting for the owner to sign in to Cloudflare so it can go online.** Leaderboard API (functions/api/scores.ts + D1), weekly/all-time/daily boards, nickname with rude-word filter, impossible-score check, daily challenge (same course for everyone each UTC day), share (score card picture + "beat my score" link), link preview picture and tags. After sign-in: create the D1 database, put its id in wrangler.toml, `bun run deploy`, then test the live site.

**Stage 5 (missions, unlocks, combos): done, the owner confirmed ("everything looks good now", 2026-12-31). Stage 4 (art, sound, effects) also done.** `src/game/missions.ts` (3 missions that refresh and get harder), `src/game/shop.ts` (gems, hangar of 5 ships and 5 trails, daily bonus +100), near misses add to the combo, gold "YOUR BEST" flag on the track. Checks in scripts/e2e-game.ts section 3b.

**Owner's updates (same day):**
- Position control (head position picks the lane) was built, then reverted at the owner's request (it made steering worse). Back to one lane per tilt; the lane-switch issue is for later.
- Music: the owner wanted trending Instagram/film songs; explained they are copyrighted. Built in now: 18 Kevin MacLeod tracks (CC BY 4.0, incl. 3 Indian-style). One track loops smoothly by default; beat-timed hit per clean pass; Mashup toggle next to the sound button (and in the menu panel), every `MIX_EVERY` = 8 clean passes; MY SONGS saves the player's own songs on the device and then plays only those. Fixed: Mix-mode songs over 135 BPM played at half speed. Checks in scripts/e2e-game.ts section 3c.
- Later the same day: Mashup is now ON by default. Up/down now also count nods (tipping the head back or forward), since nods barely move the face and were being missed. Fixed: after clicking a button, Enter/Space to play clicked it again.
- Tempo finding for players' own songs gets about 13 of 18 test tracks right with no hint (the built-in tracks use their listed tempos). A wrong guess only means a mashup into that song isn't beat-matched.
- Note: the "stays smooth" browser check uses a software renderer, so it dips under 30 fps when the computer is busy (it read 26 to 45 on a loaded machine, music on or off).

**New stage 1 (head controls, calibration, webcam window): built and tested.**
- `src/head/camwindow.ts`: mirrored webcam window with a face marker, arrows that light up, a face-lost warning, a "bit dark" tip (brightness check once a second), and recentre, smaller and hide buttons.
- `src/head/calibration.ts`: guided calibration (find face, hold still, practise left, right, up, down), "Make it easier" after 7 s, remembered in localStorage (`nodrunner.calibrated`).
- Head test page (/headtest.html) now uses both. ?skipcal skips calibration, ?nolight turns off the brightness check.
- Dim light: the very dark test video (brightness 17/255) still tracks all four moves.
- Bugs fixed: re-centring now waits until the head is steady; after the graphics-card-to-processor switch the resting position is kept (it used to re-centre mid-tilt and flip directions).

**New stage 2 (game with keyboard and swipe, Three.js): built, waiting for the owner to test.**
- `src/game3d/`: camera.ts (fits any screen; unit-tested so the webcam corner and score never overlap play), textures.ts (16x16 pixel textures in code), models.ts (voxel astronaut, obstacles, track, stars, planets), game.ts (screens, DOM HUD, drawing).
- Rules, tutorial and input from `src/game/` are reused unchanged. Phaser was removed.
- One colour per action: orange barrier = jump, magenta beam = slide, blue wall = change lane.
- Already in: squash and stretch, light screen shake, popups, "only X short" on game over.

**Core gameplay changed (owner's update):** the run is now a closed blocky tunnel. Walls of blocks each have one opening (side gap, high gap to jump, low gap to slide, sometimes straight ahead). Clean passes glow (opening outline, screen edges, block sparks) with a chime; combos raise a multiplier (x1 to x5) and make the glow bigger. Low close camera, speed lines, field of view widens with speed, small smooth jolt on near misses. Code-synthesised chiptune music (tempo rises with speed), heartbeat above 60% speed, sound effects, mute button and M key (`src/game3d/audio.ts`). Three zone tunnels every 800 m: space station, asteroid belt, candy planet (`src/game3d/zones.ts`).

**Look changed again (owner's latest update):** colourful neon hyperspace racer. Ship (src/game3d/models.ts makeShip), neon grid tunnel, gradient gate panels with an outline and an up/down arrow in the opening, gold gems, bloom glow with automatic quality step-down, Orbitron font, synthwave music. Zones: Neon City, Lava Core, Aurora.

**Stage 3 (head controls in the game): built.** src/game3d/head.ts joins tracker, gestures, webcam window and calibration to the game. Title has "Play with your head" (remembered; ?head=1 forces it, ?head=0 turns it off). Hands-free start and restart: a nod up starts a 3-2-1 countdown (restart only 1.5 s after a crash). Face lost pauses; face back (and page in front) counts down 3-2-1 and carries on. Any resume uses 3-2-1. Break reminder every 6 runs. Tested by scripts/e2e-gamehead.ts with the fake webcam video.

(Earlier, superseded:) minimal and calm. Flat soft colours per zone (Dusk, Deep sea, Sunset), no pixel textures, thin glowing rings and lane lines, clean light text, softer glow and sparks, calmer synth music. The camera slides with the player's lane and leans gently into the move.

**Asset decision:** the owner has choice paralysis, so Claude picks the assets (no style previews). Kenney and OpenGameArt block automated fetching, so textures are generated in code and sounds will come from open-source chiptune libraries.

**Browser tests:** `bun run e2e` builds, serves the built copy on port 4173, and runs both suites. The head test suite has step timestamps and a watchdog; one test (head moves after the camera-blocked test) stalls in the full suite only, under investigation.

**GitHub:** public repo https://github.com/10xpavan/headrunner (clean history, noreply email). The old repo `headrunner-old-private` must stay private; the owner may delete it.

## Earlier history (before the complete brief)

**Stage 1: head controls test page. DONE, approved by the owner ("pretty good, feels fine").**

Decisions: left/right = tilting the head (lean stays as an option). Sensitivity 1.0 for both.

**Stage 2: game with keyboard and touch. Built and tested, waiting for the owner's feedback.**

- Game: http://127.0.0.1:5173/ . Head test is still at /headtest.html.
- Placeholder shapes for now. Real art waits for the style choice (Kenney packs in asset-inbox/, not downloaded yet) and comes in stage 4.
- Code: `src/game/world.ts` (rules, no drawing), `tutorial.ts`, `layout.ts` (screen layout; webcam corner reserved top right), `input.ts` (keys and swipes), `scene.ts` (Phaser drawing and screens), `src/main.ts`.
- Phaser 4.3 (MIT). Build is 1.5 MB (420 KB gzipped), mostly Phaser.
- Tests: 45 unit tests (including a robot surviving 5 minutes on 20 random tracks, and the webcam corner never overlapping play at 14 screen sizes). Browser tests: the robot finishes the tutorial with real key presses, plays 25 s, crashes, restarts, pauses, swipes on a phone, resizes.
- Useful URL options: ?tutorial=1 forces the tutorial, ?tutorial=0 skips it, ?seed=N gives the same track every time, ?testerror shows the error panel.

### Things learned

- An emulated graphics card can be slower than the processor (9 vs 22+ fps in headless Chrome). The tracker measures speed on the first 30 frames and switches to the processor if it's slow, then recentres.
- Bug found and fixed: if the resting position was set slightly off-centre, one direction stopped working. The resting position now self-corrects for any steady pose below the trigger point.

### Feedback round 1 (real laptop webcam, 20 fps, 21 ms on graphics card)

- the owner: left/right is perfect at sensitivity 1.0 (tilt mode); up/down was too sensitive.
- Report showed opposite moves in pairs about 0.5 s apart (left then right, slide then jump): the head swinging back past centre.
- Changes: up/down trigger raised (0.16 to 0.22 eye widths, speed 1.3 to 1.7); separate up/down sensitivity slider; for 0.45 s after a move ends, the opposite move needs 1.6x the motion; test report now includes a 15 s movement trace.

### Feedback round 3: slides sometimes missed

- the owner saw the bar cross the down line without counting. Cause: a slide needed both position and speed at the same moment, and ducks slow down at the bottom. Their real ducks peaked at ~1.3 eye widths/s versus 1.7 needed.
- Fix (down only, up unchanged): peak speed over the last 300 ms counts; down speed needs 0.65x; down line 10% easier. the owner asked not to be asked to retest this.

### Feedback round 2

- Felt fine. The trace showed swing-back damping working (blocked a -1.21 left at 64.5s right after a right).

## Stage 2 notes (asset research)

- Asked the owner to download into asset-inbox/: Kenney Pixel Platformer, Pixel Platformer Industrial Expansion, 1-Bit Pack, Pixel Shmup, Kenney Fonts. When they arrive: unzip into asset-inbox/<pack>/, read each License.txt (expect CC0), build style preview mock-ups (scripts/ or a preview page), show 2 or 3 options.
- Checked on itch.io: ansimuz "Warped Space Station" is paid, so skip it. "Warped Sci-Fi Lab" and "Warped Space Shooter" are free but give only informal licence wording, no named licence, so avoid them unless the owner wants them.
- No pack found has an astronaut seen from behind. Plan: hand-draw that sprite to match the chosen pack's palette.
- Before stage 4 art: show the owner 2 or 3 pixel-art style options from free CC0 packs, with previews, and let them choose. See the asset rules in CLAUDE.md.

## How to resume

1. `bun install` (copies the MediaPipe wasm into public/).
2. `bun run dev` in the background.
3. Check: `bun run test`, `bun run typecheck` and `bun run e2e`.
