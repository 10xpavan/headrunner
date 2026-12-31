// Leaderboard API (Cloudflare Pages Function, free plan, D1 database bound as DB).
//   GET  /api/scores?board=week|all|day[&day=YYYY-MM-DD]  → top 20, one entry per nickname (their best)
//   POST /api/scores  { name, score, distance, coins, gates, nearMisses, time, daily? } → { ok, ranks }
// Stores only nickname, score, distance and the week/day. Impossible scores and rude names are refused.

import { checkName, dayKey, impossibleRun, weekKey, type RunReport } from "../../src/game/online";

// Minimal D1 types (so no extra package is needed).
interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface Env {
  DB: { prepare(sql: string): D1Stmt };
}
interface Ctx {
  request: Request;
  env: Env;
}

type Board = "week" | "all" | "day";
const TOP = 20;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

function where(board: Board, day: string): { sql: string; args: unknown[] } {
  if (board === "week") return { sql: "WHERE week = ?", args: [weekKey()] };
  if (board === "day") return { sql: "WHERE day = ?", args: [day] };
  return { sql: "", args: [] };
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const url = new URL(request.url);
  const board = (["week", "all", "day"].includes(url.searchParams.get("board") ?? "") ? url.searchParams.get("board") : "week") as Board;
  const day = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("day") ?? "") ? url.searchParams.get("day")! : dayKey();
  const w = where(board, day);
  // SQLite returns the other columns from the row with the highest score in each group.
  const { results } = await env.DB.prepare(
    `SELECT name, MAX(score) AS score, distance FROM scores ${w.sql} GROUP BY name ORDER BY score DESC LIMIT ${TOP}`,
  )
    .bind(...w.args)
    .all<{ name: string; score: number; distance: number }>();
  return json({ board, day: board === "day" ? day : undefined, week: board === "week" ? weekKey() : undefined, scores: results });
}

// One submit every few seconds per visitor. Kept in memory only (never stored), so no IP addresses are saved.
const recent = new Map<string, number>();
const GAP_MS = 4000;

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const now = Date.now();
  if (now - (recent.get(ip) ?? 0) < GAP_MS) return json({ ok: false, why: "Too fast, try again in a moment." }, 429);
  recent.set(ip, now);
  if (recent.size > 5000) recent.clear();

  const text = await request.text();
  if (text.length > 2000) return json({ ok: false, why: "Too big." }, 413);
  let body: RunReport;
  try {
    body = JSON.parse(text) as RunReport;
  } catch {
    return json({ ok: false, why: "Not JSON." }, 400);
  }
  const named = checkName(String(body.name ?? ""));
  if ("why" in named) return json({ ok: false, why: named.why }, 400);
  const bad = impossibleRun(body);
  if (bad) return json({ ok: false, why: "That score doesn't look possible." }, 400);
  // Daily runs: today, or yesterday (a run that started just before midnight UTC).
  const today = dayKey();
  const yesterday = dayKey(new Date(now - 86400000));
  const day = body.daily && (body.daily === today || body.daily === yesterday) ? body.daily : null;

  const score = Math.floor(body.score);
  const week = weekKey();
  await env.DB.prepare("INSERT INTO scores (name, score, distance, week, day, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(named.name, score, Math.floor(body.distance), week, day, now)
    .run();

  // Where the player's best places on each board (1 = top), as the boards show it (each nickname's best).
  const rank = async (board: Board) => {
    const w = where(board, day ?? today);
    const and = w.sql ? `${w.sql} AND` : "WHERE";
    const mine = await env.DB.prepare(`SELECT MAX(score) AS s FROM scores ${and} name = ?`)
      .bind(...w.args, named.name)
      .first<{ s: number }>();
    const r = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM (SELECT name, MAX(score) AS s FROM scores ${and} name != ? GROUP BY name) WHERE s > ?`,
    )
      .bind(...w.args, named.name, mine?.s ?? score)
      .first<{ n: number }>();
    return (r?.n ?? 0) + 1;
  };
  const ranks: Partial<Record<Board, number>> = { week: await rank("week"), all: await rank("all") };
  if (day) ranks.day = await rank("day");
  return json({ ok: true, name: named.name, ranks });
}
