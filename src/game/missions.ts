// Missions: three at a time. Finishing one pays gems and a new, slightly harder one takes its place.
// Pure logic (no drawing, no storage access beyond the plain object it is given), so it can be unit tested.

export type Stat = "gates" | "combo" | "gems" | "nearMiss" | "jumps" | "slides" | "distance" | "zone" | "runs";

/** What happened in the current run so far. */
export interface RunStats {
  gates: number;
  combo: number; // best combo this run
  gems: number;
  nearMiss: number;
  jumps: number; // high gaps passed
  slides: number; // low gaps passed
  distance: number;
  zone: number; // highest zone reached (0 = first)
}

export function emptyRun(): RunStats {
  return { gates: 0, combo: 0, gems: 0, nearMiss: 0, jumps: 0, slides: 0, distance: 0, zone: 0 };
}

export interface Mission {
  id: number;
  stat: Stat;
  target: number;
  /** "run": in a single run. "total": adds up over runs. */
  scope: "run" | "total";
  progress: number;
  reward: number;
}

export interface MissionState {
  level: number; // goes up with each completed mission, making new ones harder
  nextId: number;
  active: Mission[];
}

interface Template {
  stat: Stat;
  scope: "run" | "total";
  base: number;
  step: number; // added per level
  max: number;
}

const TEMPLATES: Template[] = [
  { stat: "gates", scope: "run", base: 15, step: 5, max: 120 },
  { stat: "combo", scope: "run", base: 8, step: 3, max: 60 },
  { stat: "gems", scope: "total", base: 40, step: 20, max: 600 },
  { stat: "gems", scope: "run", base: 15, step: 5, max: 120 },
  { stat: "nearMiss", scope: "run", base: 2, step: 1, max: 15 },
  { stat: "jumps", scope: "run", base: 5, step: 2, max: 40 },
  { stat: "slides", scope: "run", base: 5, step: 2, max: 40 },
  { stat: "distance", scope: "run", base: 500, step: 150, max: 4000 },
  { stat: "zone", scope: "run", base: 1, step: 0.34, max: 2 },
  { stat: "runs", scope: "total", base: 3, step: 1, max: 10 },
];

const ZONE_NAMES = ["Neon City", "Lava Core", "Aurora"];

export function missionText(m: Mission): string {
  const n = m.target;
  const one = m.scope === "run" ? " in one run" : "";
  switch (m.stat) {
    case "gates":
      return `Fly through ${n} gaps${one}`;
    case "combo":
      return `Reach a ${n} combo`;
    case "gems":
      return m.scope === "run" ? `Collect ${n} gems in one run` : `Collect ${n} gems`;
    case "nearMiss":
      return `Make ${n} near misses${one}`;
    case "jumps":
      return `Jump through ${n} high gaps${one}`;
    case "slides":
      return `Slide under ${n} low gaps${one}`;
    case "distance":
      return `Fly ${n} m${one}`;
    case "zone":
      return `Reach ${ZONE_NAMES[n] ?? "a new zone"}`;
    case "runs":
      return `Play ${n} runs`;
  }
}

function makeMission(state: MissionState, rnd: () => number): Mission {
  const taken = new Set(state.active.map((m) => `${m.stat}:${m.scope}`));
  const options = TEMPLATES.filter((t) => !taken.has(`${t.stat}:${t.scope}`));
  const t = options[Math.floor(rnd() * options.length)]!;
  const raw = Math.min(t.max, t.base + t.step * state.level);
  const target = t.stat === "distance" ? Math.round(raw / 50) * 50 : Math.max(1, Math.round(raw));
  const reward = 25 + 10 * Math.min(state.level, 15);
  return { id: state.nextId++, stat: t.stat, scope: t.scope, target, progress: 0, reward };
}

export function newMissionState(rnd: () => number = Math.random): MissionState {
  const s: MissionState = { level: 0, nextId: 1, active: [] };
  // Beginner's Luck: the very first mission is one almost everyone finishes in their first run.
  s.active.push({ id: s.nextId++, stat: "gates", scope: "run", target: 5, progress: 0, reward: 25 });
  while (s.active.length < 3) s.active.push(makeMission(s, rnd));
  return s;
}

/** Load saved missions, or start fresh if there are none or they are damaged. */
export function loadMissions(json: string | null, rnd: () => number = Math.random): MissionState {
  try {
    const s = JSON.parse(json ?? "") as MissionState;
    if (Array.isArray(s.active) && s.active.length === 3 && typeof s.level === "number") return s;
  } catch {
    /* fresh start */
  }
  return newMissionState(rnd);
}

/**
 * Tracks one run. Call `update` with the run's stats as they change, and `endRun` when it ends.
 * Completed missions are swapped for new ones straight away and returned, so the game can celebrate.
 */
export class MissionTracker {
  private totalsAtStart = new Map<number, number>();

  constructor(
    public state: MissionState,
    private rnd: () => number = Math.random,
  ) {}

  startRun(): void {
    // Single-run missions start again from zero; totals carry on.
    for (const m of this.state.active) if (m.scope === "run") m.progress = 0;
    this.totalsAtStart.clear();
    for (const m of this.state.active) this.totalsAtStart.set(m.id, m.progress);
  }

  /** Returns missions completed by this update (already replaced and rewarded by the caller). */
  update(run: RunStats, runEnded = false): Mission[] {
    const done: Mission[] = [];
    this.state.active = this.state.active.map((m) => {
      const value = m.stat === "runs" ? (runEnded ? 1 : 0) : run[m.stat];
      if (m.scope === "run") m.progress = Math.max(m.progress, value);
      else m.progress = (this.totalsAtStart.get(m.id) ?? m.progress) + value;
      if (m.progress >= m.target) {
        done.push(m);
        this.state.level++;
        const fresh = makeMission({ ...this.state, active: this.state.active.filter((x) => x !== m) }, this.rnd);
        this.state.nextId = fresh.id + 1;
        this.totalsAtStart.set(fresh.id, 0);
        return fresh;
      }
      return m;
    });
    return done;
  }

  /** The run's progress stays visible (for the game-over screen) until the next run starts. */
  endRun(run: RunStats): Mission[] {
    return this.update(run, true);
  }
}
