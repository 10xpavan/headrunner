// Headless browser checks for the head controls test page.
// Needs the dev server running (bun run dev). Usage: bun scripts/e2e.ts
import { chromium, type Browser } from "playwright";
import { existsSync, mkdirSync } from "node:fs";

const BASE = process.env.BASE ?? "http://127.0.0.1:5173";
const VIDEO = "tests/fixtures/head-moves.mjpeg";
const SHOTS = "test-results";
mkdirSync(SHOTS, { recursive: true });
if (!existsSync(VIDEO)) await Bun.$`bun scripts/make-test-video.ts`;

let failures = 0;
function check(ok: boolean, what: string, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${what}${detail ? "  — " + detail : ""}`);
  if (!ok) failures++;
}

async function launch(withFakeCamera: boolean): Promise<Browser> {
  const args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
  if (withFakeCamera)
    args.push("--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${VIDEO}`);
  return chromium.launch({ args });
}

type Ev = { t: number; g: string; mode: string };

async function headMoves(mode: "tilt" | "lean", expected: string[]) {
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
  await page.goto(`${BASE}/headtest.html?mode=${mode}&sens=1`);
  await page.click("#start");
  // Wait for tracking, then note when the fake video started.
  await page.waitForFunction(() => (window as any).__headtest.detector.debug.calibrated, null, { timeout: 30000 });
  const t0 = await page.evaluate(() => performance.now());
  // Let one full 18 s loop of the test video play (it started roughly when the camera opened).
  // The 18 s video loops. Watch two loops: the first can miss a move while tracking switches to the processor.
  await page.waitForTimeout(34000);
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
  await page.screenshot({ path: `${SHOTS}/headtest-${mode}.png` });
  await page.click("#copy-report");
  await page.waitForTimeout(300);
  const report = await page.evaluate(() => navigator.clipboard.readText());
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
  await browser.close();
}

async function homePage() {
  const browser = await launch(false);
  const page = await browser.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto(BASE);
  await page.click("text=Open the head controls test");
  await page.waitForURL(/headtest/);
  check(errs.length === 0, "home page links to the test page");
  await browser.close();
}

await homePage();
await errorPanel();
await cameraBlocked();
await headMoves("tilt", ["left", "right", "jump", "slide"]);
await headMoves("lean", ["left", "right", "jump", "slide"]);
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
