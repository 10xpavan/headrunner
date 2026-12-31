// The first run teaches each move, one at a time, slowly. Mistakes just repeat the step.

import type { World } from "./world";

export type InputSource = "keyboard" | "touch" | "head";

interface Step {
  id: string;
  text: Record<InputSource, string>;
  setup: (w: World) => number[]; // spawns things, returns their ids
  /** Coins step: never "fails". */
  noFail?: boolean;
}

const D = 26; // spawn distance for tutorial objects

const STEPS: Step[] = [
  {
    id: "lane",
    text: {
      keyboard: "Press ← or → to move into the opening",
      touch: "Swipe left or right to move into the opening",
      head: "Tilt your head left or right to move into the opening",
    },
    setup: (w) => w.spawnGate(w.lane === 1 ? 0 : w.lane + 1, "gap", D).map((o) => o.id),
  },
  {
    id: "jump",
    text: {
      keyboard: "Press ↑ to jump through the high gap",
      touch: "Swipe up to jump through the high gap",
      head: "Move your head up quickly to jump through the gap",
    },
    setup: (w) => w.spawnGate(w.lane, "high", D).map((o) => o.id),
  },
  {
    id: "slide",
    text: {
      keyboard: "Press ↓ to slide through the low gap",
      touch: "Swipe down to slide through the low gap",
      head: "Move your head down quickly to slide under",
    },
    setup: (w) => w.spawnGate(w.lane, "low", D).map((o) => o.id),
  },
  {
    id: "coins",
    text: {
      keyboard: "Collect coins! Shields and magnets help too",
      touch: "Collect coins! Shields and magnets help too",
      head: "Collect coins! Shields and magnets help too",
    },
    setup: (w) => {
      const ids: number[] = [];
      for (let i = 0; i < 6; i++) ids.push(w.spawn("coin", w.lane, D - 6 + i * 1.6, 0.4).id);
      ids.push(w.spawn("shield", w.lane, D + 6).id);
      return ids;
    },
    noFail: true,
  },
];

export type TutorialPhase = "step" | "praise" | "retry" | "done";

export class Tutorial {
  index = 0;
  phase: TutorialPhase = "step";
  private ids: number[] = [];
  private failed = false;
  private wait = 0;
  finished = false;
  message = "";

  constructor(private w: World) {
    w.speedScale = 0.72;
    this.startStep();
  }

  get stepId(): string {
    return STEPS[this.index]?.id ?? "done";
  }

  text(src: InputSource): string {
    if (this.phase === "praise") return this.message;
    if (this.phase === "retry") return this.message;
    if (this.phase === "done") return this.message;
    return STEPS[this.index]!.text[src];
  }

  private startStep(): void {
    this.phase = "step";
    this.failed = false;
    this.ids = STEPS[this.index]!.setup(this.w);
  }

  /** Call after each world update, with that frame's events. */
  update(dt: number): void {
    if (this.finished) return;
    const w = this.w;
    for (const e of w.events) if (e.type === "hit") this.failed = true;

    if (this.phase === "step") {
      const pending = w.objs.some((o) => this.ids.includes(o.id) && !o.gone && o.z > -0.5);
      if (pending) return;
      if (this.failed && !STEPS[this.index]!.noFail) {
        this.phase = "retry";
        this.message = "Not quite. Let's try that again!";
      } else {
        this.index++;
        this.phase = this.index >= STEPS.length ? "done" : "praise";
        this.message = this.phase === "done" ? "You're ready. Go!" : ["Nice!", "Great!", "Perfect!"][this.index % 3]!;
      }
      this.wait = this.phase === "done" ? 1.8 : 1.1;
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    if (this.phase === "done") {
      this.finished = true;
      this.w.startSpawning();
      return;
    }
    this.startStep();
  }
}

export const TUTORIAL_STEPS = STEPS.map((s) => s.id);
