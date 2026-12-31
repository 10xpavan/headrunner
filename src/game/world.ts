// The game rules, with no drawing. The scene draws whatever this says.
// Units: one lane = 1 wide. z = distance ahead of the player (0 = at the player).

import { TURBO_TIME, TURBO_SPEED, MEGA_MAGNET_TIME, type BoosterId } from "./boosters";
import { Rng } from "./rng";

export type Action = "left" | "right" | "jump" | "slide";
export type ObjKind = "barrier" | "beam" | "wall" | "coin" | "shield" | "magnet" | "drone";

export interface Obj {
  id: number;
  kind: ObjKind;
  lane: number; // -1, 0, 1
  z: number;
  y: number; // height above ground (coins in arcs)
  gone: boolean; // collected or destroyed
  /** Things spawned together at the same spot form one gate; this identifies it. */
  row: number;
  /** Drone only: seconds since it appeared. */
  age?: number;
  /** Coins only: being pulled by the magnet. */
  pulled?: boolean;
  x?: number; // pulled coins move freely
}

/** How you get through a wall's opening: change lane (or go straight), jump through a high gap, slide under through a low gap. */
export type OpeningKind = "gap" | "high" | "low";

/** A wall of blocks across the whole tunnel with one opening. */
export interface Gate {
  row: number; // matches Obj.row of its blocks
  open: number; // lane of the opening
  kind: OpeningKind;
  /** Rare golden wall: a clean pass counts double for the combo and points. */
  golden?: boolean;
}

export type GameEvent =
  | { type: "coin"; id: number }
  | { type: "powerup"; kind: "shield" | "magnet" }
  | { type: "shieldUsed" }
  | { type: "nearMiss"; points: number }
  | { type: "cleared"; row: number; how: "lane" | "jump" | "slide"; combo: number; golden?: boolean }
  | { type: "drone"; gems: number; points: number }
  | { type: "droneAway" }
  | { type: "hit"; kind: ObjKind }
  | { type: "dead" }
  | { type: "lane"; dir: -1 | 1 }
  | { type: "jump" }
  | { type: "slide" };

export const Z_FAR = 42; // spawn distance
export const JUMP_TIME = 0.62; // seconds
export const JUMP_HEIGHT = 1.25;
export const SLIDE_TIME = 0.62;
export const LANE_SWITCH_TIME = 0.13;
// Treasure drone ("Evanescent Opportunity"): appears now and then, flies ahead in the lane of the next opening,
// and only gets closer while you stay in its lane. Catch it for gems, or after a few seconds it escapes.
export const DRONE_GEMS = 10;
export const DRONE_POINTS = 100;
export const DRONE_TIME = 6; // seconds before it escapes
const DRONE_START_Z = 14;
const DRONE_CLOSE = 0.6; // fraction of your speed it closes at while you're in its lane
const GOLDEN_CHANCE = 0.06;
const BARRIER_CLEAR = 0.45; // must be this high to clear a barrier
const START_SPEED = 9;
const MAX_SPEED = 24;
const SPEED_DISTANCE = 2600; // how quickly speed rises (larger = slower)
const MAGNET_TIME = 9;
const MAGNET_RANGE = 1.6; // lanes
const NEAR_MISS_WINDOW = 0.28; // seconds: dodging this late is a near miss
const NEAR_MISS_POINTS = 50;
const COIN_POINTS = 10;
const GATE_POINTS = 10; // per clean pass, times the combo multiplier
const INVULNERABLE_AFTER_SHIELD = 0.8;

export interface WorldOptions {
  seed?: number;
  /** Turn off random spawning (the tutorial places things itself). */
  autoSpawn?: boolean;
  startSpeed?: number;
  /** Tutorial: hitting something doesn't end the run. */
  forgiving?: boolean;
}

export class World {
  rng: Rng;
  objs: Obj[] = [];
  events: GameEvent[] = [];
  /** The course's seed (the same seed always gives the same course). */
  readonly seed: number;
  time = 0;
  distance = 0;
  speed: number;
  speedScale = 1; // the tutorial slows things down
  autoSpawn: boolean;
  forgiving: boolean;
  alive = true;
  coins = 0;
  bonus = 0;
  nearMisses = 0;
  gates: Gate[] = [];
  /** Clean passes in a row. Resets when you crash (even with a shield). */
  combo = 0;
  bestCombo = 0;
  gatesCleared = 0;

  // Player
  lane = 0; // target lane
  laneX = 0; // drawn position, eases towards lane
  jumpT = -1; // seconds since jump started, -1 = not jumping
  slideT = -1;
  shield = false;
  magnetLeft = 0;
  invulnerableLeft = 0;
  /** Turbo start booster: seconds of extra speed left. */
  turboLeft = 0;
  private lastLaneChangeT = -10;
  private laneBefore = 0;
  private lastJumpStartT = -10;
  private lastSlideStartT = -10;

  private nextId = 1;
  private clearedRows = new Set<number>();
  private hitRows = new Set<number>();
  private nextRowZ = 18; // distance travelled at which the next wall spawns
  private next: { open: number; kind: OpeningKind } = { open: 0, kind: "gap" };
  private nextPowerupDist = 260;
  private nextDroneDist = 320;
  /**
   * Where the course is being built: the distance at which the next wall comes into view. Spawning uses this
   * rather than the live distance, so a seed always makes exactly the same course whatever the frame rate
   * (needed for ghost races and a fair daily challenge).
   */
  private sd = 0;
  /** How many treasure drones were caught this run. */
  drones = 0;
  private startSpeed: number;

  constructor(opts: WorldOptions = {}) {
    this.seed = opts.seed ?? Date.now();
    this.rng = new Rng(this.seed);
    this.autoSpawn = opts.autoSpawn ?? true;
    this.forgiving = opts.forgiving ?? false;
    this.startSpeed = opts.startSpeed ?? START_SPEED;
    this.speed = this.startSpeed;
  }

  get score(): number {
    return Math.floor(this.distance) + this.coins * COIN_POINTS + this.bonus;
  }

  /** Height of the player's feet above the ground. */
  get jumpHeight(): number {
    if (this.jumpT < 0) return 0;
    const p = this.jumpT / JUMP_TIME;
    return Math.sin(Math.PI * p) * JUMP_HEIGHT;
  }

  /** Score multiplier from the combo: x1, then +1 every 5 clean passes, up to x5. */
  get multiplier(): number {
    return Math.min(5, 1 + Math.floor(this.combo / 5));
  }

  /** z of a gate (distance ahead of the player). */
  gateZ(g: Gate): number {
    return g.row / 1000 - this.distance;
  }

  /** Spawn a wall of blocks with one opening at lane `open`. */
  spawnGate(open: number, kind: OpeningKind, z: number): Obj[] {
    const made: Obj[] = [];
    for (const l of [-1, 0, 1]) {
      if (l !== open) made.push(this.spawn("wall", l, z));
      else if (kind === "high") made.push(this.spawn("barrier", l, z));
      else if (kind === "low") made.push(this.spawn("beam", l, z));
    }
    const row = Math.round((this.distance + z) * 1000);
    const golden = this.autoSpawn && this.sd > 150 && this.rng.chance(GOLDEN_CHANCE);
    this.gates.push(golden ? { row, open, kind, golden } : { row, open, kind });
    return made;
  }

  /** Start-of-run booster. */
  applyBooster(id: BoosterId): void {
    if (id === "turbo") {
      this.turboLeft = TURBO_TIME;
      this.invulnerableLeft = TURBO_TIME + 1; // walls can't hurt you, and a second to settle after
    } else if (id === "shield") this.shield = true;
    else this.magnetLeft = MEGA_MAGNET_TIME;
  }

  get sliding(): boolean {
    return this.slideT >= 0;
  }

  /** Position control: go straight to a lane (-1, 0, 1), crossing the middle if needed. */
  setLane(target: number): void {
    if (!this.alive) return;
    target = Math.max(-1, Math.min(1, Math.round(target)));
    if (target === this.lane) return;
    const dir = target < this.lane ? -1 : 1;
    this.laneBefore = Math.round(this.laneX);
    this.lane = target;
    this.lastLaneChangeT = this.time;
    this.events.push({ type: "lane", dir });
  }

  act(a: Action): void {
    if (!this.alive) return;
    switch (a) {
      case "left":
      case "right": {
        const dir = a === "left" ? -1 : 1;
        const target = Math.max(-1, Math.min(1, this.lane + dir));
        if (target !== this.lane) {
          this.laneBefore = Math.round(this.laneX);
          this.lane = target;
          this.lastLaneChangeT = this.time;
          this.events.push({ type: "lane", dir });
        }
        break;
      }
      case "jump":
        if (this.jumpT < 0 || this.jumpT > JUMP_TIME * 0.85) {
          this.slideT = -1;
          this.jumpT = 0;
          this.lastJumpStartT = this.time;
          this.events.push({ type: "jump" });
        }
        break;
      case "slide":
        // Sliding in mid-air drops you quickly to the ground first.
        if (this.jumpT >= 0) this.jumpT = Math.max(this.jumpT, JUMP_TIME * 0.8);
        this.slideT = 0;
        this.lastSlideStartT = this.time;
        this.events.push({ type: "slide" });
        break;
    }
  }

  spawn(kind: ObjKind, lane: number, z: number, y = 0): Obj {
    const row = Math.round((this.distance + z) * 1000);
    const o: Obj = { id: this.nextId++, kind, lane, z, y, gone: false, row };
    this.objs.push(o);
    return o;
  }

  update(dtRaw: number): void {
    const dt = Math.min(dtRaw, 0.05); // a long frame (tab switch) never skips past obstacles
    if (!this.alive) return;
    this.time += dt;

    // After the tutorial, ease back up to full speed over a few seconds.
    if (this.autoSpawn && !this.forgiving && this.speedScale < 1) this.speedScale = Math.min(1, this.speedScale + dt * 0.06);
    // Speed rises slowly with distance.
    const ramp = 1 - Math.exp(-this.distance / SPEED_DISTANCE);
    this.speed = (this.startSpeed + (MAX_SPEED - this.startSpeed) * ramp) * this.speedScale;
    if (this.turboLeft > 0) {
      // Ease out of the turbo over its last second.
      this.speed *= 1 + (TURBO_SPEED - 1) * Math.min(1, this.turboLeft);
      this.turboLeft = Math.max(0, this.turboLeft - dt);
    }
    const dz = this.speed * dt;
    this.distance += dz;

    // Player motion.
    const laneStep = dt / LANE_SWITCH_TIME;
    if (Math.abs(this.lane - this.laneX) <= laneStep) this.laneX = this.lane;
    else this.laneX += Math.sign(this.lane - this.laneX) * laneStep;
    if (this.jumpT >= 0) {
      this.jumpT += dt;
      if (this.jumpT >= JUMP_TIME) this.jumpT = -1;
    }
    if (this.slideT >= 0) {
      this.slideT += dt;
      if (this.slideT >= SLIDE_TIME) this.slideT = -1;
    }
    if (this.magnetLeft > 0) this.magnetLeft = Math.max(0, this.magnetLeft - dt);
    if (this.invulnerableLeft > 0) this.invulnerableLeft = Math.max(0, this.invulnerableLeft - dt);

    // Move everything towards the player and check what passes.
    for (const o of this.objs) {
      if (o.gone) continue;
      const prevZ = o.z;
      if (o.kind === "drone") {
        this.updateDrone(o, dt, dz);
        continue;
      }
      o.z -= dz;
      // "crossed" catches things that pass the player between two frames, even on a slow frame.
      const crossed = prevZ > 0 && o.z <= 0;
      if (o.kind === "coin") this.updateCoin(o, dt, crossed);
      else if (o.kind === "shield" || o.kind === "magnet") this.checkPickup(o, crossed);
      else if (prevZ > 0 && o.z <= 0) this.checkObstacle(o);
      if (!this.alive) break;
    }
    this.objs = this.objs.filter((o) => !o.gone && o.z > -3);
    if (this.gates.length && this.gateZ(this.gates[0]!) < -6) this.gates = this.gates.filter((g) => this.gateZ(g) > -6);

    if (this.autoSpawn) this.spawnAhead();
  }

  private updateDrone(o: Obj, dt: number, dz: number): void {
    o.age = (o.age ?? 0) + dt;
    // It hovers in the lane of the next opening ahead of it, so following it is also a safe path.
    const ahead = this.gates.filter((g) => this.gateZ(g) > o.z - 0.5).sort((a, b) => this.gateZ(a) - this.gateZ(b))[0];
    if (ahead) o.lane = ahead.open;
    if (o.lane === this.playerLane()) o.z -= dz * DRONE_CLOSE;
    if (o.z <= 0.7 && o.lane === this.playerLane()) {
      o.gone = true;
      this.drones++;
      this.coins += DRONE_GEMS;
      this.bonus += DRONE_POINTS;
      this.events.push({ type: "drone", gems: DRONE_GEMS, points: DRONE_POINTS });
    } else if (o.age >= DRONE_TIME) {
      o.gone = true;
      this.events.push({ type: "droneAway" });
    }
  }

  /** The treasure drone on screen, if any. */
  get drone(): Obj | undefined {
    return this.objs.find((o) => o.kind === "drone" && !o.gone);
  }

  private playerLane(): number {
    return Math.round(this.laneX);
  }

  private updateCoin(o: Obj, dt: number, crossed: boolean): void {
    const px = this.laneX;
    if (this.magnetLeft > 0 && o.z < 12 && o.z > -0.5 && Math.abs(o.lane - px) <= MAGNET_RANGE + 0.01) o.pulled = true;
    if (o.pulled) {
      // Fly towards the player.
      o.x = o.x ?? o.lane;
      const k = Math.min(1, dt * 12);
      o.x += (px - o.x) * k;
      o.z += (0 - o.z) * k;
      o.y += (this.jumpHeight + 0.5 - o.y) * k;
    }
    const x = o.x ?? o.lane;
    const near = (crossed || Math.abs(o.z) < 0.6) && Math.abs(x - px) < 0.45;
    const heightOk = Math.abs(o.y - (this.jumpHeight + 0.4)) < 0.9 || o.pulled;
    if (near && heightOk) {
      o.gone = true;
      this.coins++;
      this.events.push({ type: "coin", id: o.id });
    }
  }

  private checkPickup(o: Obj, crossed: boolean): void {
    if ((crossed || Math.abs(o.z) < 0.6) && o.lane === this.playerLane()) {
      o.gone = true;
      if (o.kind === "shield") this.shield = true;
      else this.magnetLeft = MAGNET_TIME;
      this.events.push({ type: "powerup", kind: o.kind as "shield" | "magnet" });
    }
  }

  private isObstacle(o: Obj): boolean {
    return o.kind === "wall" || o.kind === "barrier" || o.kind === "beam";
  }

  /** Passed cleanly through a gate: announce it once (the scene lights the gate up). */
  private clearRow(row: number, how: "lane" | "jump" | "slide"): void {
    if (this.clearedRows.has(row) || this.hitRows.has(row)) return;
    this.clearedRows.add(row);
    const golden = this.gates.find((g) => g.row === row)?.golden;
    this.combo += golden ? 2 : 1;
    this.gatesCleared++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.bonus += GATE_POINTS * this.multiplier * (golden ? 2 : 1);
    this.events.push(golden ? { type: "cleared", row, how, combo: this.combo, golden } : { type: "cleared", row, how, combo: this.combo });
    if (this.clearedRows.size > 200) this.clearedRows.clear();
  }

  private checkObstacle(o: Obj): void {
    const lane = this.playerLane();
    if (o.lane !== lane) {
      // Passed beside us. If we only just left this lane, that's a near miss.
      if (o.lane === this.laneBefore && this.time - this.lastLaneChangeT < NEAR_MISS_WINDOW) this.nearMiss();
      // If our lane in this gate is open, we went through the gap.
      const blockedHere = this.objs.some((x) => x.row === o.row && x.lane === lane && this.isObstacle(x) && !x.gone);
      if (!blockedHere) this.clearRow(o.row, "lane");
      return;
    }
    const cleared =
      (o.kind === "barrier" && this.jumpHeight >= BARRIER_CLEAR) || (o.kind === "beam" && this.sliding);
    if (cleared) {
      const started = o.kind === "barrier" ? this.lastJumpStartT : this.lastSlideStartT;
      if (this.time - started < NEAR_MISS_WINDOW) this.nearMiss();
      this.clearRow(o.row, o.kind === "barrier" ? "jump" : "slide");
      return;
    }
    if (this.invulnerableLeft > 0) return;
    this.hitRows.add(o.row);
    this.combo = 0;
    if (this.hitRows.size > 200) this.hitRows.clear();
    this.events.push({ type: "hit", kind: o.kind });
    if (this.forgiving) {
      o.gone = true;
      this.invulnerableLeft = 0.5;
      return;
    }
    if (this.shield) {
      this.shield = false;
      o.gone = true;
      this.invulnerableLeft = INVULNERABLE_AFTER_SHIELD;
      this.events.push({ type: "shieldUsed" });
      return;
    }
    this.alive = false;
    this.events.push({ type: "dead" });
  }

  private nearMiss(): void {
    this.nearMisses++;
    // Near misses count towards your combo too (a risky, stylish move).
    this.combo++;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    this.bonus += NEAR_MISS_POINTS;
    this.events.push({ type: "nearMiss", points: NEAR_MISS_POINTS });
  }

  /** Start random spawning from here on (after the tutorial). */
  startSpawning(): void {
    this.autoSpawn = true;
    this.forgiving = false;
    this.nextRowZ = this.distance + Z_FAR;
    this.nextPowerupDist = this.distance + 200;
  }

  /**
   * Walls of blocks, each with one opening. The time between walls always leaves room to react:
   * more when the opening moves two lanes or needs a lane change and a jump or slide.
   */
  private spawnAhead(): void {
    while (this.distance + Z_FAR >= this.nextRowZ) {
      const z = this.nextRowZ - this.distance;
      this.sd = this.nextRowZ - Z_FAR;
      const cur = this.next;
      this.spawnGate(cur.open, cur.kind, z);
      this.next = this.pickNext(cur.open);
      const shift = Math.abs(this.next.open - cur.open);
      const progress = Math.min(1, this.sd / 4000);
      let seconds = 1.6 - 0.4 * progress + this.rng.range(0, 0.3);
      if (shift === 2) seconds += 0.3;
      if (shift > 0 && this.next.kind !== "gap") seconds += 0.15;
      const fullSpeed = this.startSpeed + (MAX_SPEED - this.startSpeed) * (1 - Math.exp(-this.sd / SPEED_DISTANCE));
      const gap = Math.max(10, fullSpeed) * seconds;
      this.decorate(z, gap, this.next);
      this.nextRowZ += gap;
    }
  }

  private pickNext(prev: number): { open: number; kind: OpeningKind } {
    const r = this.rng;
    const early = this.sd < 250;
    const roll = r.next();
    let open: number;
    if (roll < 0.3) open = prev; // straight ahead
    else if (roll < 0.85 || early) open = Math.max(-1, Math.min(1, prev + (r.chance(0.5) ? 1 : -1)));
    else open = prev === 0 ? r.pick([-1, 1]) : -prev; // the far side
    if (open === prev && roll >= 0.3) open = prev === 0 ? r.pick([-1, 1]) : 0;
    const k = r.next();
    const kind: OpeningKind = early ? (k < 0.75 ? "gap" : k < 0.88 ? "high" : "low") : k < 0.45 ? "gap" : k < 0.725 ? "high" : "low";
    return { open, kind };
  }

  /** Coins leading into the next opening, and now and then a power-up. */
  private decorate(z: number, gap: number, next: { open: number; kind: OpeningKind }): void {
    const r = this.rng;
    const zNext = z + gap;
    // Now and then a treasure drone (500+ m apart, so never two at once).
    if (this.sd >= this.nextDroneDist) {
      this.nextDroneDist = this.sd + r.range(500, 900);
      const d = this.spawn("drone", next.open, DRONE_START_Z, 0);
      d.age = 0;
      return;
    }
    if (this.sd >= this.nextPowerupDist) {
      this.nextPowerupDist = this.sd + r.range(350, 650);
      this.spawn(r.chance(0.5) ? "shield" : "magnet", next.open, z + gap * 0.5, 0);
      return;
    }
    if (!r.chance(0.65)) return;
    if (next.kind === "high") {
      for (let i = -2; i <= 2; i++) this.spawn("coin", next.open, zNext + i * 1.4, 0.4 + (1 - (i * i) / 4) * 1.1);
    } else {
      for (let i = 0; i < 4; i++) this.spawn("coin", next.open, zNext - 7 + i * 1.6, 0.4);
    }
  }
}
