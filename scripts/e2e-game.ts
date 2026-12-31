// Headless browser checks for the game itself. Needs the dev server running (bun run dev).
// A robot presses real keys, reading the game state to decide what to do.
import { chromium, type Page } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://127.0.0.1:5173";
const SHOTS = "test-results";
mkdirSync(SHOTS, { recursive: true });

let failures = 0;
function check(ok: boolean, what: string, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  — " + detail : ""}`);
  if (!ok) failures++;
}

const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

async function open(url: string, vp = { width: 1280, height: 720 }, touch = false) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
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
  const t = g.z / s.speed; // seconds until it reaches us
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
  await page.click('[data-act="hangar"]');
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

// ---- 3c. Music: one looping track by default; optional Mix mode (remembered) with the player's own songs.
{
  const { page, ctx, errors } = await open("/?seed=5&tutorial=0");
  const mixBtn = page.locator('#hud [data-act="mix"]');
  check(await mixBtn.isVisible(), "Mix mode button is on the start screen");
  check((await mixBtn.textContent())!.includes("OFF"), "Mix mode is off by default");
  check(!(await page.locator('#hud [data-act="songs"]').isVisible()), "\"Add my songs\" is hidden until Mix mode is on");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const m0 = await page.evaluate(async () => {
    const a = (window as any).__game.scene().audio;
    const w = (window as any).__game.scene().world;
    const keep = setInterval(() => (w.shield = true), 50); // no crashes during this check
    for (let i = 0; i < 10; i++) a.pass(i + 1);
    await new Promise((r) => setTimeout(r, 5000));
    clearInterval(keep);
    return { playing: a.music.playing, mixes: a.music.mixes };
  });
  check(m0.playing && m0.mixes === 0, "default music plays one track on a loop (no track changes)", JSON.stringify(m0));
  await page.keyboard.press("p");
  await page.waitForTimeout(200);
  check(await mixBtn.isVisible(), "Mix mode button is in the pause menu");
  await mixBtn.click();
  await page.waitForTimeout(100);
  check((await state(page)).state === "paused", "clicking Mix mode doesn't unpause the game");
  check(await page.locator('#hud [data-act="songs"]').isVisible(), "\"Add my songs\" appears in Mix mode");
  await page.reload();
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 15000 });
  check((await mixBtn.textContent())!.includes("ON"), "Mix mode choice is remembered after reload");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  const m1 = await page.evaluate(async () => {
    const a = (window as any).__game.scene().audio;
    const w = (window as any).__game.scene().world;
    const keep = setInterval(() => (w.shield = true), 50);
    for (let i = 0; i < 8; i++) a.pass(i + 1);
    await new Promise((r) => setTimeout(r, 4000));
    clearInterval(keep);
    return { mixes: a.music.mixes, decks: (a.music as any).decks.length };
  });
  check(m1.mixes === 1, "Mix mode blends into the next track after 8 clean passes", JSON.stringify(m1));
  // The player's own song: a made-up 120 BPM drum loop, read on the device and tempo-matched.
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
      const x = Math.sin(t * 2 * Math.PI * 60) * Math.exp(-t / 0.03) * 0.8;
      v.setInt16(44 + i * 2, x * 32767, true);
    }
    const m = (window as any).__game.scene().audio.music;
    const added = await m.addSongs([new File([buf], "my song.wav", { type: "audio/wav" })]);
    return { added, bpm: m.songs[0]?.bpm, name: m.songs[0]?.name };
  });
  check(song.added === 1 && Math.abs(song.bpm - 120) < 2, "your own song loads on the device and its tempo is found", JSON.stringify(song));
  check(errors.length === 0, "no browser errors (music)", errors.join(" | "));
  await ctx.close();
}

// ---- 4. Error panel works on the game page.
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
