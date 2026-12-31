import { test, expect, beforeEach } from "bun:test";
import { Database } from "bun:sqlite";
import { readFileSync } from "node:fs";
import { onRequestGet, onRequestPost } from "../../functions/api/scores";
import { dayKey } from "../../src/game/online";

// A stand-in for Cloudflare D1 using Bun's built-in SQLite (same SQL).
function fakeD1() {
  const db = new Database(":memory:");
  db.exec(readFileSync("migrations/0001_scores.sql", "utf8"));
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

let env: { DB: ReturnType<typeof fakeD1> };
let ipN = 0;
beforeEach(() => {
  env = { DB: fakeD1() };
});

const run = (over: Record<string, unknown> = {}) => ({ name: "NeonFox", score: 1500, distance: 1200, coins: 20, gates: 60, nearMisses: 3, time: 90, ...over });
async function post(body: unknown, ip = `10.0.0.${++ipN}`) {
  const r = await onRequestPost({ env, request: new Request("http://x/api/scores", { method: "POST", body: JSON.stringify(body), headers: { "cf-connecting-ip": ip } }) } as never);
  return { status: r.status, body: (await r.json()) as any };
}
async function get(q: string) {
  const r = await onRequestGet({ env, request: new Request(`http://x/api/scores?${q}`) } as never);
  return (await r.json()) as any;
}

test("a real score is saved and ranked; boards show each nickname's best once", async () => {
  expect((await post(run())).body).toMatchObject({ ok: true, ranks: { week: 1, all: 1 } });
  expect((await post(run({ name: "Asha", score: 2000, distance: 1500 }))).body.ranks).toEqual({ week: 1, all: 1 });
  expect((await post(run({ score: 1300, distance: 1100 }))).body.ranks).toEqual({ week: 2, all: 2 });
  const week = await get("board=week");
  expect(week.scores.map((s: any) => [s.name, s.score])).toEqual([["Asha", 2000], ["NeonFox", 1500]]);
  expect((await get("board=all")).scores.length).toBe(2);
});

test("daily challenge scores go on today's board only", async () => {
  const r = await post(run({ daily: dayKey() }));
  expect(r.body.ranks.day).toBe(1);
  await post(run({ name: "Old", daily: "2020-01-01" })); // not today: saved, but not as a daily score
  expect((await get("board=day")).scores.map((s: any) => s.name)).toEqual(["NeonFox"]);
});

test("impossible scores, rude names and floods are refused", async () => {
  expect((await post(run({ score: 999999 }))).status).toBe(400);
  expect((await post(run({ name: "f u c k" }))).body.why).toContain("friendlier");
  expect((await post("not json")).status).toBe(400);
  expect((await post(run(), "1.2.3.4")).status).toBe(200);
  expect((await post(run(), "1.2.3.4")).status).toBe(429); // too soon from the same visitor
  expect((await get("board=all")).scores.length).toBe(1);
});

test("nothing personal is stored: only nickname, score, distance, week, day and time", () => {
  const cols = env.DB.db.query("PRAGMA table_info(scores)").all().map((c: any) => c.name);
  expect(cols).toEqual(["id", "name", "score", "distance", "week", "day", "created_at"]);
});
