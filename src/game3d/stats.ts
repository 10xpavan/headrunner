// Sends one small anonymous record per run to /api/stats (see src/game/stats.ts for what's in it).
// A run's record waits until we know whether they played again (the next run starts), or the page is left.
// Switching to another app or tab is not leaving: what would be sent is kept on the device and dropped
// when they come back. If the page is closed while hidden (phones often give no other sign), the next
// visit sends it.
// Never sent from test copies, automated browsers, or the owner's devices (the stats page marks them).
// Any failure is ignored: the game carries on normally.

import { deviceType, validateStat, type Calibration, type Camera, type Controls, type End, type Quality, type RunStat } from "../game/stats";

export const STORE_NO_STATS = "nodrunner.nostats";
/** Records waiting while the page is hidden (sent on the next visit if the page was closed meanwhile). */
export const STORE_HIDDEN = "nodrunner.hiddenstats";
/** Only the real public site sends stats (not preview copies, local tests or friends' local network copies). */
export const LIVE_HOST = "usehead.pages.dev";

export function statsAllowed(): boolean {
  try {
    if (new URLSearchParams(location.search).has("nostats")) localStorage.setItem(STORE_NO_STATS, "1");
    return location.hostname === LIVE_HOST && !navigator.webdriver && !localStorage.getItem(STORE_NO_STATS);
  } catch {
    return false;
  }
}

export class StatsReporter {
  /** Filled in by the game as things happen. */
  cam: Camera = "unused";
  cal: Calibration = "none";
  private current: Current | null = null;
  private pending: RunStat | null = null;
  private anyRun = false;
  private visitSent = false;
  readonly enabled: boolean;
  /** For tests: every record that would be sent. */
  readonly log: RunStat[] = [];

  constructor(private send: (body: string) => void = beacon, enabled = statsAllowed()) {
    this.enabled = enabled;
    this.sendLeftOver();
    addEventListener("pagehide", () => this.leave());
    document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? this.hidden() : this.shown()));
  }

  /** The page was hidden (another app or tab): keep what leaving would send, in case it never comes back. */
  hidden(): void {
    const recs = this.leaving().map(validateStat).filter((r): r is RunStat => !!r);
    try {
      if (recs.length) localStorage.setItem(STORE_HIDDEN, JSON.stringify(recs));
      else localStorage.removeItem(STORE_HIDDEN);
    } catch {
      this.leave(); // can't keep them on the device: send now, as before
    }
  }

  /** Back from another app or tab: the run carries on, nothing was left. */
  shown(): void {
    try {
      localStorage.removeItem(STORE_HIDDEN);
    } catch {
      /* stats are optional */
    }
  }

  /** Records kept by a page that was closed while hidden. */
  private sendLeftOver(): void {
    try {
      const raw = localStorage.getItem(STORE_HIDDEN);
      localStorage.removeItem(STORE_HIDDEN);
      const recs: unknown = raw ? JSON.parse(raw) : [];
      if (Array.isArray(recs)) for (const r of recs.slice(0, 3)) this.flush(r as RunStat);
    } catch {
      /* stats are optional */
    }
  }

  private get calNow(): Calibration {
    return this.cal === "none" || this.cal === "done" || this.cal === "skipped" ? this.cal : "abandoned";
  }

  runStarted(ctl: Controls, tutorial: boolean): void {
    if (this.pending) {
      this.pending.again = true;
      this.flush(this.pending);
      this.pending = null;
    }
    this.anyRun = true;
    this.current = { cam: this.cam, cal: this.calNow, ctl, dev: device(), fps: 0, secs: 0, score: 0, end: "quit", again: false, tut: tutorial, frames: 0, fpsSum: 0, h: { n: 0, tfps: 0, tms: 0, light: 0, lost: 0 } };
  }

  /** Called every frame while playing. */
  frame(fps: number): void {
    if (!this.current || !(fps > 0)) return;
    this.current.frames++;
    this.current.fpsSum += fps;
  }

  /** Once a second while head controls are on: how the face tracker is doing. */
  headSample(checksPerSec: number, msPerCheck: number, brightness: number): void {
    const h = this.current?.h;
    if (!h || !(checksPerSec > 0)) return;
    h.n++;
    h.tfps += checksPerSec;
    h.tms += msPerCheck;
    h.light += Math.max(0, brightness);
  }

  /** The face went out of view during the run. */
  faceLost(): void {
    if (this.current) this.current.h.lost++;
  }

  /** The graphics level in use (the last one reported during the run is sent). */
  quality: Quality = "high";

  /** The run ended: by hitting a wall (lane / jump / slide). */
  runEnded(end: End, secs: number, score: number, ctl: Controls): void {
    const c = this.current;
    if (!c) return;
    this.current = null;
    this.pending = this.finish(c, end, secs, score, ctl);
  }

  /** Keep the latest run length and score, so leaving mid-run reports them. */
  progress(secs: number, score: number, ctl: Controls): void {
    if (!this.current) return;
    this.current.secs = secs;
    this.current.score = score;
    this.current.ctl = ctl;
  }

  /** What leaving now would send, without changing anything. */
  private leaving(): RunStat[] {
    const out: RunStat[] = [];
    if (this.current) out.push(this.finish(this.current, "quit", this.current.secs, this.current.score, this.current.ctl));
    if (this.pending) out.push(this.pending);
    if (!this.anyRun && !this.visitSent) out.push(this.visitRecord());
    return out;
  }

  private visitRecord(): RunStat {
    return { cam: this.cam, cal: this.calNow, ctl: this.cam === "allowed" ? "head" : device() === "desktop" ? "keys" : "touch", dev: device(), fps: 0, secs: 0, score: 0, end: "norun", again: false, tut: false };
  }

  /** The page is being left: send what's waiting. */
  leave(): void {
    this.shown();
    if (this.current) {
      const c = this.current;
      this.current = null;
      this.flush(this.finish(c, "quit", c.secs, c.score, c.ctl));
    }
    if (this.pending) {
      this.flush(this.pending);
      this.pending = null;
    }
    if (!this.anyRun && !this.visitSent) {
      this.visitSent = true;
      this.flush(this.visitRecord());
    }
  }

  private finish(c: Current, end: End, secs: number, score: number, ctl: Controls): RunStat {
    const r: RunStat = {
      cam: c.cam, cal: c.cal, ctl: ctl === "head" && c.cam !== "allowed" ? c.ctl : ctl, dev: c.dev, tut: c.tut, again: false, end,
      fps: c.frames ? Math.min(240, Math.round(c.fpsSum / c.frames)) : 0,
      secs: Math.min(3600, Math.round(secs)),
      score: Math.max(0, Math.floor(score)),
      gq: this.quality,
    };
    if (r.ctl === "head" && c.h.n) {
      r.tfps = Math.min(120, Math.round(c.h.tfps / c.h.n));
      r.tms = Math.min(1000, Math.round(c.h.tms / c.h.n));
      r.light = Math.min(255, Math.round(c.h.light / c.h.n));
      r.lost = Math.min(999, c.h.lost);
    }
    return r;
  }

  private flush(r: RunStat): void {
    const ok = validateStat(r);
    if (!ok) return;
    this.log.push(ok);
    if (!this.enabled) return;
    try {
      this.send(JSON.stringify(ok));
    } catch {
      /* stats are optional */
    }
  }
}

type Current = RunStat & { frames: number; fpsSum: number; h: { n: number; tfps: number; tms: number; light: number; lost: number } };

function device() {
  return deviceType(matchMedia("(pointer: coarse)").matches, Math.min(screen.width, screen.height));
}

function beacon(body: string): void {
  const blob = new Blob([body], { type: "application/json" });
  if (navigator.sendBeacon?.("/api/stats", blob)) return;
  void fetch("/api/stats", { method: "POST", body, keepalive: true, headers: { "content-type": "application/json" } }).catch(() => {});
}
