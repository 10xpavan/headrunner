import { test, expect, beforeEach } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { confidence, deviceType, summarize, summarySql, validateStat, MAX_STATS_PER_DAY, type RunStat, type SummaryRow } from "../../src/game/stats";
import { onRequestGet, onRequestPost, resetLimits } from "../../functions/api/stats";

const good = (over: Partial<RunStat> = {}): RunStat => ({
  cam: "allowed", cal: "done", ctl: "head", dev: "desktop", fps: 55, secs: 42, score: 900, end: "jump", again: true, tut: false, ...over,
});

test("a normal record passes; anything odd is refused", () => {
  expect(validateStat(good())).toEqual(good());
  expect(validateStat({ ...good(), name: "Asha" })).toBeNull(); // no extra fields (e.g. names)
  expect(validateStat({ ...good(), cam: "yes" })).toBeNull();
  expect(validateStat({ ...good(), fps: -1 })).toBeNull();
  expect(validateStat({ ...good(), secs: 99999 })).toBeNull();
  expect(validateStat({ ...good(), score: "900" })).toBeNull();
  expect(validateStat({ ...good(), again: 1 })).toBeNull();
  expect(validateStat(good({ ctl: "head", cam: "denied" }))).toBeNull(); // head controls need the camera
  expect(validateStat(good({ end: "norun", secs: 0, score: 0, again: false }))).not.toBeNull();
  expect(validateStat(good({ end: "norun", secs: 5, score: 0, again: false }))).toBeNull();
  expect(validateStat(null)).toBeNull();
  expect(validateStat("x")).toBeNull();
});

test("device type comes from the pointer and screen size only", () => {
  expect(deviceType(false, 400)).toBe("desktop");
  expect(deviceType(true, 390)).toBe("phone");
  expect(deviceType(true, 820)).toBe("tablet");
});

test("confidence grows with the number of runs", () => {
  expect(confidence(5).level).toBe("none");
  expect(confidence(50).level).toBe("low");
  expect(confidence(200).level).toBe("medium");
  expect(confidence(2000).level).toBe("high");
});

// ---- The server, with Bun's SQLite standing in for Cloudflare D1.
function fakeD1() {
  const db = new Database(":memory:");
  db.exec(readFileSync("migrations/0002_stats.sql", "utf8"));
  db.exec(readFileSync("migrations/0003_stats_tracking.sql", "utf8"));
  return {
    db,
    prepare(sql: string) {
      let args: unknown[] = [];
      const st = {
        bind(...v: unknown[]) {
          args = v;
          return st;
        },
        async all<T>() {
          return { results: db.query(sql).all(...(args as never[])) as T[] };
        },
        async first<T>() {
          return (db.query(sql).get(...(args as never[])) as T) ?? null;
        },
        async run() {
          return db.query(sql).run(...(args as never[]));
        },
      };
      return st;
    },
  };
}

let env: { DB: ReturnType<typeof fakeD1>; STATS_PASSWORD?: string };
let ipN = 0;
beforeEach(() => {
  env = { DB: fakeD1(), STATS_PASSWORD: "test-secret" };
  resetLimits();
});
const post = async (body: unknown, ip = `10.1.0.${++ipN}`) =>
  (await onRequestPost({ env, request: new Request("http://x/api/stats", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { "cf-connecting-ip": ip } }) } as never)).status;
const get = async (pw: string | null, q = "days=30", ip = "10.9.9.9") => {
  const headers: Record<string, string> = { "cf-connecting-ip": ip };
  if (pw !== null) headers.authorization = `Bearer ${pw}`;
  const r = await onRequestGet({ env, request: new Request(`http://x/api/stats?${q}`, { headers }) } as never);
  return { status: r.status, body: (await r.json()) as any };
};

test("records are saved with no personal data, and summarised only with the password", async () => {
  expect(await post(good())).toBe(204);
  expect(await post(good({ ctl: "keys", cam: "unused", cal: "none", end: "lane", again: false }))).toBe(204);
  expect(await post(good({ ctl: "keys", cam: "denied", cal: "none", end: "norun", secs: 0, score: 0, again: false }))).toBe(204);
  const cols = env.DB.db.query("PRAGMA table_info(stats)").all().map((c: any) => c.name);
  expect(cols).toEqual(["id", "day", "cam", "cal", "ctl", "dev", "fps", "secs", "score", "fend", "again", "tut", "gq", "lost", "tfps", "tms", "light"]);

  expect((await get(null)).status).toBe(401);
  expect((await get("wrong")).status).toBe(401);
  const ok = await get("test-secret");
  expect(ok.status).toBe(200);
  const s = ok.body.summary;
  expect(s.visits).toBe(3);
  expect(s.runs).toBe(2);
  expect(s.noRun).toBe(1);
  expect(s.noRunBecause).toEqual([{ label: "Said no to the camera", n: 1 }]);
  expect(s.againRate).toBe(0.5);
});

test("bad, huge and too-fast requests are refused", async () => {
  expect(await post({ ...good(), extra: 1 })).toBe(400);
  expect(await post("not json")).toBe(400);
  expect(await post("x".repeat(1000))).toBe(413);
  expect(await post(good(), "10.2.2.2")).toBe(204);
  expect(await post(good(), "10.2.2.2")).toBe(429); // same address again at once
  expect(env.DB.db.query("SELECT COUNT(*) AS n FROM stats").get()).toEqual({ n: 1 });
});

test("a daily cap keeps stats inside the free database limits", async () => {
  env.DB.db.query("INSERT INTO stats_daily (day, n) VALUES (?, ?)").run(new Date().toISOString().slice(0, 10), MAX_STATS_PER_DAY);
  expect(await post(good())).toBe(429);
  expect(env.DB.db.query("SELECT COUNT(*) AS n FROM stats").get()).toEqual({ n: 0 });
});

test("five wrong passwords lock that address out for a while", async () => {
  for (let i = 0; i < 5; i++) expect((await get("nope", "days=7", "10.3.3.3")).status).toBe(401);
  expect((await get("test-secret", "days=7", "10.3.3.3")).status).toBe(429);
  expect((await get("test-secret", "days=7", "10.3.3.4")).status).toBe(200);
});

test("without a password set, the stats stay closed", async () => {
  delete env.STATS_PASSWORD;
  expect((await get("anything")).status).toBe(503);
});

test("a failing database doesn't throw (the game never notices)", async () => {
  env.DB = { prepare() { throw new Error("down"); } } as never;
  expect(await post(good())).toBe(500);
});

test("the summary query groups rows so the page stays small however many runs there are", () => {
  const db = fakeD1();
  for (let i = 0; i < 300; i++)
    db.db.query("INSERT INTO stats (day, cam, cal, ctl, dev, fps, secs, score, fend, again, tut) VALUES ('2027-01-02','unused','none','keys','desktop',?,?,?, 'jump', 1, 0)").run(50 + (i % 5), 20 + (i % 7), 500);
  const q = summarySql(null);
  const rows = db.db.query(q.sql).all() as SummaryRow[];
  expect(rows.length).toBeLessThan(20);
  const s = summarize(rows);
  expect(s.runs).toBe(300);
  expect(s.ends).toEqual([{ label: "Wall with a high gap (jump)", n: 300 }]);
  expect(s.avgScore).toBe(500);
});

// ---- The game side: one record per run, sent when we know if they played again.
test("the reporter sends one record per run, marks play again, and covers leaving early", async () => {
  const g = globalThis as any;
  g.addEventListener ??= () => {};
  g.document ??= { addEventListener() {}, visibilityState: "visible" };
  g.matchMedia ??= () => ({ matches: false });
  g.screen ??= { width: 1440, height: 900 };
  const { StatsReporter } = await import("../../src/game3d/stats");
  const sent: string[] = [];
  const r = new StatsReporter((b) => sent.push(b), true);
  r.cam = "allowed";
  r.cal = "done";
  r.runStarted("head", true);
  r.frame(60);
  r.frame(40);
  r.runEnded("slide", 12.4, 300, "head");
  expect(sent.length).toBe(0); // waits to learn whether they play again
  r.runStarted("head", false);
  expect(JSON.parse(sent[0]!)).toEqual({ cam: "allowed", cal: "done", ctl: "head", dev: "desktop", fps: 50, secs: 12, score: 300, end: "slide", again: true, tut: true, gq: "high" });
  r.progress(5, 80, "keys");
  r.leave(); // closed the tab mid-run
  expect(JSON.parse(sent[1]!)).toMatchObject({ end: "quit", secs: 5, score: 80, ctl: "keys", again: false });
  r.leave();
  expect(sent.length).toBe(2); // nothing twice

  const v: string[] = [];
  const visit = new StatsReporter((b) => v.push(b), true);
  visit.cam = "denied";
  visit.leave();
  expect(JSON.parse(v[0]!)).toMatchObject({ end: "norun", cam: "denied", secs: 0 });

  const off: string[] = [];
  const quiet = new StatsReporter((b) => off.push(b), false);
  quiet.runStarted("keys", false);
  quiet.runEnded("lane", 30, 500, "keys");
  quiet.leave();
  expect(off.length).toBe(0); // test copies and the owner's devices send nothing
  expect(quiet.log.length).toBe(1);

  const broken = new StatsReporter(() => { throw new Error("offline"); }, true);
  broken.runStarted("keys", false);
  expect(() => broken.leave()).not.toThrow();
});

test("head runs carry tracking numbers (speed, light, face lost); keys runs can't", async () => {
  expect(validateStat(good({ gq: "medium", lost: 2, tfps: 24, tms: 18, light: 40 }))).toMatchObject({ lost: 2, tfps: 24, light: 40 });
  expect(validateStat(good({ ctl: "keys", cam: "unused", light: 40 }))).toBeNull();
  expect(validateStat(good({ light: 300 }))).toBeNull();
  expect(validateStat({ ...good(), gq: "ultra" })).toBeNull();
  expect(validateStat(good())).not.toBeNull(); // older copies of the game (without the new numbers) still work

  expect(await post(good({ dev: "phone", gq: "medium", lost: 3, tfps: 8, tms: 60, light: 30, secs: 60 }))).toBe(204);
  expect(await post(good({ dev: "desktop", gq: "high", lost: 0, tfps: 28, tms: 15, light: 140, secs: 60 }))).toBe(204);
  expect(await post(good({ ctl: "keys", cam: "unused", cal: "none", gq: "high" }))).toBe(204);
  expect(await post(good())).toBe(204); // an old-style head record: tracking unknown
  const s = (await get("test-secret")).body.summary;
  expect(s.tracked).toBe(2);
  expect(s.light).toEqual([{ label: "Dark (hard to track)", n: 1 }, { label: "Dim", n: 0 }, { label: "Well lit", n: 1 }]);
  expect(s.tracker[0].n).toBe(1); // the phone's slow tracker
  expect(s.lostPerMin).toBe(1.5); // 3 losses in 2 minutes of tracked head play
  expect(s.headByDevice.find((d: any) => d.dev === "phone")).toMatchObject({ tfps: 8, tms: 60, lostPerMin: 3 });
  expect(s.quality.map((q: any) => q.n)).toEqual([2, 1]);
});

test("the reporter adds tracking numbers to head runs only", async () => {
  const { StatsReporter } = await import("../../src/game3d/stats");
  const sent: string[] = [];
  const r = new StatsReporter((b) => sent.push(b), true);
  r.cam = "allowed";
  r.quality = "medium";
  r.runStarted("head", false);
  r.headSample(20, 30, 40);
  r.headSample(10, 50, 60);
  r.faceLost();
  r.runEnded("lane", 20, 100, "head");
  r.runStarted("keys", false);
  r.runEnded("jump", 20, 100, "keys");
  r.leave();
  const [a, b] = sent.map((x) => JSON.parse(x));
  expect(a).toMatchObject({ ctl: "head", gq: "medium", tfps: 15, tms: 40, light: 50, lost: 1 });
  expect(b.tfps).toBeUndefined();
  expect(b.ctl).toBe("keys");
});

test("switching to another app mid-run is not leaving; closing the page while away is sent next visit", async () => {
  const g = globalThis as any;
  const store = new Map<string, string>();
  const had = g.localStorage;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
  try {
    const { StatsReporter, STORE_HIDDEN } = await import("../../src/game3d/stats");
    const sent: string[] = [];
    const r = new StatsReporter((b) => sent.push(b), true);
    r.runStarted("keys", false);
    r.progress(10, 50, "keys");
    r.hidden(); // switched app
    r.shown(); // came back
    expect(sent.length).toBe(0);
    expect(store.has(STORE_HIDDEN)).toBe(false);
    r.runEnded("jump", 20, 120, "keys");
    r.leave();
    expect(sent.map((x) => JSON.parse(x))).toEqual([expect.objectContaining({ end: "jump", secs: 20 })]);

    // Hidden, then the phone closes the page without another event.
    const a: string[] = [];
    const first = new StatsReporter((b) => a.push(b), true);
    first.runStarted("touch", false);
    first.progress(7, 30, "touch");
    first.hidden();
    expect(a.length).toBe(0);
    const b: string[] = [];
    new StatsReporter((x) => b.push(x), true); // next visit
    expect(JSON.parse(b[0]!)).toMatchObject({ end: "quit", secs: 7, score: 30, ctl: "touch" });
    expect(store.has(STORE_HIDDEN)).toBe(false);
  } finally {
    g.localStorage = had;
  }
});
