// Headless browser checks for the head controls test page.
// Needs the dev server running (bun run dev). Usage: bun scripts/e2e-headtest.ts
import { chromium, type Browser } from "playwright";
import { existsSync, mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://127.0.0.1:5173";
const VIDEO = "tests/fixtures/head-moves.mjpeg";
const DIM_VIDEO = "tests/fixtures/head-moves-dim.mjpeg";
const SHOTS = "test-results";
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(VIDEO) || !existsSync(DIM_VIDEO)) await Bun.$`bun scripts/make-test-video.ts`;

let failures = 0;
// Every step logs its time; a watchdog stops the run if one step takes over 2 minutes, instead of hanging.
const T0 = Date.now();
let lastStep = "start";
let lastStepAt = Date.now();
function step(name: string) {
  lastStep = name;
  lastStepAt = Date.now();
  console.log(`  [${((Date.now() - T0) / 1000).toFixed(0)}s] ${name}`);
}
setInterval(() => {
  if (Date.now() - lastStepAt > 120000) {
    console.log(`FAIL  watchdog: stuck for 2 minutes at step "${lastStep}"`);
    process.exit(1);
  }
}, 5000).unref();
function check(ok: boolean, what: string, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  — " + detail : ""}`);
  if (!ok) failures++;
}

async function launch(withFakeCamera: boolean, video = VIDEO): Promise<Browser> {
  const args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  if (withFakeCamera)
    args.push("--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${video}`);
  return chromium.launch({ args });
}

type Ev = { t: number; g: string; mode: string };

async function headMoves(mode: "tilt" | "lean", expected: string[]) {
  step(`${mode}: launch browser`);
  const browser = await launch(true);
  const ctx = await browser.newContext({
    permissions: ["camera", "clipboard-read", "clipboard-write"],
    viewport: { width: 1280, height: 900 },
  });
  const page = await ctx.newPage();
  const consoleErrors: string[] = [];
  // MediaPipe prints harmless "INFO:"/"W0000" start-up notes through console.error; ignore those.
  page.on("console", (m) => m.type() === "error" && !/^(INFO:|[IW]\d{4} )/.test(m.text()) && consoleErrors.push(m.text()));
  page.on("pageerror", (e) => consoleErrors.push(String(e)));
  step(`${mode}: open page`);
  await page.goto(`${BASE}/headtest.html?mode=${mode}&sens=1&vsens=1&skipcal&nolight`);
  await page.click("#start");
  // Wait for tracking, then note when the fake video started.
  await page.waitForFunction(() => (window as any).__headtest.detector.debug.calibrated, null, { timeout: 30000 });
  const t0 = await page.evaluate(() => performance.now());
  // Let one full 18 s loop of the test video play (it started roughly when the camera opened).
  // The 18 s video loops. Watch two loops: the first can miss a move while tracking switches to the processor.
  step(`${mode}: watch the video for 34 s`);
  await page.waitForTimeout(34000);
  step(`${mode}: read results`);
  const res = await page.evaluate(() => {
    const h = (window as any).__headtest;
    return {
      log: h.log as Ev[],
      runsOn: h.tracker.delegate as string,
      runsOnShown: document.querySelector("#st-dev")!.textContent,
      status: document.querySelector("#status")!.textContent,
      fps: document.querySelector("#st-fps")!.textContent,
      ms: document.querySelector("#st-ms")!.textContent,
      panel: !!document.querySelector("#error-panel"),
    };
  });
  step(`${mode}: screenshot`);
  await page.screenshot({ path: `${SHOTS}/headtest-${mode}.png` });
  step(`${mode}: read report`);
  // (Copying to the clipboard is checked in the error panel test; here, check what the report contains.)
  const report: string = await page.evaluate(() => (window as any).__headtest.report());
  check(/trace/.test(report) && /lr=-?\d/.test(report) && /vertSensitivity/.test(report), `${mode}: test report includes settings and movement trace`);
  const seq = res.log.map((e) => e.g);
  console.log(`\n[${mode}] runs on ${res.runsOn}, ${res.fps} fps, ${res.ms}; status "${res.status}"`);
  console.log(`[${mode}] moves: ${res.log.map((e) => `${e.g}@${(e.t / 1000).toFixed(1)}`).join(", ")}`);
  check(consoleErrors.length === 0, `${mode}: no browser errors`, consoleErrors.join(" | "));
  check(!res.panel, `${mode}: error panel not shown`);
  check(res.runsOnShown === "processor", `${mode}: slow emulated graphics card switched to processor`, res.runsOnShown ?? "");
  check(Number(res.fps) >= 15, `${mode}: tracking at least 15 frames a second (headless, no real graphics card)`, `${res.fps}`);
  // The video loops, so look for the expected sequence as an exact run inside what we saw.
  const s = seq.join(",");
  check(s.includes(expected.join(",")), `${mode}: saw ${expected.join(", ")} in order with nothing extra`, s);
  void t0;
  step(`${mode}: close browser`);
  await browser.close();
}

async function errorPanel() {
  const browser = await launch(false);
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/headtest.html?testerror`);
  await page.waitForSelector("#error-panel", { timeout: 5000 });
  await page.click("#error-panel .ep-copy");
  await page.waitForTimeout(300);
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const label = await page.textContent("#error-panel .ep-copy");
  await page.screenshot({ path: `${SHOTS}/error-panel.png` });
  check(clip.includes("Nod Runner error report") && clip.includes("test error"), "error panel copies a report", label ?? "");
  await browser.close();
}

async function cameraBlocked() {
  const browser = await launch(false);
  const ctx = await browser.newContext(); // no camera permission
  const page = await ctx.newPage();
  await page.goto(`${BASE}/headtest.html`);
  await page.click("#start");
  await page.waitForFunction(() => document.querySelector("#status")!.className.includes("bad"), null, { timeout: 30000 });
  const status = await page.textContent("#status");
  await page.screenshot({ path: `${SHOTS}/camera-blocked.png` });
  check(/camera/i.test(status ?? ""), "blocked camera shows a plain-English message", status ?? "");
  check(await page.isEnabled("#start"), "start button usable again after a camera problem");
  step("camera blocked: close browser");
  await browser.close();
  step("camera blocked: closed");
}

// Guided calibration: face, hold still, then practise left, right, up, down (the test video does these in order).
async function calibration() {
  const browser = await launch(true);
  const ctx = await browser.newContext({ permissions: ["camera"], viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${BASE}/headtest.html?mode=tilt&sens=1&vsens=1`);
  await page.evaluate(() => localStorage.clear());
  await page.click("#start");
  const steps: string[] = [];
  const t0 = Date.now();
  let shot = false;
  while (Date.now() - t0 < 45000) {
    const st = await page.evaluate(() => {
      const h = (window as any).__headtest;
      return { open: h.wizard.open as boolean, step: h.wizard.step as string };
    });
    if (steps[steps.length - 1] !== st.step) steps.push(st.step);
    if (!shot && st.step === "jump") {
      await page.screenshot({ path: `${SHOTS}/calibration.png` });
      shot = true;
    }
    if (!st.open && steps.length > 1) break;
    await page.waitForTimeout(100);
  }
  const calibrated = await page.evaluate(() => localStorage.getItem("nodrunner.calibrated"));
  check(steps.join(",").startsWith("face,still,left,right,jump,slide,done"), "calibration walks through face, still, left, right, up, down", steps.join(" → "));
  check(calibrated === "1", "calibration is remembered");

  // Webcam window: visible, arrow lights up on a move, can shrink, hide and come back.
  const win = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".camwin")!;
    const r = el.getBoundingClientRect();
    return { shown: el.style.display !== "none", right: Math.round(innerWidth - r.right), top: Math.round(r.top), w: Math.round(r.width) };
  });
  check(win.shown && win.right < 40 && win.top < 40, "webcam window sits in the top-right corner", JSON.stringify(win));
  const lit = await page.waitForFunction(() => document.querySelector(".camwin .cw-arrow.lit"), null, { timeout: 20000 }).then(() => true, () => false);
  check(lit, "an arrow in the webcam window lights up on a move");
  await page.click(".camwin .cw-resize");
  const smallW = await page.evaluate(() => Math.round(document.querySelector<HTMLElement>(".camwin")!.getBoundingClientRect().width));
  check(smallW < win.w, "webcam window can be made smaller", `${win.w} → ${smallW}`);
  await page.click(".camwin .cw-hide");
  const hidden = await page.evaluate(() => document.querySelector<HTMLElement>(".camwin")!.style.display === "none");
  await page.screenshot({ path: `${SHOTS}/camwindow-hidden.png` });
  await page.click(".camwin-show");
  const back = await page.evaluate(() => document.querySelector<HTMLElement>(".camwin")!.style.display !== "none");
  check(hidden && back, "webcam window can be hidden and shown again");
  await page.click(".camwin .cw-recentre");
  const recentred = await page
    .waitForFunction(() => document.querySelector("#status")!.textContent!.includes("Recentred ✓"), null, { timeout: 8000 })
    .then(() => true, () => false);
  check(recentred, "one-tap recentre works and says so", (await page.textContent("#status")) ?? "");
  check(errors.length === 0, "no browser errors during calibration", errors.join(" | "));
  await browser.close();
}

// Dim room: tracking should still work, and the "bit dark" tip should show.
async function dimLight() {
  const browser = await launch(true, DIM_VIDEO);
  const ctx = await browser.newContext({ permissions: ["camera"], viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/headtest.html?mode=tilt&sens=1&vsens=1&skipcal`);
  await page.click("#start");
  const tracked = await page
    .waitForFunction(() => (window as any).__headtest.detector.debug.calibrated, null, { timeout: 30000 })
    .then(() => true, () => false);
  // Two loops of the 18 s video: the first can miss a move while tracking switches to the processor.
  await page.waitForTimeout(36000);
  const r = await page.evaluate(() => {
    const h = (window as any).__headtest;
    return {
      brightness: Math.round(h.cam.brightness),
      dimShown: !document.querySelector<HTMLElement>(".camwin .cw-dim")!.hidden,
      moves: (h.log as { g: string; t: number }[]).map((e) => `${e.g}@${(e.t / 1000).toFixed(0)}`).join(","),
    };
  });
  await page.screenshot({ path: `${SHOTS}/dim-light.png` });
  check(tracked, "face is found in dim light", `brightness ${r.brightness}`);
  check(r.dimShown, "'bit dark' tip shows in dim light");
  check(["left", "right", "jump", "slide"].every((g) => r.moves.includes(g)), "all four moves still detected in dim light", r.moves);
  await browser.close();
}

// ONLY=<name> runs one test (the full run starts each in a fresh process, which keeps them independent).
const TESTS: Record<string, () => Promise<void>> = {
  calibration,
  dim: dimLight,
  errorpanel: errorPanel,
  blocked: cameraBlocked,
  tilt: () => headMoves("tilt", ["left", "right", "jump", "slide"]),
  lean: () => headMoves("lean", ["left", "right", "jump", "slide"]),
};
const ONLY = process.env.ONLY;
for (const [name, fn] of Object.entries(TESTS)) if (!ONLY || ONLY === name) await fn();
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
