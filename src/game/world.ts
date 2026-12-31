// The game rules, with no drawing. The scene draws whatever this says.
// Units: one lane = 1 wide. z = distance ahead of the player (0 = at the player).

import { Rng } from "./rng";

export type Action = "left" | "right" | "jump" | "slide";
export type ObjKind = "barrier" | "beam" | "wall" | "coin" | "shield" | "magnet";

export interface Obj {
  id: number;
  kind: ObjKind;
  lane: number; // -1, 0, 1
  z: number;
  y: number; // height above ground (coins in arcs)
  gone: boolean; // collected or destroyed
  /** Coins only: being pulled by the magnet. */
  pulled?: boolean;
  x?: number; // pulled coins move freely
}

export type GameEvent =
  | { type: "coin"; id: number }
  | { type: "powerup"; kind: "shield" | "magnet" }
  | { type: "shieldUsed" }
  | { type: "nearMiss"; points: number }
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
const BARRIER_CLEAR = 0.45; // must be this high to clear a barrier
const START_SPEED = 9;
const MAX_SPEED = 24;
const SPEED_DISTANCE = 2600; // how quickly speed rises (larger = slower)
const MAGNET_TIME = 9;
const MAGNET_RANGE = 1.6; // lanes
const NEAR_MISS_WINDOW = 0.28; // seconds: dodging this late is a near miss
const NEAR_MISS_POINTS = 50;
const COIN_POINTS = 10;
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

  // Player
  lane = 0; // target lane
  laneX = 0; // drawn position, eases towards lane
  jumpT = -1; // seconds since jump started, -1 = not jumping
  slideT = -1;
  shield = false;
  magnetLeft = 0;
  invulnerableLeft = 0;
  private lastLaneChangeT = -10;
  private laneBefore = 0;
  private lastJumpStartT = -10;
  private lastSlideStartT = -10;

  private nextId = 1;
  private nextRowZ = 18; // distance travelled at which the next row spawns
  private nextPowerupDist = 260;
  private startSpeed: number;

  constructor(opts: WorldOptions = {}) {
    this.rng = new Rng(opts.seed ?? Date.now());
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

  get sliding(): boolean {
    return this.slideT >= 0;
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
    const o: Obj = { id: this.nextId++, kind, lane, z, y, gone: false };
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
      o.z -= dz;
      // "crossed" catches things that pass the player between two frames, even on a slow frame.
      const crossed = prevZ > 0 && o.z <= 0;
      if (o.kind === "coin") this.updateCoin(o, dt, crossed);
      else if (o.kind === "shield" || o.kind === "magnet") this.checkPickup(o, crossed);
      else if (prevZ > 0 && o.z <= 0) this.checkObstacle(o);
      if (!this.alive) break;
    }
    this.objs = this.objs.filter((o) => !o.gone && o.z > -3);

    if (this.autoSpawn) this.spawnAhead();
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

  private checkObstacle(o: Obj): void {
    const lane = this.playerLane();
    if (o.lane !== lane) {
      // Passed beside us. If we only just left this lane, that's a near miss.
      if (o.lane === this.laneBefore && this.time - this.lastLaneChangeT < NEAR_MISS_WINDOW) this.nearMiss();
      return;
    }
    const cleared =
      (o.kind === "barrier" && this.jumpHeight >= BARRIER_CLEAR) || (o.kind === "beam" && this.sliding);
    if (cleared) {
      const started = o.kind === "barrier" ? this.lastJumpStartT : this.lastSlideStartT;
      if (this.time - started < NEAR_MISS_WINDOW) this.nearMiss();
      return;
    }
    if (this.invulnerableLeft > 0) return;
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

  /** Random rows of obstacles and coins, always leaving a way through. */
  private spawnAhead(): void {
    while (this.distance + Z_FAR >= this.nextRowZ) {
      const z = this.nextRowZ - this.distance;
      this.spawnRow(z);
      // Gap to the next row: about 1.1 seconds of running, shrinking a little as you get better.
      const progress = Math.min(1, this.distance / 4000);
      const seconds = 1.25 - 0.35 * progress + this.rng.range(0, 0.35);
      this.nextRowZ += Math.max(9, this.speed / this.speedScale) * seconds;
    }
  }

  private spawnRow(z: number): void {
    const r = this.rng;
    const lanes = [-1, 0, 1];
    if (this.distance >= this.nextPowerupDist) {
      this.nextPowerupDist = this.distance + r.range(350, 650);
      this.spawn(r.chance(0.5) ? "shield" : "magnet", r.pick(lanes), z, 0);
      return;
    }
    const roll = r.next();
    if (roll < 0.18) {
      // Coins only: a line in one lane.
      const lane = r.pick(lanes);
      for (let i = 0; i < 6; i++) this.spawn("coin", lane, z + i * 1.6, 0.4);
      return;
    }
    if (roll < 0.36) {
      // Barrier or beam across all lanes, must jump or slide.
      const kind = r.chance(0.5) ? "barrier" : "beam";
      for (const l of lanes) this.spawn(kind, l, z);
      if (kind === "barrier") {
        const lane = r.pick(lanes);
        for (let i = -2; i <= 2; i++) this.spawn("coin", lane, z + i * 1.4, 0.4 + (1 - (i * i) / 4) * 1.1);
      }
      return;
    }
    // Mixed row: 1 or 2 lanes blocked, at least one lane left open or passable.
    const blocked = r.shuffle(lanes).slice(0, r.chance(0.55) ? 2 : 1);
    for (const l of blocked) {
      const k = r.next();
      this.spawn(k < 0.45 ? "wall" : k < 0.75 ? "barrier" : "beam", l, z);
    }
    const free = lanes.filter((l) => !blocked.includes(l));
    if (free.length && r.chance(0.6)) {
      const lane = r.pick(free);
      for (let i = 0; i < 4; i++) this.spawn("coin", lane, z - 3 + i * 1.6, 0.4);
    }
  }
}
