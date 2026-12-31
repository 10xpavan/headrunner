// Ghost race: a run is recorded as its moves (lane left/right, jump, slide) and where each happened, packed small
// enough to fit in a share link. Replayed on the same course (same seed), it flies a see-through ship that does
// exactly what the other player did, until the point where their run ended.

import { LANE_SWITCH_TIME, JUMP_TIME, SLIDE_TIME, type Action } from "./world";

export const GHOST_MAX_DIST = 3000; // metres recorded at most (keeps links short)
const CODES: Action[] = ["left", "right", "jump", "slide"];

export interface GhostMove {
  d: number; // distance in metres where the move happened
  a: Action;
}

export interface GhostData {
  end: number; // where the run ended (metres)
  moves: GhostMove[];
}

export class GhostRecorder {
  moves: GhostMove[] = [];
  add(distance: number, a: Action): void {
    if (distance <= GHOST_MAX_DIST) this.moves.push({ d: distance, a });
  }
  encode(end: number): string {
    return encodeGhost({ end, moves: this.moves });
  }
}

function pushVarint(out: number[], n: number): void {
  n = Math.max(0, Math.floor(n));
  while (n >= 0x80) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
}

/** Version letter + base64url of varints: end (decimetres), then per move (decimetre gap × 4 + move code). */
export function encodeGhost(g: GhostData): string {
  const out: number[] = [];
  pushVarint(out, Math.round(Math.min(g.end, GHOST_MAX_DIST) * 10));
  let last = 0;
  for (const m of g.moves) {
    const dm = Math.round(m.d * 10);
    pushVarint(out, Math.max(0, dm - last) * 4 + CODES.indexOf(m.a));
    last = Math.max(last, dm);
  }
  let bin = "";
  for (const b of out) bin += String.fromCharCode(b);
  return "1" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Unpack a ghost; anything damaged or suspicious gives null. */
export function decodeGhost(s: string | null | undefined): GhostData | null {
  if (!s || s[0] !== "1" || s.length > 6000 || !/^1[A-Za-z0-9_-]*$/.test(s)) return null;
  let bin: string;
  try {
    bin = atob(s.slice(1).replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return null;
  }
  const nums: number[] = [];
  let n = 0;
  let mul = 1;
  for (let i = 0; i < bin.length; i++) {
    const b = bin.charCodeAt(i);
    n += (b & 0x7f) * mul;
    if (b & 0x80) {
      mul *= 128;
      if (mul > 2 ** 35) return null;
    } else {
      nums.push(n);
      n = 0;
      mul = 1;
    }
  }
  if (mul !== 1 || nums.length === 0) return null;
  const end = nums[0]! / 10;
  if (end > GHOST_MAX_DIST + 1) return null;
  const moves: GhostMove[] = [];
  let dm = 0;
  for (const v of nums.slice(1)) {
    dm += Math.floor(v / 4);
    moves.push({ d: dm / 10, a: CODES[v % 4]! });
  }
  if (moves.length && moves[moves.length - 1]!.d > end + 1) return null;
  return { end, moves };
}

/** Plays a ghost back alongside the player, on the player's clock (both fly at the same speed on the same course). */
export class GhostPlayer {
  lane = 0;
  laneX = 0;
  jumpT = -1;
  slideT = -1;
  private next = 0;
  constructor(readonly data: GhostData) {}

  /** True once you've flown past where their run ended. */
  done(distance: number): boolean {
    return distance >= this.data.end;
  }

  update(distance: number, dt: number): void {
    const moves = this.data.moves;
    while (this.next < moves.length && moves[this.next]!.d <= distance) {
      const a = moves[this.next++]!.a;
      if (a === "left") this.lane = Math.max(-1, this.lane - 1);
      else if (a === "right") this.lane = Math.min(1, this.lane + 1);
      else if (a === "jump") {
        this.jumpT = 0;
        this.slideT = -1;
      } else {
        this.slideT = 0;
        this.jumpT = -1;
      }
    }
    const step = dt / LANE_SWITCH_TIME;
    if (Math.abs(this.lane - this.laneX) <= step) this.laneX = this.lane;
    else this.laneX += Math.sign(this.lane - this.laneX) * step;
    if (this.jumpT >= 0 && (this.jumpT += dt) >= JUMP_TIME) this.jumpT = -1;
    if (this.slideT >= 0 && (this.slideT += dt) >= SLIDE_TIME) this.slideT = -1;
  }

  /** 0..1 how high in its jump (same arc shape as the player's). */
  get jumpK(): number {
    return this.jumpT < 0 ? 0 : Math.sin((this.jumpT / JUMP_TIME) * Math.PI);
  }
}
