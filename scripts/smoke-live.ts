// Quick check of the live site (no scores or stats are sent: those requests are blocked here).
// Usage: bun scripts/smoke-live.ts [url]
import { chromium } from "playwright";
const BASE = process.argv[2] ?? "https://usehead.pages.dev";
let fails = 0;
const check = (ok: boolean, what: string, d = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${what}${d ? "  — " + d : ""}`); if (!ok) fails++; };
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
for (const [name, vp, touch] of [["laptop", { width: 1280, height: 720 }, false], ["phone", { width: 390, height: 844 }, true]] as const) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.route("**/api/**", (r) => (r.request().method() === "POST" ? r.fulfill({ status: 200, body: '{"ok":true}' }) : r.continue()));
  await page.goto(BASE + "/?tutorial=0&head=0&nostats");
  await page.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 30000 });
  const board = await page.evaluate(async () => (await fetch("/api/scores?board=week")).status);
  check(board === 200, `${name}: leaderboard reachable from the page`);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(6000);
  const s = await page.evaluate(() => { const g = (window as any).__game; return { state: g.scene().state, dist: g.scene().world.distance ?? 0, fps: g.fps() }; });
  check(s.state === "playing" || s.state === "dead", `${name}: game starts and runs`, JSON.stringify(s));
  await page.screenshot({ path: `/tmp/claude-1000/s/823282051729/scratchpad/live-${name}.png` });
  check(errors.length === 0, `${name}: no errors`, errors.slice(0, 3).join(" | "));
  await ctx.close();
}
await browser.close();
process.exit(fails ? 1 : 0);
