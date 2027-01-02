// Makes public/og.jpg, the link-preview picture (1200x630), from a real moment of gameplay.
// Needs the dev server running (bun run dev). Run: bun scripts/make-og.ts
import { chromium } from "playwright";

const base = process.env.BASE ?? "http://127.0.0.1:5173";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
await p.goto(`${base}/?tutorial=0&seed=7&quality=high`);
await p.waitForFunction(() => (window as any).__game?.scene()?.world, null, { timeout: 20000 });
await p.keyboard.press("Enter");
await p.evaluate(async () => {
  const g = (window as any).__game.scene();
  const keep = setInterval(() => (g.world.shield = true), 30);
  await new Promise((r) => setTimeout(r, 6000));
  clearInterval(keep);
  for (const id of ["hud", "edgeglow", "camwin", "errorpanel"]) {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  }
  document.querySelectorAll(".camwin, .cw-show").forEach((e) => ((e as HTMLElement).style.display = "none"));
  const t = document.createElement("div");
  t.innerHTML = `<div style="font:900 96px Orbitron,sans-serif;letter-spacing:6px;color:#fff;text-shadow:0 0 30px #ff4fd8,0 0 8px #ff4fd8">NOD RUNNER</div>
    <div style="font:700 34px Orbitron,sans-serif;color:#6ff7ff;text-shadow:0 0 16px #29c8ff;margin-top:10px">Steer with your head. No controller.</div>`;
  Object.assign(t.style, { position: "fixed", left: "0", right: "0", top: "48px", textAlign: "center", zIndex: "99" });
  document.body.appendChild(t);
  await document.fonts.ready;
});
await p.waitForTimeout(300);
// JPEG keeps it well under the 300 KB WhatsApp allows for a large preview.
await p.screenshot({ path: "public/og.jpg", type: "jpeg", quality: 85 });
await b.close();
console.log("wrote public/og.jpg");
