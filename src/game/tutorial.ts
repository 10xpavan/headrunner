// The first run teaches each move, one at a time, slowly. Each wall waits just in front of you until you make the
// move (owner, 2027-01-01: the old tutorial felt complex and messy), so nobody fails while learning.

import { JUMP_TIME, type World } from "./world";

export type InputSource = "keyboard" | "touch" | "head";

/** What the coach card shows. */
export interface Coach {
  icon: string;
  title: string;
  how: string;
  step: number; // 1-based, for the progress dots
  total: number;
  waiting: boolean; // the wall is waiting for this move
  mood: "teach" | "good" | "retry" | "done";
  /** The move being taught (so head players see a face acting it out). */
  move: "left" | "right" | "jump" | "slide" | null;
}

interface Step {
  id: "lane" | "jump" | "slide" | "coins";
  setup: (w: World, t: Tutorial) => number[]; // spawns things, returns their ids
  /** Has the player made the move this step asks for? (Coins: nothing to do.) */
  met?: (w: World, t: Tutorial) => boolean;
  /** The wall stops this far in front until the move is made (chosen so the move, made then, clears it). */
  waitZ?: number;
}

const D = 26; // spawn distance for tutorial objects
export const TUTORIAL_SPEED = 0.72;

const STEPS: Step[] = [
  {
    id: "lane",
    setup: (w, t) => {
      t.openLane = w.lane === 1 ? 0 : w.lane + 1;
      return w.spawnGate(t.openLane, "gap", D).map((o) => o.id);
    },
    met: (w, t) => w.lane === t.openLane,
    waitZ: 4,
  },
  {
    id: "jump",
    setup: (w) => w.spawnGate(w.lane, "high", D).map((o) => o.id),
    met: (w) => w.jumpT >= 0 && w.jumpT < JUMP_TIME * 0.5,
    waitZ: 2.2,
  },
  {
    id: "slide",
    setup: (w) => w.spawnGate(w.lane, "low", D).map((o) => o.id),
    met: (w) => w.slideT >= 0 && w.slideT < 0.3,
    waitZ: 2.2,
  },
  {
    id: "coins",
    setup: (w) => {
      const ids: number[] = [];
      for (let i = 0; i < 6; i++) ids.push(w.spawn("coin", w.lane, D - 10 + i * 1.6, 0.4).id);
      return ids;
    },
  },
];

const MOVE_STEPS = STEPS.filter((s) => s.met).length;

export type TutorialPhase = "step" | "praise" | "retry" | "done";

export class Tutorial {
  index = 0;
  phase: TutorialPhase = "step";
  /** The lane of the opening in the lane step. */
  openLane = 0;
  /** True while a wall is stopped, waiting for the move. */
  waiting = false;
  private released = false; // the move was made at the wall: it goes on and never stops again
  private ids: number[] = [];
  private failed = false;
  private wait = 0;
  finished = false;
  message = "";

  constructor(private w: World) {
    w.speedScale = TUTORIAL_SPEED;
    this.startStep();
  }

  get stepId(): string {
    return STEPS[this.index]?.id ?? "done";
  }

  /** The coach card for the controls being used. */
  coach(src: InputSource): Coach {
    const s = STEPS[Math.min(this.index, STEPS.length - 1)]!;
    const step = Math.min(this.index + 1, MOVE_STEPS);
    const base = { step, total: MOVE_STEPS, waiting: this.waiting, move: null };
    if (this.phase === "praise") return { ...base, icon: "✔", title: this.message, how: "", mood: "good" };
    if (this.phase === "retry") return { ...base, icon: "↺", title: "Almost!", how: "Let's try that one again.", mood: "retry" };
    if (this.phase === "done") return { ...base, icon: "🚀", title: "You're ready!", how: "Fly through the gaps. Don't hit the walls.", mood: "done" };
    const right = this.openLane > this.w.lane;
    const lr = right ? "right" : "left";
    switch (s.id) {
      case "lane":
        return { ...base, mood: "teach", move: lr, icon: src === "head" ? "🙂" : right ? "→" : "←", title: `MOVE ${lr.toUpperCase()}`,
          how: src === "head" ? `Tilt your head ${lr}` : src === "touch" ? `Swipe ${lr}` : `Press ${right ? "→" : "←"}` };
      case "jump":
        return { ...base, mood: "teach", move: "jump", icon: src === "head" ? "🙂" : "↑", title: "JUMP",
          how: src === "head" ? "Nod your head up" : src === "touch" ? "Swipe up" : "Press ↑" };
      case "slide":
        return { ...base, mood: "teach", move: "slide", icon: src === "head" ? "🙂" : "↓", title: "SLIDE",
          how: src === "head" ? "Nod your head down" : src === "touch" ? "Swipe down" : "Press ↓" };
      default:
        return { ...base, mood: "teach", icon: "◆", title: "GRAB THE GEMS", how: "Gems unlock new ships and trails" };
    }
  }

  /** One line of text (for tests and screen readers). */
  text(src: InputSource): string {
    const c = this.coach(src);
    return c.how ? `${c.title}: ${c.how}` : c.title;
  }

  private startStep(): void {
    this.phase = "step";
    this.failed = false;
    this.waiting = false;
    this.released = false;
    this.ids = STEPS[this.index]!.setup(this.w, this);
  }

  /** Call after each world update, with that frame's events. */
  update(dt: number): void {
    if (this.finished) return;
    const w = this.w;
    for (const e of w.events) if (e.type === "hit") this.failed = true;

    if (this.phase === "step") {
      const step = STEPS[this.index]!;
      const mine = w.objs.filter((o) => this.ids.includes(o.id) && !o.gone);
      // Wait for the move: stop the wall just in front until it's made.
      if (step.met && step.waitZ) {
        const nearest = Math.min(...mine.filter((o) => o.z > 0).map((o) => o.z), Infinity);
        if (nearest <= step.waitZ && !this.released && step.met(w, this)) this.released = true;
        this.waiting = nearest <= step.waitZ && nearest < Infinity && !this.released;
        w.speedScale = this.waiting ? 0 : TUTORIAL_SPEED;
      }
      const pending = mine.some((o) => o.z > -0.5);
      if (pending) return;
      this.waiting = false;
      w.speedScale = TUTORIAL_SPEED;
      if (this.failed && step.met) {
        this.phase = "retry";
      } else {
        this.index++;
        this.phase = this.index >= STEPS.length ? "done" : "praise";
        this.message = this.phase === "done" ? "You're ready!" : ["Nice!", "Great!", "Perfect!"][this.index % 3]!;
      }
      this.wait = this.phase === "done" ? 2 : 1.1;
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
