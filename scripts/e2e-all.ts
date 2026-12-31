// Builds the game, serves the built copy (no live reloading), and runs every browser test against it.
import { $, spawn } from "bun";

await $`bun run build`.quiet();
const PORT = 4173;
const server = spawn(["bunx", "--bun", "vite", "preview", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
  stdout: "ignore",
  stderr: "inherit",
});
const BASE = `http://127.0.0.1:${PORT}`;
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {}
  await Bun.sleep(200);
}
let code = 0;
try {
  const runs: [string, string][] = [
    ["scripts/e2e-game.ts", ""],
    ["scripts/e2e-gamehead.ts", ""],
    ...["calibration", "dim", "errorpanel", "blocked", "tilt", "lean"].map((t) => ["scripts/e2e-headtest.ts", t] as [string, string]),
  ];
  for (const [suite, only] of runs) {
    console.log(`\n===== ${suite}${only ? " (" + only + ")" : ""} =====`);
    const r = await $`bun ${suite}`.env({ ...process.env, BASE, ONLY: only }).nothrow();
    if (r.exitCode !== 0) code = 1;
  }
} finally {
  server.kill();
}
console.log(code ? "\nSOME BROWSER CHECKS FAILED" : "\nALL BROWSER CHECKS PASSED");
process.exit(code);
