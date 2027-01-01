// "Review the stats": reads the anonymous player stats straight from the live database (via wrangler, signed in on
// this machine) and prints a plain summary for Claude to turn into the three biggest problems.
// Usage: bun run stats-review [days]   (default 30; "all" for everything)
import { confidence, margin, pct, summarize, summarySql, type Count, type SummaryRow } from "../src/game/stats";

const arg = process.argv[2] ?? "30";
const days = arg === "all" ? null : Number(arg) || 30;
const q = summarySql(days);
// wrangler's --command takes no bind values, so put the one date in directly (it's made here, never from input).
const sql = q.sql.replace("?", `'${q.args[0] ?? ""}'`).replace(/\s+/g, " ");
const proc = Bun.spawnSync(["bun", "--bun", "wrangler", "d1", "execute", "nod-runner-scores", "--remote", "--json", "--command", sql], {
  env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
});
const text = proc.stdout.toString();
if (proc.exitCode !== 0) {
  console.error("Couldn't read the stats:", proc.stderr.toString() || text);
  process.exit(1);
}
const rows = (JSON.parse(text) as { results: SummaryRow[] }[])[0]?.results ?? [];
const s = summarize(rows);
const line = (title: string, items: Count[]) => {
  const total = items.reduce((a, b) => a + b.n, 0);
  console.log(`\n${title} (n=${total}, ${confidence(total).level}):`);
  for (const i of items) console.log(`  ${String(pct(i.n, total)).padStart(3)}%  ±${margin(i.n / Math.max(1, total), total)}  ${i.n}  ${i.label}`);
};
console.log(`Period: ${days ? `last ${days} days` : "all time"}`);
console.log(`Records ${s.visits} · runs ${s.runs} · visits with no run ${s.noRun} · confidence: ${confidence(s.runs).text}`);
console.log(`Play again after a crash: ${Math.round(s.againRate * 100)}% ±${margin(s.againRate, s.againN)} (n=${s.againN})`);
console.log(`Average run ${s.avgSecs} s, average score ${s.avgScore}; tutorial runs left mid-way ${Math.round(s.tutorialQuit * 100)}% (n=${s.tutorialN})`);
line("No-run visits: where they stopped", s.noRunBecause);
line("Camera", s.camera);
line("Head setup", s.calibration);
line("Controls", s.controls);
line("Devices", s.devices);
line("What ended runs", s.ends);
line("Frame rate", s.fps);
line("Run length", s.length);
console.log("\nBy device:");
for (const d of s.byDevice) console.log(`  ${d.dev}: ${d.runs} runs, ${d.fps} fps, ${d.secs} s avg, again ${Math.round(d.again * 100)}% (n=${d.againN})`);
console.log("By controls:");
for (const c of s.byControls) console.log(`  ${c.ctl}: ${c.runs} runs, ${c.secs} s avg, score ${c.score}, again ${Math.round(c.again * 100)}% (n=${c.againN})`);
console.log(`\nHead tracking (n=${s.tracked} head runs with numbers, ${confidence(s.tracked).level}): ${s.trackerFps} checks/s, ${s.trackerMs} ms/check, face lost ${s.lostPerMin}/min`);
line("Light (head runs)", s.light);
line("Tracker speed (head runs)", s.tracker);
for (const d of s.headByDevice) console.log(`  ${d.dev}: ${d.runs} head runs, ${d.tfps} checks/s, ${d.tms} ms/check, lost ${d.lostPerMin}/min`);
line("Graphics level", s.quality);
console.log("\nExpected wall mix after the first 20 s: side gap ~45%, high gap ~27.5%, low gap ~27.5%.");
