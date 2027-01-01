// Anonymous player stats (Cloudflare Pages Function, free plan, D1 database bound as DB).
//   POST /api/stats  { cam, cal, ctl, dev, fps, secs, score, end, again, tut } → 204 (one record per run)
//   GET  /api/stats?days=7|30|all  with header "Authorization: Bearer <password>" → summary for the private stats page
// Stores no names, IDs, IP addresses or exact times (only the UTC day). The flood limit is kept in memory only.
// The password is a Cloudflare secret (STATS_PASSWORD), never in the code.

import { dayKey } from "../../src/game/online";
import { KEEP_DAYS, MAX_STAT_BYTES, MAX_STATS_PER_DAY, sinceDay, summarize, summarySql, validateStat, type SummaryRow } from "../../src/game/stats";

interface D1Stmt {
  bind(...v: unknown[]): D1Stmt;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
interface Env {
  DB: { prepare(sql: string): D1Stmt };
  STATS_PASSWORD?: string;
}
interface Ctx {
  request: Request;
  env: Env;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const empty = (status: number) => new Response(null, { status, headers: { "cache-control": "no-store" } });

// Flood limits, in memory only (cleared when the server restarts; IP addresses are never stored).
const GAP_MS = 2000;
const PER_HOUR = 120;
const sent = new Map<string, { last: number; hourStart: number; n: number }>();
const fails = new Map<string, { n: number; until: number }>();

export function resetLimits(): void {
  sent.clear();
  fails.clear();
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  try {
    const ip = request.headers.get("cf-connecting-ip") ?? "local";
    const now = Date.now();
    const s = sent.get(ip) ?? { last: 0, hourStart: now, n: 0 };
    if (now - s.hourStart > 3600_000) Object.assign(s, { hourStart: now, n: 0 });
    if (now - s.last < GAP_MS || s.n >= PER_HOUR) return empty(429);
    Object.assign(s, { last: now, n: s.n + 1 });
    sent.set(ip, s);
    if (sent.size > 5000) sent.clear();

    const text = await request.text();
    if (text.length > MAX_STAT_BYTES) return empty(413);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return empty(400);
    }
    const r = validateStat(body);
    if (!r) return empty(400);

    // Daily cap, so stats can never use up the free database limits the leaderboard needs.
    const day = dayKey();
    const c = await env.DB.prepare(
      "INSERT INTO stats_daily (day, n) VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET n = n + 1 RETURNING n",
    ).bind(day).first<{ n: number }>();
    if ((c?.n ?? 0) > MAX_STATS_PER_DAY) return empty(429);

    await env.DB.prepare(
      "INSERT INTO stats (day, cam, cal, ctl, dev, fps, secs, score, fend, again, tut, gq, lost, tfps, tms, light) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(day, r.cam, r.cal, r.ctl, r.dev, r.fps, r.secs, r.score, r.end, r.again ? 1 : 0, r.tut ? 1 : 0,
        r.gq ?? null, r.lost ?? -1, r.tfps ?? -1, r.tms ?? -1, r.light ?? -1)
      .run();
    // Now and then, tidy away old rows.
    if (Math.random() < 0.01) {
      const old = sinceDay(KEEP_DAYS);
      await env.DB.prepare("DELETE FROM stats WHERE day < ?").bind(old).run();
      await env.DB.prepare("DELETE FROM stats_daily WHERE day < ?").bind(old).run();
    }
    return empty(204);
  } catch (e) {
    console.warn("stats POST failed", e);
    return empty(500);
  }
}

async function sameSecret(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < p.length; i++) diff |= p[i]! ^ q[i]!;
  return diff === 0;
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const secret = env.STATS_PASSWORD;
  if (!secret) return json({ ok: false, why: "The stats password hasn't been set up yet." }, 503);
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const now = Date.now();
  const f = fails.get(ip);
  if (f && f.until > now) return json({ ok: false, why: "Too many wrong passwords. Try again in 10 minutes." }, 429);
  const given = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!given || !(await sameSecret(given, secret))) {
    const n = (f && f.until <= now && f.n >= 5 ? 0 : (f?.n ?? 0)) + 1;
    fails.set(ip, { n, until: n >= 5 ? now + 600_000 : 0 });
    if (fails.size > 5000) fails.clear();
    return json({ ok: false, why: "Wrong password." }, 401);
  }
  fails.delete(ip);
  const d = new URL(request.url).searchParams.get("days");
  const days = d === "all" ? null : d === "30" ? 30 : 7;
  const q = summarySql(days);
  const { results } = await env.DB.prepare(q.sql).bind(...q.args).all<SummaryRow>();
  return json({ ok: true, days: days ?? "all", summary: summarize(results) });
}
