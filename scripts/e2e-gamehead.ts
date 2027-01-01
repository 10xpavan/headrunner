// Headless browser checks for head controls inside the game, using a fake webcam video of a face that
// tilts left and right, nods up (11 s) and down (13 s), looping every 18 s.
// Usage: bun scripts/e2e-gamehead.ts (needs a server; BASE sets its address).
import { chromium } from "playwright";
import { existsSync, mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://127.0.0.1:5173";
const VIDEO = "tests/fixtures/head-moves.mjpeg";
const SHOTS = "test-results";
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(VIDEO)) await Bun.$`bun scripts/make-test-video.ts`;

let failures = 0;
const T0 = Date.now();
function step(name: string) {
  console.log(`  [${((Date.now() - T0) / 1000).toFixed(0)}s] ${name}`);
}
setTimeout(() => {
  console.log("FAIL  watchdog: the game head test took over 3 minutes");
  process.exit(1);
}, 180000).unref();
function check(ok: boolean, what: string, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  — " + detail : ""}`);
  if (!ok) failures++;
}

step("launch browser with fake webcam");
const browser = await chromium.launch({
  args: [
    "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
    "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${VIDEO}`,
  ],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().startsWith("INFO:")) errors.push(m.text());
});
step("open game with head controls");
// Record whether the face tracker was already loaded when the camera question was asked (it shouldn't be:
// the question must come straight away, with the download happening at the same time).
await page.addInitScript(() => {
  const md = navigator.mediaDevices;
  const orig = md.getUserMedia.bind(md);
  md.getUserMedia = (c) => {
    (window as any).__askedBeforeTracker = !(window as any).__game?.scene()?.head?.tracker?.ready;
    return orig(c);
  };
});
await page.goto(`${BASE}/?head=1&skipcal&tutorial=0&nolight&seed=3`);

const g = () =>
  page.evaluate(() => {
    const s = (window as any).__game.scene();
    return {
      state: s.state as string,
      head: s.head.status as string,
      moves: s.head.moves as number,
      face: s.head.faceVisible as boolean,
      source: s.controls.lastSource as string,
      lane: s.world.lane as number,
      pauseReason: s.pauseReason as string,
    };
  });

await page.waitForFunction(() => (window as any).__game.scene().head.status === "ready", null, { timeout: 60000 });
check(true, "head controls start (camera on, face tracker loaded)");
const camBox = await page.locator(".camwin").boundingBox();
const layout = await page.evaluate(() => (window as any).__game.scene().camRects.normal);
check(
  !!camBox && Math.abs(camBox.x - layout.x) < 2 && Math.abs(camBox.y - layout.y) < 2,
  "webcam window sits in its reserved corner",
  JSON.stringify(camBox),
);

step("wait for a nod up to start the run (hands-free start)");
await page.waitForFunction(() => (window as any).__game.scene().state === "countdown", null, { timeout: 40000 });
let s = await g();
check(s.state === "countdown" && s.source === "head", "a nod up starts a 3-2-1 countdown");
await page.screenshot({ path: `${SHOTS}/gamehead-countdown.png` });
await page.waitForFunction(() => (window as any).__game.scene().state === "playing", null, { timeout: 6000 });
check(true, "countdown ends and the run starts");

step("play with head moves for 20 s (shield kept on so the run continues)");
const movesAtStart = (await g()).moves;
const lanes = new Set<number>();
for (let i = 0; i < 80; i++) {
  await page.evaluate(() => {
    const w = (window as any).__game.scene().world;
    w.shield = true;
  });
  s = await g();
  if (s.state === "playing") lanes.add(s.lane);
  await page.waitForTimeout(250);
}
s = await g();
await page.screenshot({ path: `${SHOTS}/gamehead-playing.png` });
check(s.moves > movesAtStart, "head moves reach the game while playing", `${s.moves - movesAtStart} moves`);
check(lanes.size >= 2, "tilting the head changes lane", [...lanes].join(","));

step("face lost pauses; face back counts down and carries on");
await page.evaluate(() => (window as any).__game.scene().head.onFaceLost());
s = await g();
check(s.state === "paused" && s.pauseReason === "face", "losing the face pauses the game", `${s.state} ${s.pauseReason}`);
check(await page.evaluate(() => (window as any).__askedBeforeTracker === true), "the camera question comes straight away (before the face tracker has finished loading)");
check(await page.locator('[data-act="recal"]').isVisible(), "the pause menu offers \"Head not responding? Set it up again\"");
const st = await page.evaluate(() => { const st = (window as any).__game.scene().stats; return { cam: st.cam, cal: st.cal }; });
check(st.cam === "allowed", "stats know the camera was allowed", JSON.stringify(st));
await page.evaluate(() => (window as any).__game.scene().head.onFaceBack());
s = await g();
check(s.state === "countdown", "face back starts a 3-2-1 countdown", s.state);

step("switch to keys from the crash screen");
await page.waitForFunction(() => (window as any).__game.scene().state === "playing", null, { timeout: 10000 });
await page.evaluate(() => ((window as any).__game.scene().world.alive = false));
await page.waitForFunction(() => (window as any).__game.scene().state === "dead", null, { timeout: 5000 });
await page.waitForTimeout(300);
const rec = await page.evaluate(() => { const st = (window as any).__game.scene().stats; st.leave(); return st.log.at(-1); });
check(rec?.ctl === "head" && rec.tfps > 0 && rec.tms > 0 && rec.light >= 0 && rec.lost >= 1 && !!rec.gq,
  "stats: a head run records tracker speed, light and face-lost count", JSON.stringify(rec));
const sw = page.locator('[data-act="switch"]');
check((await sw.isVisible()) && /Use keys/.test((await sw.textContent()) ?? ""), "crash screen: with head on, a button to switch to keys");
await sw.click();
await page.waitForTimeout(300);
check(await page.evaluate(() => (window as any).__game.scene().head.status === "off"), "switching to keys turns head controls off");
check(/Use head/.test((await sw.textContent()) ?? ""), "…and the button now offers to switch back to head");

check(errors.length === 0, "no browser errors", errors.join(" | "));
await browser.close();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll game head checks passed");
process.exit(failures ? 1 : 0);
