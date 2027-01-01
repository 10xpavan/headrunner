// Headless browser checks for the game itself. Needs the dev server running (bun run dev).
// A robot presses real keys, reading the game state to decide what to do.
import { chromium, type Page } from "playwright";
import { mkdirSync } from "node:fs";
import { encodeGhost } from "../src/game/ghost";

const BASE = process.env.BASE ?? "http://127.0.0.1:5173";
const SHOTS = "test-results";
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(ok: boolean, what: string, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  — " + detail : ""}`);
  if (!ok) failures++;
}

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

async function open(url: string, vp = { width: 1280, height: 720 }, touch = false, fresh = false) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  // Most checks play as a returning player with every menu unlocked; `fresh` is a true first visit.
  if (!fresh)
    await page.addInitScript(() => {
      if (!localStorage.getItem("nodrunner.reveal"))
        localStorage.setItem("nodrunner.reveal", JSON.stringify({ runs: 10, seen: ["missions", "hangar", "daily", "board", "songs", "rank"] }));
    });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.goto(BASE + url);
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  return { page, ctx, errors };
}

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as any).__game.scene();
    const w = s.world;
    return {
      state: s.state as string,
      step: (s.tutorial?.stepId ?? null) as string | null,
      phase: (s.tutorial?.phase ?? null) as string | null,
      alive: w.alive as boolean,
      lane: w.lane as number,
      laneX: w.laneX as number,
      jumping: w.jumpT >= 0,
      sliding: w.slideT >= 0,
      speed: w.speed as number,
      score: w.score as number,
      runs: s.runs as number,
      fps: (window as any).__game.fps() as number,
      // The next wall ahead: where its opening is and what kind.
      gate: (() => {
        const g = w.gates.filter((g: any) => w.gateZ(g) > 0).sort((a: any, b: any) => w.gateZ(a) - w.gateZ(b))[0];
        return g ? { open: g.open as number, kind: g.kind as string, z: w.gateZ(g) as number } : null;
      })(),
      cleared: w.gatesCleared as number,
    };
  });

/** One robot decision, pressing a real key. Returns what it pressed. */
async function botStep(page: Page): Promise<string> {
  const s = await state(page);
  if (s.state !== "playing") return "";
  const g = s.gate;
  if (!g) return "";
  const t = s.speed > 0 ? g.z / s.speed : 0; // seconds until it reaches us (0: the tutorial's wall is waiting for the move)
  if (t > 1.0) return "";
  if (g.open !== s.lane) {
    if (s.laneX !== s.lane) return "";
    const key = g.open < s.lane ? "ArrowLeft" : "ArrowRight";
    await page.keyboard.press(key);
    return key;
  }
  if (g.kind === "high" && t < 0.3 && !s.jumping) {
    await page.keyboard.press("ArrowUp");
    return "ArrowUp";
  }
  if (g.kind === "low" && t < 0.25 && !s.sliding) {
    await page.keyboard.press("ArrowDown");
    return "ArrowDown";
  }
  return "";
}

// ---- 1. First visit: title, then the tutorial teaches each move, then normal play.
{
  const { page, ctx, errors } = await open("/?seed=7");
  await page.waitForTimeout(800);
  check((await state(page)).state === "title", "starts on the title screen");
  await page.screenshot({ path: `${SHOTS}/game-title.png` });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(200);
  let s = await state(page);
  check(s.state === "playing" && s.step === "lane", "first run starts the tutorial with the lane step", `${s.state} ${s.step}`);
  const steps = new Set<string>();
  const t0 = Date.now();
  let shotTaken = false;
  while (Date.now() - t0 < 45000) {
    s = await state(page);
    if (s.step) steps.add(s.step);
    if (!s.step) break;
    if (!shotTaken && s.step === "jump" && s.gate && s.gate.z < 10) {
      await page.screenshot({ path: `${SHOTS}/game-tutorial-jump.png` });
      shotTaken = true;
    }
    await botStep(page);
    await page.waitForTimeout(30);
  }
  check(!s.step, "tutorial finished by doing each move", [...steps].join(" → "));
  check(["lane", "jump", "slide", "coins"].every((x) => steps.has(x)), "tutorial covered lane, jump, slide and coins");
  const done = await page.evaluate(() => localStorage.getItem("nodrunner.tutorialDone"));
  check(done === "1", "tutorial is remembered as done");

  // Play normally for 25 seconds with the robot.
  const playStart = Date.now();
  let deaths = 0;
  let minFps = 999;
  const startSpeed = (await state(page)).speed;
  let maxSpeed = 0;
  let maxCleared = 0;
  let glowSeen = false;
  while (Date.now() - playStart < 25000) {
    s = await state(page);
    if (s.state === "dead") {
      deaths++;
      await page.waitForTimeout(500);
      await page.keyboard.press("Enter");
    }
    if (Date.now() - playStart > 3000) minFps = Math.min(minFps, s.fps);
    maxSpeed = Math.max(maxSpeed, s.speed);
    maxCleared = Math.max(maxCleared, s.cleared);
    if (!glowSeen) glowSeen = await page.evaluate(() => Number(document.getElementById("edgeglow")!.style.opacity) > 0.2);
    await botStep(page);
    await page.waitForTimeout(30);
  }
  await page.screenshot({ path: `${SHOTS}/game-playing.png` });
  check(deaths <= 2, "robot plays 25 s of the real game with few crashes", `${deaths} crashes`);
  check(maxCleared >= 8, "robot passes cleanly through the openings of many walls", `${maxCleared} in one run`);
  check(glowSeen, "a clean pass makes the screen edges glow");
  check(maxSpeed > startSpeed, "speed rises", `${startSpeed.toFixed(1)} → ${maxSpeed.toFixed(1)}`);
  check(minFps >= 30, "stays smooth (30+ frames a second, headless)", `lowest ${minFps}`);

  // Stop playing: should crash soon and show game over.
  await page.waitForFunction(() => (window as any).__game.scene().state === "dead", null, { timeout: 20000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${SHOTS}/game-over.png` });
  const runsBefore = (await state(page)).runs;
  await page.keyboard.press("ArrowLeft");
  await page.waitForTimeout(150);
  s = await state(page);
  check(s.state === "playing" && s.runs === runsBefore + 1 && !s.step, "any key restarts instantly, without the tutorial");

  // Pause when the window loses focus, continue with a key.
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.waitForTimeout(100);
  check((await state(page)).state === "paused", "pauses when you switch away");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(100);
  check((await state(page)).state === "countdown", "a key starts a 3-2-1 countdown after pause");
  await page.waitForTimeout(3300);
  check((await state(page)).state === "playing", "the game carries on after the countdown");
  // M turns sound off and on without starting or stopping anything.
  const muteText = () => page.evaluate(() => document.querySelector("#hud .mute")!.textContent);
  const before = await muteText();
  await page.keyboard.press("m");
  await page.waitForTimeout(80);
  const after = await muteText();
  await page.keyboard.press("m");
  check(before !== after && (await state(page)).state === "playing", "M key switches the sound off and on", `${before} → ${after}`);
  check(errors.length === 0, "no browser errors (laptop)", errors.join(" | "));
  await ctx.close();
}

// ---- 2. Phone: portrait, touch swipes.
{
  const { page, ctx, errors } = await open("/?seed=3&tutorial=0", { width: 390, height: 844 }, true);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOTS}/game-phone-title.png` });
  await page.touchscreen.tap(195, 790); // below the title panel and its buttons
  await page.waitForTimeout(200);
  check((await state(page)).state === "playing", "tap starts the game on a phone");
  // Swipes, sent as real touch-type pointer events.
  const swipe = async (dx: number, dy: number) => {
    await page.evaluate(
      ([dx, dy]: [number, number]) => {
        const el = document.querySelector("#game")!;
        const opts = (x: number, y: number) => ({ pointerId: 7, pointerType: "touch", clientX: x, clientY: y, bubbles: true, isPrimary: true });
        el.dispatchEvent(new PointerEvent("pointerdown", opts(195, 600)));
        el.dispatchEvent(new PointerEvent("pointermove", opts(195 + dx / 2, 600 + dy / 2)));
        el.dispatchEvent(new PointerEvent("pointermove", opts(195 + dx, 600 + dy)));
        el.dispatchEvent(new PointerEvent("pointerup", opts(195 + dx, 600 + dy)));
      },
      [dx, dy] as [number, number],
    );
    await page.waitForTimeout(60);
  };
  await swipe(-80, 0);
  let s = await state(page);
  check(s.lane === -1, "swipe left changes lane", `lane ${s.lane}`);
  await page.waitForTimeout(400);
  const camX = await page.evaluate(() => (window as any).__game.scene().camera.position.x as number);
  check(camX < -0.5, "the view slides left with the player", `camera x ${camX.toFixed(2)}`);
  await swipe(80, 0);
  await swipe(80, 0);
  s = await state(page);
  check(s.lane === 1, "swipe right twice moves two lanes", `lane ${s.lane}`);
  await swipe(0, -80);
  s = await state(page);
  check(s.jumping, "swipe up jumps");
  await page.waitForTimeout(700);
  await swipe(0, 80);
  s = await state(page);
  check(s.sliding, "swipe down slides");
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/game-phone-playing.png` });
  check(errors.length === 0, "no browser errors (phone)", errors.join(" | "));
  await ctx.close();
}

// ---- 3. Resizing the window mid-game keeps working.
{
  const { page, ctx, errors } = await open("/?seed=4&tutorial=0");
  await page.keyboard.press("Enter");
  await page.setViewportSize({ width: 600, height: 900 });
  await page.waitForTimeout(300);
  await page.setViewportSize({ width: 1600, height: 800 });
  await page.waitForTimeout(300);
  const size = await page.evaluate(() => (window as any).__game.size());
  check(size === "1600x800", "game resizes with the window", size);
  check(errors.length === 0, "no browser errors (resize)", errors.join(" | "));
  await ctx.close();
}

// ---- 1b. Evolved UI: a first visit shows only Play; menus appear after runs, marked NEW!
{
  const { page, ctx, errors } = await open("/?seed=3&tutorial=0", undefined, false, true);
  const vis = (sel: string) => page.locator(sel).first().isVisible();
  check(!(await vis('[data-x="hangar"]')) && !(await vis("#hud .missions .mi")) && !(await vis('[data-x="daily"]')), "first visit: only the Play buttons (no hangar, missions or daily yet)");
  check(await vis('[data-act="keys"]'), "first visit: Play is there");
  const endRun = async () => {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    await page.evaluate(() => ((window as any).__game.scene().world.alive = false));
    await page.waitForTimeout(400);
  };
  await endRun();
  // The crash screen stays simple: score, Play again, Menu (and Share). Everything else is on the home screen.
  check((await vis('#hud .panel .big')) && (await vis('[data-act="keys"]')) && (await vis('[data-act="menu"]')), "crash screen: big score, Play again and Menu");
  check(!(await vis('[data-x="hangar"]')) && !(await vis("#hud .rank")) && !(await vis("#hud .boosters")) && !(await vis('[data-act="head"]')) && !(await vis('[data-act="recal"]')), "crash screen: no hangar, rank, boosters or head buttons");
  await page.click('[data-act="menu"]');
  await page.waitForTimeout(200);
  check((await state(page)).state === "title", "Menu goes back to the home screen");
  check((await vis('[data-x="hangar"]')) && (await page.locator('[data-x="hangar"] .new').count()) === 1, "after the first run: Hangar appears with a NEW! tag");
  check(await vis("#hud .missions .mi"), "after the first run: missions appear");
  check(/5 gaps/.test((await page.locator("#hud .missions").textContent()) ?? ""), "the first mission is an easy one (5 gaps)");
  check(!(await vis('[data-x="board"]')), "the leaderboard waits for the second run");
  await endRun();
  await page.click('[data-act="menu"]');
  await page.waitForTimeout(200);
  check((await vis('[data-x="board"]')) && (await vis('[data-x="daily"]')), "after the second run: Daily challenge and Leaderboard appear");
  await page.click('[data-x="hangar"]');
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  check((await page.locator('[data-x="hangar"] .new').count()) === 0, "NEW! goes away once you've opened it");
  check(await vis("#hud .panel .fine"), "home screen shows the privacy note");
  const log = await page.evaluate(() => { const st = (window as any).__game.scene().stats; return { enabled: st.enabled, log: st.log }; });
  check(!log.enabled && log.log.length === 1 && log.log[0].again === true && log.log[0].ctl === "keys",
    "stats: one record per run with play-again marked (never sent from test copies)", JSON.stringify(log));
  check(errors.length === 0, "no browser errors (first visit)", errors.join(" | "));
  await ctx.close();
}

// ---- 3b. Missions, gems, hangar, daily bonus and the "your best" flag.
{
  const { page, ctx, errors } = await open("/?seed=4&tutorial=0");
  await page.evaluate(() => {
    localStorage.setItem("nodrunner.shop", JSON.stringify({ gems: 200, owned: ["ship-classic", "trail-cyan"], ship: "ship-classic", trail: "trail-cyan", lastBonusDay: "" }));
    localStorage.setItem("nodrunner.bestDistance", "120");
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  await page.waitForTimeout(400);
  const missionRows = await page.locator("#hud .missions .mi").count();
  check(missionRows === 3, "title shows three missions", `${missionRows}`);
  await page.click('[data-x="hangar"]');
  await page.waitForTimeout(200);
  check(await page.locator("#hangar").isVisible(), "hangar opens");
  await page.keyboard.press("Enter"); // must not start a run while the hangar is open
  check((await state(page)).state === "title", "keys don't start a run while in the hangar");
  await page.click('#hangar [data-id="ship-mint"]');
  await page.waitForTimeout(100);
  const shop = await page.evaluate(() => (window as any).__game.scene().shop);
  check(shop.ship === "ship-mint" && shop.gems === 50, "buying a ship spends gems and equips it", `${shop.ship} ${shop.gems}`);
  const tooDear = await page.locator('#hangar [data-id="ship-gold"]').isDisabled();
  check(tooDear, "items you can't afford can't be bought");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  check(!(await page.locator("#hangar").isVisible()), "Escape closes the hangar");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const bonus = await page.evaluate(() => (window as any).__game.scene().shop.gems);
  check(bonus === 150, "first run of the day gives the daily bonus", `${bonus} gems`);
  // Fly past the best distance with the shield kept on, then end the run.
  let flagSeen = false;
  for (let i = 0; i < 80; i++) {
    const d = await page.evaluate(() => {
      const g = (window as any).__game.scene();
      g.world.shield = true;
      return g.world.distance as number;
    });
    if (await page.evaluate(() => (window as any).__game.scene().bestFlag.visible)) flagSeen = true;
    if (d > 130) break;
    await page.waitForTimeout(200);
  }
  check(flagSeen, "the YOUR BEST flag appears on the track");
  const coins = await page.evaluate(() => {
    const w = (window as any).__game.scene().world;
    w.coins += 7;
    w.shield = false;
    w.alive = false;
    return w.coins as number;
  });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => JSON.parse(localStorage.getItem("nodrunner.shop")!).gems);
  check(after >= 150 + coins, "gems from the run are saved", `${after}`);
  check(errors.length === 0, "no browser errors (missions and hangar)", errors.join(" | "));
  await ctx.close();
}

// ---- 3e. Pilot rank: points after every run, a reward at each new rank.
{
  const { page, ctx, errors } = await open("/?seed=8&tutorial=0");
  await page.evaluate(() => localStorage.setItem("nodrunner.rank", JSON.stringify({ rank: 2, points: 245, unlocked: [] })));
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  const bar = (await page.locator("#hud .rank").textContent()) ?? "";
  check(/PILOT RANK 2/.test(bar) && /Bubblegum/.test(bar), "start screen shows your pilot rank and what the next rank unlocks", bar.replace(/\s+/g, " "));
  await page.keyboard.press("Enter");
  await page.evaluate(async () => {
    const g = (window as any).__game.scene();
    const keep = setInterval(() => (g.world.shield = true), 30);
    await new Promise((r) => setTimeout(r, 2500));
    clearInterval(keep);
    g.world.coins += 10;
    g.world.shield = false;
    g.world.alive = false;
  });
  await page.waitForTimeout(3000);
  const r = await page.evaluate(() => {
    const g = (window as any).__game.scene();
    return { rank: g.rank.rank, owned: g.shop.owned.includes("trail-pink"), saved: JSON.parse(localStorage.getItem("nodrunner.rank")!).rank };
  });
  check(r.rank === 3 && r.saved === 3, "a run's points raise your rank (and it's saved)", JSON.stringify(r));
  check(r.owned, "the rank reward is given (Bubblegum trail unlocked)");
  await page.click('[data-act="menu"]');
  await page.waitForTimeout(200);
  check(/\+\d+/.test((await page.locator("#hud .rank .gain").textContent()) ?? ""), "the home screen shows the rank points you just earned");
  check(errors.length === 0, "no browser errors (rank)", errors.join(" | "));
  await ctx.close();
}

// ---- 3h. Boosters (pilot rank 4+): one free a day, then they cost gems.
{
  const { page, ctx, errors } = await open("/?seed=4&tutorial=0");
  check(!(await page.locator("#hud .boosters").isVisible()), "boosters stay hidden until pilot rank 4");
  await page.evaluate(() => {
    localStorage.setItem("nodrunner.rank", JSON.stringify({ rank: 4, points: 0, unlocked: ["boosters"] }));
    const shop = JSON.parse(localStorage.getItem("nodrunner.shop") ?? "null");
    if (shop) localStorage.setItem("nodrunner.shop", JSON.stringify({ ...shop, gems: 100 }));
  });
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  await page.evaluate(() => ((window as any).__game.scene().shop.gems = 100));
  const row = page.locator("#hud .boosters");
  check((await row.isVisible()) && /FREE TODAY/.test((await row.textContent()) ?? ""), "at rank 4 the booster row shows, with one free today");
  await page.click('[data-b="turbo"]');
  check((await page.locator('[data-b="turbo"].on').count()) === 1 && (await state(page)).state === "title", "picking a booster doesn't start the run");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const r = await page.evaluate(() => {
    const g = (window as any).__game.scene();
    return { turbo: g.world.turboLeft, gems: g.shop.gems, free: JSON.parse(localStorage.getItem("nodrunner.boosters")!).freeDay };
  });
  check(r.turbo > 0 && r.gems >= 100, "Turbo start is used on the run, free the first time (gems not taken)", JSON.stringify(r));
  await page.evaluate(() => ((window as any).__game.scene().world.alive = false));
  await page.waitForTimeout(500);
  check(!(await row.isVisible()), "boosters aren't on the crash screen");
  await page.click('[data-act="menu"]');
  await page.waitForTimeout(200);
  check(/60 ◆/.test((await row.textContent()) ?? "") && !/FREE TODAY/.test((await row.textContent()) ?? ""), "after the free one, boosters cost gems");
  await page.click('[data-b="shield"]');
  const before = await page.evaluate(() => (window as any).__game.scene().shop.gems);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  const r2 = await page.evaluate(() => {
    const g = (window as any).__game.scene();
    return { shield: g.world.shield, gems: g.shop.gems };
  });
  check(r2.shield && r2.gems === before - 40, "a paid booster costs its gems (Shield, 40)", JSON.stringify({ before, ...r2 }));
  check(errors.length === 0, "no browser errors (boosters)", errors.join(" | "));
  await ctx.close();
}

// ---- 3f. Treasure drone: stay in its lane to catch it for gems.
{
  const { page, ctx, errors } = await open("/?seed=9&tutorial=0");
  await page.keyboard.press("Enter");
  const r = await page.evaluate(async () => {
    const g = (window as any).__game.scene();
    const w = g.world;
    await new Promise((r) => setTimeout(r, 500));
    const before = w.coins;
    const d = w.spawn("drone", w.lane, 12, 0);
    d.age = 0;
    // Follow it (and keep a shield on so walls don't end the run).
    const follow = setInterval(() => {
      w.shield = true;
      const dr = w.drone;
      if (dr) {
        w.lane = dr.lane;
        w.laneX = dr.lane;
      }
    }, 16);
    let seen = false;
    for (let i = 0; i < 60 && w.drones === 0; i++) {
      if (w.drone && g.live.get(w.drone.id)?.obj.visible) seen = true;
      await new Promise((r) => setTimeout(r, 100));
    }
    clearInterval(follow);
    return { caught: w.drones, gems: w.coins - before, seen };
  });
  check(r.seen, "the treasure drone appears on the track");
  check(r.caught === 1 && r.gems >= 10, "staying in its lane catches the drone for gems", JSON.stringify(r));
  check(errors.length === 0, "no browser errors (drone)", errors.join(" | "));
  await ctx.close();
}

// ---- 3c. Music: one free track on a smooth loop by default; Mashup toggle next to the sound button (remembered);
//      the player's own songs are saved on the device and then played instead.
{
  const { page, ctx, errors } = await open("/?seed=5&tutorial=0");
  const mixBtn = page.locator("#hud .mashup");
  const songsBtn = page.locator('#hud [data-x="songs"]');
  check(await mixBtn.isVisible(), "Mashup button is on the main screen, next to the sound button");
  check((await mixBtn.textContent())!.includes("ON"), "Mashup is on by default");
  await mixBtn.click(); // turn it off for the one-track check
  await page.waitForTimeout(100);
  check((await mixBtn.textContent())!.includes("OFF"), "Mashup can be turned off");
  check(await songsBtn.isVisible(), "MY SONGS button is on the main screen");
  const credit = await page.locator("#hud .songs small").textContent();
  check(/Kevin MacLeod/.test(credit ?? ""), "music credit is shown on the main screen", credit ?? "");
  await page.keyboard.press("Enter");
  const loaded = await page
    .waitForFunction(() => (window as any).__game.scene().audio.music?.decks?.[0]?.track?.kind === "song" || (window as any).__game.scene().audio.music?.decks?.some((d: any) => d.track.kind === "song"), null, { timeout: 15000 })
    .then(() => true, () => false);
  check(loaded, "a music track file loads and plays");
  const m0 = await page.evaluate(async () => {
    const g = (window as any).__game.scene();
    const a = g.audio;
    const keep = setInterval(() => (g.world.shield = true), 50); // no crashes during this check
    await new Promise((r) => setTimeout(r, 3000)); // let any loading blend finish
    const before = a.music.mixes;
    for (let i = 0; i < 10; i++) a.pass(i + 1);
    await new Promise((r) => setTimeout(r, 5000));
    clearInterval(keep);
    return { playing: a.music.playing, extraMixes: a.music.mixes - before, track: a.music.decks.at(-1)?.track?.name };
  });
  check(m0.playing && m0.extraMixes === 0, "with Mashup off, one track keeps playing (no track changes)", JSON.stringify(m0));
  await page.keyboard.press("p");
  await page.waitForTimeout(200);
  check(await mixBtn.isVisible(), "Mashup button is there on the pause screen");
  await mixBtn.click();
  await page.waitForTimeout(100);
  check((await state(page)).state === "paused", "clicking Mashup doesn't unpause the game");
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  check((await mixBtn.textContent())!.includes("ON"), "Mashup choice is remembered after reload");
  await page.keyboard.press("Enter");
  const m1 = await page.evaluate(async () => {
    const g = (window as any).__game.scene();
    const m = g.audio.music;
    const keep = setInterval(() => (g.world.shield = true), 50);
    const until = async (f: () => boolean, ms: number) => {
      for (let t = 0; t < ms && !f(); t += 100) await new Promise((r) => setTimeout(r, 100));
    };
    await until(() => m.decks.length === 1 && m.decks[0].track.kind === "song" && !!m.free[1].buffer, 20000);
    await new Promise((r) => setTimeout(r, 1000));
    const before = m.mixes;
    for (let i = 0; i < 8; i++) g.audio.pass(i + 1);
    await until(() => m.mixes > before, 6000);
    clearInterval(keep);
    return { mixes: m.mixes - before, now: m.decks.at(-1)?.track?.name };
  });
  check(m1.mixes === 1 && m1.now === "Delightful D", "Mashup blends into the next song after 8 clean walls", JSON.stringify(m1));
  // The player's own song: a made-up 120 BPM drum loop. Saved on the device, then played instead of the free tracks.
  const song = await page.evaluate(async () => {
    const rate = 22050, secs = 12, n = rate * secs;
    const buf = new ArrayBuffer(44 + n * 2);
    const v = new DataView(buf);
    const w = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true);
    v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const t = (i / rate) % 0.5;
      v.setInt16(44 + i * 2, Math.sin(t * 2 * Math.PI * 60) * Math.exp(-t / 0.03) * 0.8 * 32767, true);
    }
    const m = (window as any).__game.scene().audio.music;
    const added = await m.addSongs([new File([buf], "my song.wav", { type: "audio/wav" })]);
    await m.prepare(m.own[0]);
    return { added, bpm: m.own[0]?.bpm, playlist: m.playlist.map((t: any) => t.name) };
  });
  check(song.added === 1 && Math.abs(song.bpm - 120) < 2 && song.playlist.join() === "my song", "your own song loads on the device, its tempo is found, and only your songs play", JSON.stringify(song));
  const loop = await page.evaluate(async () => {
    const g = (window as any).__game.scene();
    const m = g.audio.music;
    g.audio.setMixMode(false);
    const keep = setInterval(() => (g.world.shield = true), 50);
    const until = async (f: () => boolean, ms: number) => {
      for (let t = 0; t < ms && !f(); t += 100) await new Promise((r) => setTimeout(r, 100));
    };
    await until(() => m.decks.length === 1 && m.decks[0].track.name === "my song", 15000);
    const before = m.mixes;
    let maxDecks = 0;
    for (let t = 0; t < 16000; t += 200) {
      maxDecks = Math.max(maxDecks, m.decks.length);
      await new Promise((r) => setTimeout(r, 200));
    }
    clearInterval(keep);
    return { loops: m.mixes - before, track: m.decks.at(-1)?.track?.name, maxDecks, playing: m.playing };
  });
  check(loop.loops >= 1 && loop.track === "my song" && loop.maxDecks <= 2, "at the end of a song it blends smoothly back into its own start", JSON.stringify(loop));
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  await page.keyboard.press("Enter"); // sound starts after a key
  await page.waitForTimeout(1500);
  const kept = await page.evaluate(() => (window as any).__game.scene().audio.music?.own.map((t: any) => t.name));
  check(JSON.stringify(kept) === '["my song"]', "your songs are still there after reloading (saved on the device)", JSON.stringify(kept));
  await page.evaluate(() => (window as any).__game.scene().audio.music.clearSongs());
  check(errors.length === 0, "no browser errors (music)", errors.join(" | "));
  await ctx.close();
}

// ---- 3d. Online: leaderboard screen, nickname, score submission, daily challenge, share, "beat my score" link.
//      The server is simulated here (it's tested on its own in tests/unit/scores-api.test.ts).
{
  const { page, ctx, errors } = await open("/?seed=6&tutorial=0&beat=4321&by=Asha&daily=1");
  const posted: any[] = [];
  await page.route("**/api/scores**", async (route) => {
    const req = route.request();
    if (req.method() === "POST") {
      posted.push(JSON.parse(req.postData() ?? "{}"));
      return route.fulfill({ json: { ok: true, ranks: { week: 3, all: 17, ...(posted.at(-1).daily ? { day: 2 } : {}) } } });
    }
    const board = new URL(req.url()).searchParams.get("board");
    return route.fulfill({ json: { board, scores: [{ name: "Asha", score: 4321, distance: 3000 }, { name: "TestPilot", score: 900, distance: 800 }] } });
  });
  const note = await page.locator("#hud .extras small").textContent();
  check(/Asha scored 4,321/.test(note ?? ""), "a \"beat my score\" link shows who to beat on the start screen", note ?? "");
  check(await page.locator('[data-x="daily"]').isVisible(), "Daily challenge button on the start screen");
  await page.click('[data-x="board"]');
  await page.waitForTimeout(300);
  check(await page.locator("#boards").isVisible(), "leaderboard screen opens");
  check((await page.locator("#boards .rows li").count()) === 2, "leaderboard lists the top scores");
  await page.fill("#boards .nick input", "sh1t");
  await page.click('#boards .nick button[type="submit"]');
  await page.waitForTimeout(150);
  check(/friendlier/.test((await page.locator("#boards .nick small").textContent()) ?? ""), "rude nicknames are refused");
  await page.fill("#boards .nick input", "TestPilot");
  await page.click('#boards .nick button[type="submit"]');
  await page.waitForTimeout(300);
  check((await page.locator("#boards .rows li.me").count()) === 1, "your nickname is saved and highlighted on the board");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  check(!(await page.locator("#boards").isVisible()) && (await state(page)).state === "title", "Escape closes the leaderboard");
  // Daily challenge: the same course (seed) for everyone today.
  await page.click('[data-x="daily"]');
  await page.waitForTimeout(300);
  const d = await page.evaluate(() => {
    const g = (window as any).__game.scene();
    return { day: g.dailyDay, seed: g.world.seed ?? g.world.rngSeed, state: g.state };
  });
  check(d.state === "playing" && /^\d{4}-\d{2}-\d{2}$/.test(d.day ?? ""), "Daily challenge starts today's course", JSON.stringify(d));
  // End the run with a believable score, then check it was sent and ranked.
  await page.evaluate(async () => {
    const g = (window as any).__game.scene();
    const keep = setInterval(() => (g.world.shield = true), 30);
    await new Promise((r) => setTimeout(r, 4000));
    clearInterval(keep);
    g.world.coins += 5; // over the 50-point minimum for the board
    g.world.shield = false;
    g.world.alive = false;
  });
  await page.waitForTimeout(800);
  check(posted.length === 1 && posted[0].name === "TestPilot" && posted[0].daily === d.day, "the run is sent to the leaderboard with your nickname", JSON.stringify(posted[0] ?? {}));
  const line = (await page.locator("#hud .extras small").textContent()) ?? "";
  check(/#2 today/.test(line) && /#3 this week/.test(line), "game over shows your leaderboard places", line);
  check(await page.locator('[data-x="share"]').isVisible(), "Share button after a run");
  await ctx.grantPermissions(["clipboard-read", "clipboard-write"]);
  const dl = page.waitForEvent("download", { timeout: 8000 }).catch(() => null);
  await page.click('[data-x="share"]');
  const file = await dl;
  await page.waitForTimeout(500);
  check(!!file && file.suggestedFilename() === "nod-runner-score.png", "Share makes a score card picture", file?.suggestedFilename() ?? "no download");
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ""));
  check(/beat=\d+/.test(clip) && /by=TestPilot/.test(clip) && /daily=/.test(clip), "Share copies a \"beat my score\" link", clip);
  check(/[?&]g=1/.test(clip), "the link carries your ghost so friends can race it");
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("nodrunner.dailyGhost") ?? "null"));
  check(saved?.day === d.day && /^1/.test(saved?.g ?? ""), "your best daily run is kept as a ghost to race next time");
  await page.waitForTimeout(600);
  await page.click('[data-act="keys"]');
  await page.waitForTimeout(400);
  check(await page.evaluate(() => !!(window as any).__game.scene().ghost && !!(window as any).__game.scene().dailyDay), "playing the daily again races your own best ghost");
  check(errors.length === 0, "no browser errors (online)", errors.join(" | "));
  await ctx.close();
}

// ---- 3g. Ghost race from a friend's link: their see-through ship flies their moves on the same course.
{
  const g = encodeGhost({ end: 60, moves: [{ d: 8, a: "left" }] });
  const { page, ctx, errors } = await open(`/?tutorial=0&beat=500&by=Asha&gs=5&g=${g}`);
  const btn = page.locator('[data-x="ghost"]');
  check((await btn.isVisible()) && /ASHA/.test((await btn.textContent()) ?? ""), "a friend's link shows \"Race Asha's ghost\"");
  await btn.click();
  const r = await page.evaluate(async () => {
    const s = (window as any).__game.scene();
    const keep = setInterval(() => (s.world.shield = true), 30);
    const out: Record<string, unknown> = { seed: s.world.seed, state: s.state };
    while (s.world.distance < 14) await new Promise((r) => setTimeout(r, 50));
    out.ghostLane = s.ghost?.lane;
    out.visible = s.ghostShip.root.visible;
    while (s.world.distance < 62 && s.world.alive) await new Promise((r) => setTimeout(r, 50));
    out.passed = s.ghostPassed;
    clearInterval(keep);
    s.world.shield = false;
    return out;
  });
  check(r.state === "playing" && r.seed === 5, "racing starts on your friend's course", JSON.stringify(r));
  check(r.ghostLane === -1 && r.visible === true, "the ghost ship flies their moves", JSON.stringify(r));
  check(r.passed === true, "flying past where their run ended beats the ghost");
  check(errors.length === 0, "no browser errors (ghost)", errors.join(" | "));
  await ctx.close();
}

// ---- 4. Error panel works on the game page.
// ---- Settings (⚙), switching controls any time, and the gold drone explaining itself.
{
  const { page, ctx, errors } = await open("/?seed=9&tutorial=0");
  await page.click("#hud .setbtn");
  await page.waitForTimeout(200);
  check(await page.locator("#settings").isVisible(), "⚙ opens Settings from the home screen");
  check((await page.locator('#settings [data-s="keys"].on').count()) === 1 && (await page.locator('#settings [data-s="head"]').isVisible()), "Settings shows Head / Keys with the current choice");
  await page.keyboard.press("Enter");
  check((await state(page)).state === "title", "keys don't start a run while Settings is open");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(100);
  check(!(await page.locator("#settings").isVisible()) && (await page.locator("#hud .panel").isVisible()), "Escape closes Settings, back to the menu");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  await page.click("#hud .setbtn");
  await page.waitForTimeout(150);
  check((await state(page)).state === "paused" && (await page.locator("#settings").isVisible()), "⚙ during a run pauses it first");
  await page.click("#settings .close");
  await page.waitForTimeout(150);
  await page.keyboard.press("Enter"); // resume (3-2-1)
  await page.waitForTimeout(3300);
  await page.evaluate(() => {
    const w = (window as any).__game.scene().world;
    w.spawn("drone", w.lane === 1 ? -1 : 1, 14, 0).age = 0;
  });
  await page.waitForTimeout(300);
  const hint = (await page.locator("#hud .prompt").textContent()) ?? "";
  check(/Gold drone/.test(hint) && /(left|right|Stay in its lane)/.test(hint), "the gold drone shows a hint saying how to catch it", hint);
  await page.evaluate(() => ((window as any).__game.scene().world.alive = false));
  await page.waitForTimeout(500);
  const sw = page.locator('[data-act="switch"]');
  check((await sw.isVisible()) && /Use head/.test((await sw.textContent()) ?? ""), "crash screen: a button to switch to head controls");
  check(errors.length === 0, "no browser errors (settings)", errors.join(" | "));
  await ctx.close();
}

// ---- Saying no to the camera is a normal choice: a friendly line on the home screen, no error box, keep playing.
{
  const ctx = await browser.newContext({ viewport: { width: 360, height: 660 }, hasTouch: true, isMobile: true }); // no camera permission
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?tutorial=0&head=0`);
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  await page.tap('[data-act="head"]');
  await page.waitForFunction(() => (window as any).__game.scene().head.status === "error", null, { timeout: 30000 });
  await page.waitForFunction(() => /camera/i.test(document.querySelector("#hud .panel p")?.textContent ?? ""), null, { timeout: 5000 }).catch(() => {});
  const text = (await page.locator("#hud .panel p").textContent()) ?? "";
  await page.screenshot({ path: `${SHOTS}/camera-denied-phone.png` });
  check(!(await page.locator("#error-panel").isVisible()), "camera refused: no error box");
  check(/camera/i.test(text) && /swipes/.test(text) && /Play with your head/.test(text), "camera refused or missing: a friendly phone message says what to do, or to swipe", text);
  check(!/claude/i.test(await page.content()), "the page never mentions Claude");
  check((await page.locator('[data-act="head"]').isVisible()) && (await page.locator('[data-act="keys"]').isVisible()), "camera refused: can try again or play with touch");
  await ctx.close();
}
{
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?testerror`);
  await page.waitForSelector("#error-panel", { timeout: 5000 });
  await page.click("#error-panel .ep-copy");
  await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  check(clip.includes("Nod Runner error report") && clip.includes('"game"'), "game page error report includes game info");
  await ctx.close();
}

await browser.close();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll game checks passed");
process.exit(failures ? 1 : 0);
