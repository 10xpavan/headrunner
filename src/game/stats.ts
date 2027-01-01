// Anonymous player stats: shared rules for the game, the server (functions/api/stats.ts), the private stats page
// and `bun run stats-review`. One small record per run (or one per visit that never got to a run).
// Nothing personal: no names, no IDs, no IP addresses, no video, no exact time (only the UTC day).

export const CAMERA = ["unused", "allowed", "denied", "failed"] as const;
export const CALIBRATION = ["none", "done", "abandoned", "skipped"] as const;
export const CONTROLS = ["head", "keys", "touch"] as const;
export const DEVICES = ["desktop", "phone", "tablet"] as const;
/** What ended the run: a wall needing a lane change, a jump or a slide; the player leaving; or no run at all. */
export const ENDS = ["lane", "jump", "slide", "quit", "norun"] as const;

export type Camera = (typeof CAMERA)[number];
export type Calibration = (typeof CALIBRATION)[number];
export type Controls = (typeof CONTROLS)[number];
export type Device = (typeof DEVICES)[number];
export type End = (typeof ENDS)[number];

export interface RunStat {
  cam: Camera;
  cal: Calibration;
  ctl: Controls;
  dev: Device;
  fps: number; // average frames per second during the run (0 when there was no run)
  secs: number; // run length in seconds
  score: number;
  end: End;
  again: boolean; // did they press play again after this run
  tut: boolean; // was it the tutorial run
}

export const MAX_STAT_BYTES = 400;
export const MAX_STATS_PER_DAY = 20000; // keeps well inside D1's free 100,000 writes a day (2 writes per record)
export const KEEP_DAYS = 180;

const oneOf = <T extends readonly string[]>(list: T, v: unknown): v is T[number] => typeof v === "string" && list.includes(v);
const intIn = (v: unknown, lo: number, hi: number) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** Check a record from the outside world. Returns a clean copy, or null if anything is off. */
export function validateStat(x: unknown): RunStat | null {
  if (!x || typeof x !== "object") return null;
  const r = x as Record<string, unknown>;
  const keys = Object.keys(r);
  if (keys.length > 10 || keys.some((k) => !["cam", "cal", "ctl", "dev", "fps", "secs", "score", "end", "again", "tut"].includes(k))) return null;
  if (!oneOf(CAMERA, r.cam) || !oneOf(CALIBRATION, r.cal) || !oneOf(CONTROLS, r.ctl) || !oneOf(DEVICES, r.dev) || !oneOf(ENDS, r.end)) return null;
  if (!intIn(r.fps, 0, 240) || !intIn(r.secs, 0, 3600) || !intIn(r.score, 0, 10_000_000)) return null;
  if (typeof r.again !== "boolean" || typeof r.tut !== "boolean") return null;
  if (r.end === "norun" && (r.secs !== 0 || r.score !== 0 || r.again)) return null;
  // Head controls need the camera.
  if (r.ctl === "head" && r.cam !== "allowed") return null;
  return {
    cam: r.cam, cal: r.cal, ctl: r.ctl, dev: r.dev, end: r.end,
    fps: Math.round(r.fps as number), secs: Math.round(r.secs as number), score: Math.floor(r.score as number),
    again: r.again, tut: r.tut,
  };
}

/** Rough device type from the screen and pointer only (no browser or model details are sent). */
export function deviceType(coarsePointer: boolean, shortSide: number): Device {
  if (!coarsePointer) return "desktop";
  return shortSide < 600 ? "phone" : "tablet";
}

// ---------- Summaries (the stats page, and "review the stats")

export const FPS_BUCKETS = [
  { label: "Under 20 (choppy)", lo: 0, hi: 20 },
  { label: "20 to 29 (a bit slow)", lo: 20, hi: 30 },
  { label: "30 to 49 (smooth)", lo: 30, hi: 50 },
  { label: "50 or more (very smooth)", lo: 50, hi: 1000 },
];
export const SECS_BUCKETS = [
  { label: "Under 10 s", lo: 0, hi: 10 },
  { label: "10 to 29 s", lo: 10, hi: 30 },
  { label: "30 to 59 s", lo: 30, hi: 60 },
  { label: "1 to 3 min", lo: 60, hi: 180 },
  { label: "3 min or more", lo: 180, hi: 100000 },
];

/** One SQL query gives everything the summary needs: counts per combination (small, however many runs). */
export function summarySql(days: number | null): { sql: string; args: unknown[] } {
  const fps = FPS_BUCKETS.map((b, i) => `WHEN fps < ${b.hi} THEN ${i}`).join(" ");
  const secs = SECS_BUCKETS.map((b, i) => `WHEN secs < ${b.hi} THEN ${i}`).join(" ");
  const where = days ? "WHERE day >= ?" : "";
  return {
    sql: `SELECT day, cam, cal, ctl, dev, fend AS "end", again, tut,
        CASE ${fps} ELSE ${FPS_BUCKETS.length - 1} END AS fb,
        CASE ${secs} ELSE ${SECS_BUCKETS.length - 1} END AS sb,
        COUNT(*) AS n, SUM(score) AS score, SUM(secs) AS secs, SUM(fps) AS fps
      FROM stats ${where} GROUP BY day, cam, cal, ctl, dev, fend, again, tut, fb, sb`,
    args: days ? [sinceDay(days)] : [],
  };
}

export function sinceDay(days: number, now = new Date()): string {
  return new Date(now.getTime() - (days - 1) * 86400000).toISOString().slice(0, 10);
}

export interface SummaryRow {
  day: string; cam: Camera; cal: Calibration; ctl: Controls; dev: Device; end: End;
  again: number; tut: number; fb: number; sb: number; n: number; score: number; secs: number; fps: number;
}

export type Count = { label: string; n: number };
export interface Summary {
  visits: number; // records, incl. visits that never reached a run
  runs: number; // real runs (tutorial included)
  noRun: number; // visits that ended before any run
  byDay: Count[];
  camera: Count[]; // per visit that tried the camera
  calibration: Count[]; // per visit that started the setup
  controls: Count[]; // per run
  devices: Count[]; // per run
  ends: Count[]; // per run: what ended it
  fps: Count[]; // per run
  length: Count[]; // per run
  againRate: number; // share of finished runs followed by another run (0..1)
  againN: number; // finished runs it's based on
  avgScore: number;
  avgSecs: number;
  tutorialQuit: number; // share of tutorial runs that ended by leaving (0..1)
  tutorialN: number;
  byDevice: { dev: Device; runs: number; fps: number; secs: number; again: number; againN: number }[];
  byControls: { ctl: Controls; runs: number; secs: number; score: number; again: number; againN: number }[];
  noRunBecause: Count[]; // visits with no run: where they stopped
}

const LABELS: Record<string, string> = {
  unused: "Didn't try the camera", allowed: "Allowed", denied: "Said no", failed: "Camera didn't work",
  none: "No setup", done: "Finished the setup", abandoned: "Gave up on the setup", skipped: "Skipped the practice",
  head: "Head", keys: "Keyboard", touch: "Touch (swipe)",
  desktop: "Laptop / desktop", phone: "Phone", tablet: "Tablet",
  lane: "Wall with a side gap (move left/right)", jump: "Wall with a high gap (jump)", slide: "Wall with a low gap (slide)",
  quit: "Left mid-run", norun: "No run",
};
export const label = (k: string) => LABELS[k] ?? k;

export function summarize(rows: SummaryRow[]): Summary {
  const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);
  const list = (m: Map<string, number>, order: readonly string[]): Count[] =>
    order.filter((k) => m.has(k)).map((k) => ({ label: label(k), n: m.get(k)! }));
  const day = new Map<string, number>(), cam = new Map<string, number>(), cal = new Map<string, number>();
  const ctl = new Map<string, number>(), dev = new Map<string, number>(), end = new Map<string, number>();
  const fps = new Map<string, number>(), len = new Map<string, number>(), noRunWhy = new Map<string, number>();
  let visits = 0, runs = 0, noRun = 0, again = 0, againN = 0, score = 0, secs = 0, tutQuit = 0, tutN = 0;
  const devAgg = new Map<Device, { runs: number; fps: number; secs: number; again: number; againN: number }>();
  const ctlAgg = new Map<Controls, { runs: number; secs: number; score: number; again: number; againN: number }>();
  for (const r of rows) {
    visits += r.n;
    add(day, r.day, r.n);
    if (r.cam !== "unused") add(cam, r.cam, r.n);
    if (r.cal !== "none") add(cal, r.cal, r.n);
    if (r.end === "norun") {
      noRun += r.n;
      const why = r.cam === "denied" ? "Said no to the camera" : r.cam === "failed" ? "Camera didn't work"
        : r.cal === "abandoned" ? "Left during the head setup" : r.cam === "allowed" ? "Set up the head, then left" : "Left at the start screen";
      add(noRunWhy, why, r.n);
      continue;
    }
    runs += r.n;
    add(ctl, r.ctl, r.n);
    add(dev, r.dev, r.n);
    add(end, r.end, r.n);
    add(fps, String(r.fb), r.n);
    add(len, String(r.sb), r.n);
    score += r.score;
    secs += r.secs;
    if (r.end !== "quit") {
      againN += r.n;
      again += r.again ? r.n : 0;
    }
    if (r.tut) {
      tutN += r.n;
      if (r.end === "quit") tutQuit += r.n;
    }
    const d = devAgg.get(r.dev) ?? { runs: 0, fps: 0, secs: 0, again: 0, againN: 0 };
    d.runs += r.n; d.fps += r.fps; d.secs += r.secs;
    if (r.end !== "quit") { d.againN += r.n; d.again += r.again ? r.n : 0; }
    devAgg.set(r.dev, d);
    const c = ctlAgg.get(r.ctl) ?? { runs: 0, secs: 0, score: 0, again: 0, againN: 0 };
    c.runs += r.n; c.secs += r.secs; c.score += r.score;
    if (r.end !== "quit") { c.againN += r.n; c.again += r.again ? r.n : 0; }
    ctlAgg.set(r.ctl, c);
  }
  const days = [...day.keys()].sort();
  return {
    visits, runs, noRun,
    byDay: days.map((d) => ({ label: d, n: day.get(d)! })),
    camera: list(cam, CAMERA),
    calibration: list(cal, CALIBRATION),
    controls: list(ctl, CONTROLS),
    devices: list(dev, DEVICES),
    ends: list(end, ENDS),
    fps: FPS_BUCKETS.map((b, i) => ({ label: b.label, n: fps.get(String(i)) ?? 0 })),
    length: SECS_BUCKETS.map((b, i) => ({ label: b.label, n: len.get(String(i)) ?? 0 })),
    againRate: againN ? again / againN : 0,
    againN,
    avgScore: runs ? Math.round(score / runs) : 0,
    avgSecs: runs ? Math.round(secs / runs) : 0,
    tutorialQuit: tutN ? tutQuit / tutN : 0,
    tutorialN: tutN,
    byDevice: DEVICES.filter((d) => devAgg.has(d)).map((d) => {
      const a = devAgg.get(d)!;
      return { dev: d, runs: a.runs, fps: Math.round(a.fps / a.runs), secs: Math.round(a.secs / a.runs), again: a.againN ? a.again / a.againN : 0, againN: a.againN };
    }),
    byControls: CONTROLS.filter((c) => ctlAgg.has(c)).map((c) => {
      const a = ctlAgg.get(c)!;
      return { ctl: c, runs: a.runs, secs: Math.round(a.secs / a.runs), score: Math.round(a.score / a.runs), again: a.againN ? a.again / a.againN : 0, againN: a.againN };
    }),
    noRunBecause: [...noRunWhy.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ label: k, n })),
  };
}

/** How much to trust a share worked out from n records, in plain English. */
export function confidence(n: number): { level: "none" | "low" | "medium" | "high"; text: string } {
  if (n < 20) return { level: "none", text: `only ${n} so far: too few to tell anything yet` };
  if (n < 100) return { level: "low", text: `${n} so far: a first hint, could easily change` };
  if (n < 500) return { level: "medium", text: `${n} so far: a fairly reliable picture` };
  return { level: "high", text: `${n} so far: a reliable picture` };
}

/** Plus or minus this many percentage points, roughly (95% margin for a share p out of n). */
export function margin(p: number, n: number): number {
  if (!n) return 100;
  return Math.round(196 * Math.sqrt(Math.max(p * (1 - p), 0.0025) / n));
}

export const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
