// The 3D game: screens (title, play, pause, game over), the HUD, and drawing each frame with Three.js.
// Game rules live in ../game/world.ts; this file only shows them.

import * as THREE from "three";
import { World, Z_FAR, type Obj, type ObjKind, type GameEvent, type Gate } from "../game/world";
import { Tutorial, type InputSource } from "../game/tutorial";
import { Controls, type ControlEvent } from "../game/input";
import type { Layout } from "../game/layout";
import { fitCamera } from "./camera";
import {
  LANE, makeAstronaut, makeObjectFactory, makeTrack, makeGateFactory, configureGate, setGateGlow,
  applyZone, Sparks, SpeedLines, MOVE_COLOR, type Astronaut, type Track, type GateModel,
} from "./models";
import { makeZones, ZONE_LENGTH, type Zone } from "./zones";
import { Audio } from "./audio";

type State = "title" | "playing" | "paused" | "dead";

const STORE_BEST = "nodrunner.best";
const STORE_TUTORIAL = "nodrunner.tutorialDone";
const SKY = 0x1a1150;
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TRACK_LEN = Z_FAR + 19;
const HERO_SCALE = 0.85;

export class Game {
  state: State = "title";
  world: World;
  tutorial: Tutorial | null = null;
  controls: Controls;
  layout!: Layout;
  best = 0;
  runs = 0;
  fps = 0;
  newBest = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera();
  private camBase = new THREE.Vector3();
  private hero: Astronaut;
  private track: Track;
  private camX = 0; // the camera slides with your lane
  private make: (k: ObjKind) => THREE.Object3D;
  private pools = new Map<ObjKind, THREE.Object3D[]>();
  private live = new Map<number, { kind: ObjKind; obj: THREE.Object3D }>();
  private deadAt = 0;
  private last = performance.now();
  private frames = 0;
  private fpsStart = performance.now();
  private jolt = 0; // a small, smooth camera bump (near miss, crash); never a violent shake
  private joltDir = 1;
  private baseFov = 60;
  private edgeGlow = 0; // screen-edge glow after a clean pass
  private edgeColor = "#4aa8ff";
  private makeGate: () => GateModel;
  private gatePool: GateModel[] = [];
  private gates = new Map<number, GateModel>();
  private sparks = new Sparks();
  private speedLines = new SpeedLines();
  private zones: Zone[];
  private zoneIndex = -1;
  audio = new Audio();
  private squash = 0; // >0 stretch (take-off), <0 squash (landing)
  private wasInAir = false;
  private params = new URLSearchParams(location.search);
  private hud: Record<string, HTMLElement> = {};

  constructor(private container: HTMLElement) {
    this.best = Number(localStorage.getItem(STORE_BEST) ?? 0) || 0;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, Z_FAR * 0.55, Z_FAR + 4);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8088b0, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(3, 8, 6);
    this.scene.add(sun);

    this.track = makeTrack(TRACK_LEN);
    this.scene.add(this.track.group);
    this.hero = makeAstronaut();
    this.scene.add(this.hero.root, this.hero.shadow);
    this.make = makeObjectFactory();
    this.makeGate = makeGateFactory();
    this.zones = makeZones();
    this.setZone(0, false);
    this.scene.add(this.sparks.mesh, this.speedLines.mesh);

    this.buildHud();
    // M toggles sound (handled before the game controls, so it doesn't start a run).
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "m" || e.key === "M") {
        e.stopImmediatePropagation();
        this.toggleMute();
      }
    });
    this.controls = new Controls(container);
    this.controls.on((e) => this.onControl(e));
    document.addEventListener("visibilitychange", () => document.hidden && this.pause());
    addEventListener("blur", () => this.pause());
    addEventListener("resize", () => this.resize());
    this.resize();

    this.world = this.titleWorld();
    this.showTitle();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------- HUD (plain HTML on top of the 3D view: crisp text at any size)

  private buildHud(): void {
    const style = document.createElement("style");
    style.textContent = `
      #hud{position:fixed;inset:0;pointer-events:none;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#f4f3ff;
        text-shadow:0 1px 6px #0006;user-select:none}
      #hud .score{position:absolute;font-weight:300;letter-spacing:1px}
      #hud .coins{position:absolute;color:#ffd36e;font-weight:400}
      #hud .best{position:absolute;color:#f4f3ff99;font-weight:300}
      #hud .powers{position:absolute;color:#7fe7ff;font-weight:400}
      #hud .prompt{position:absolute;transform:translate(-50%,-100%);text-align:center;font-weight:400;color:#fff;
        background:#0003;border-radius:999px;padding:8px 18px;max-width:90vw;backdrop-filter:blur(4px)}
      #hud .panel{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);text-align:center;background:#ffffff12;
        border:1px solid #ffffff2a;border-radius:20px;padding:22px 34px;max-width:92vw;backdrop-filter:blur(6px)}
      #hud .panel h1{margin:0 0 10px;font-size:clamp(28px,5.5vmin,50px);letter-spacing:6px;font-weight:200;color:#fff}
      #hud .panel p{margin:4px 0;font-size:clamp(14px,2.2vmin,18px);white-space:pre-line;font-weight:300;color:#f4f3ffcc}
      #hud .combo{position:absolute;color:#9fe8c8;font-weight:400}
      #hud .mute{position:absolute;pointer-events:auto;cursor:pointer;background:#ffffff14;color:#f4f3ffcc;border:1px solid #ffffff2a;
        border-radius:999px;font:inherit;padding:3px 10px}
      #edgeglow{position:fixed;inset:0;pointer-events:none;opacity:0;will-change:opacity}
      #hud .popup{position:absolute;transform:translate(-50%,-50%);font-weight:400;font-size:clamp(18px,3.5vmin,30px);
        animation:popup 1.1s ease-out forwards}
      @keyframes popup{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}15%{opacity:1;transform:translate(-50%,-50%) scale(1.1)}
        100%{opacity:0;transform:translate(-50%,-150%) scale(1)}}
    `;
    document.head.appendChild(style);
    const hud = document.createElement("div");
    hud.id = "hud";
    hud.innerHTML = `<div class="score"></div><div class="coins"></div><div class="combo"></div><div class="best"></div><div class="powers"></div>
      <button class="mute" title="Sound on/off (M)"></button>
      <div class="prompt" hidden></div><div class="panel" hidden><h1></h1><p></p></div>`;
    document.body.appendChild(hud);
    for (const k of ["score", "coins", "combo", "best", "powers", "prompt", "panel", "mute"]) this.hud[k] = hud.querySelector(`.${k}`)!;
    this.hud.root = hud;
    const glow = document.createElement("div");
    glow.id = "edgeglow";
    document.body.appendChild(glow);
    this.hud.glow = glow;
    const mute = this.hud.mute!;
    mute.addEventListener("pointerdown", (e) => e.stopPropagation());
    mute.addEventListener("click", (e) => {
      e.stopPropagation();
      this.toggleMute();
    });
    this.updateMuteButton();
  }

  private toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.updateMuteButton();
  }

  private updateMuteButton(): void {
    this.hud.mute!.textContent = this.audio.muted ? "🔇 Sound off" : "🔊 Sound on";
  }

  private setPanel(title: string, text: string): void {
    const p = this.hud.panel!;
    p.hidden = !title;
    p.querySelector("h1")!.textContent = title;
    p.querySelector("p")!.textContent = text;
  }

  private popup(text: string, color: string, yFrac = 0.55): void {
    const el = document.createElement("div");
    el.className = "popup";
    el.textContent = text;
    el.style.color = color;
    el.style.left = "50%";
    el.style.top = `${this.layout.horizonY + (this.layout.groundY - this.layout.horizonY) * yFrac}px`;
    this.hud.root!.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }

  private resize(): void {
    const W = innerWidth;
    const H = innerHeight;
    this.renderer.setSize(W, H);
    const fit = fitCamera(this.camera, W, H);
    this.camBase.copy(this.camera.position);
    this.layout = fit.layout;
    const L = this.layout;
    const k = Math.max(0.8, Math.min(1.6, Math.min(W, H) / 600));
    const put = (el: HTMLElement, x: number, y: number, size: number) =>
      Object.assign(el.style, { left: `${x}px`, top: `${y}px`, fontSize: `${Math.round(size * k)}px` });
    put(this.hud.score!, L.hud.x, L.hud.y, 30);
    put(this.hud.coins!, L.hud.x, L.hud.y + 38 * k, 20);
    put(this.hud.combo!, L.hud.x, L.hud.y + 62 * k, 16);
    put(this.hud.best!, L.hud.x, L.hud.y + 84 * k, 14);
    put(this.hud.powers!, L.hud.x, L.hud.y + 104 * k, 14);
    put(this.hud.mute!, L.hud.x, L.hud.y + 126 * k, 13);
    this.baseFov = this.camera.fov;
    put(this.hud.prompt!, L.prompt.x, L.prompt.y, 19);
    this.hud.prompt!.style.maxWidth = `${L.prompt.maxW}px`;
  }

  /** Where the webcam window goes (stage 3): the reserved top-right corner. */
  get camRects() {
    return { normal: this.layout.cam, small: this.layout.camSmall };
  }

  // ---------- states

  private showTitle(): void {
    this.state = "title";
    const touch = this.controls.lastSource === "touch";
    this.setPanel(
      "NOD RUNNER",
      [
        "Dive through the openings in the tunnel!",
        "",
        touch ? "Tap to start" : "Press any key or tap to start",
        "",
        touch ? "Swipe ← → move  ↑ jump  ↓ slide" : "← → move   ↑ jump   ↓ slide   M sound",
      ].join("\n"),
    );
  }

  startRun(opts: { tutorial?: boolean; seed?: number } = {}): void {
    const seedParam = this.params.get("seed");
    const seed = opts.seed ?? (seedParam ? Number(seedParam) : Date.now());
    const tutParam = this.params.get("tutorial");
    const wantTutorial =
      opts.tutorial ?? (tutParam === "1" ? true : tutParam === "0" ? false : !localStorage.getItem(STORE_TUTORIAL));
    this.world = new World({ seed, autoSpawn: !wantTutorial, forgiving: wantTutorial });
    this.tutorial = wantTutorial ? new Tutorial(this.world) : null;
    this.clearObjects();
    this.setZone(0, false);
    this.audio.unlock();
    this.audio.startMusic();
    this.state = "playing";
    this.newBest = false;
    this.runs++;
    this.setPanel("", "");
    console.info(`Run ${this.runs} started (seed ${seed}${wantTutorial ? ", tutorial" : ""})`);
  }

  private gameOver(): void {
    this.state = "dead";
    this.audio.stopMusic();
    this.deadAt = performance.now();
    const w = this.world;
    const score = w.score;
    const prevBest = this.best;
    if (score > this.best) {
      this.best = score;
      this.newBest = true;
      localStorage.setItem(STORE_BEST, String(score));
    }
    const touch = this.controls.lastSource === "touch";
    this.setPanel(
      "GAME OVER",
      [
        `Score ${score}${this.newBest ? "   NEW BEST!" : ""}`,
        `Coins ${w.coins}   Best combo ${w.bestCombo}   Near misses ${w.nearMisses}`,
        this.newBest ? "" : `Best ${prevBest}  (only ${prevBest - score} short!)`,
        "",
        touch ? "Tap or swipe to play again" : "Press any key to play again",
      ]
        .filter((l, i) => l || i !== 2)
        .join("\n"),
    );
  }

  pause(): void {
    if (this.state !== "playing") return;
    this.state = "paused";
    this.audio.stopMusic();
    this.setPanel("PAUSED", this.controls.lastSource === "touch" ? "Tap to continue" : "Press any key or tap to continue");
  }

  private resume(): void {
    this.state = "playing";
    this.setPanel("", "");
    this.audio.startMusic();
    this.last = performance.now();
  }

  private onControl(e: ControlEvent): void {
    this.audio.unlock();
    switch (this.state) {
      case "title":
        this.startRun();
        return;
      case "paused":
        this.resume();
        return;
      case "dead":
        // A short pause so a move made just as you crash doesn't skip the score.
        if (performance.now() - this.deadAt > 450) this.startRun({ tutorial: false });
        return;
      case "playing":
        if (e.action !== "tap") this.world.act(e.action);
        return;
    }
  }

  // ---------- frame

  private frame(): void {
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.frames++;
    if (now - this.fpsStart >= 1000) {
      this.fps = (this.frames * 1000) / (now - this.fpsStart);
      this.frames = 0;
      this.fpsStart = now;
    }
    const w = this.world;
    if (this.state === "playing") {
      w.update(dt);
      this.tutorial?.update(dt);
      if (this.tutorial?.finished) {
        localStorage.setItem(STORE_TUTORIAL, "1");
        this.tutorial = null;
      }
      for (const e of w.events) this.onEvent(e);
      w.events.length = 0;
      if (!w.alive) this.gameOver();
    } else if (this.state === "title") {
      w.distance = (w.distance + dt * 5) % 60;
    }
    this.draw(dt, now / 1000);
    this.renderer.render(this.scene, this.camera);
  }

  private onEvent(e: GameEvent): void {
    const a = this.audio;
    switch (e.type) {
      case "cleared": {
        const g = this.gates.get(e.row);
        if (g) {
          g.glowT = 0;
          g.combo = e.combo;
          // Sparks stay with the runner (the wall itself rushes past the camera a moment later).
          const n = REDUCED_MOTION ? 4 : 6 + Math.min(e.combo, 20);
          this.sparks.burst(g.opening.x, g.opening.y0, g.opening.y1, -0.3, g.color, n);
        }
        const color = e.how === "jump" ? MOVE_COLOR.high : e.how === "slide" ? MOVE_COLOR.low : MOVE_COLOR.gap;
        this.edgeColor = `#${color.toString(16).padStart(6, "0")}`;
        this.edgeGlow = Math.min(0.6, 0.3 + e.combo * 0.02);
        // Painted once per pass (bigger with combos); each frame only fades its opacity, which is cheap.
        const inner = Math.max(30, 62 - Math.min(e.combo, 20));
        this.hud.glow!.style.background = `radial-gradient(ellipse at center, transparent ${inner}%, ${this.edgeColor}aa 88%, ${this.edgeColor} 100%)`;
        a.pass(e.combo);
        if (e.combo >= 5 && e.combo % 5 === 0) this.popup(`Combo ${e.combo}!  x${this.world.multiplier}`, "#7dffb0", 0.25);
        break;
      }
      case "nearMiss":
        this.popup(`Near miss +${e.points}`, "#7dffb0", 0.42);
        this.jolt = 0.7;
        this.joltDir = Math.random() < 0.5 ? -1 : 1;
        a.nearMiss();
        break;
      case "coin":
        a.coin();
        break;
      case "powerup":
        this.popup(e.kind === "shield" ? "Shield!" : "Magnet!", e.kind === "shield" ? "#3ee0ff" : "#ff8a8a", 0.3);
        a.powerup();
        break;
      case "shieldUsed":
        this.popup("Shield saved you!", "#3ee0ff", 0.3);
        this.jolt = 1;
        a.shieldUsed();
        break;
      case "hit":
        this.jolt = 1;
        if (!this.world.shield) a.crash();
        break;
      case "jump":
        this.squash = 1;
        a.jump();
        break;
      case "slide":
        a.slide();
        break;
      case "lane":
        a.lane();
        break;
    }
  }

  /** Scenery behind the title: a few walls drifting past. */
  private titleWorld(): World {
    const w = new World({ seed: 1, autoSpawn: false });
    w.spawnGate(1, "gap", 14);
    w.spawnGate(0, "high", 34);
    w.spawnGate(-1, "low", 54);
    return w;
  }

  private setZone(i: number, announce: boolean): void {
    if (i === this.zoneIndex) return;
    this.zoneIndex = i;
    const z = this.zones[i]!;
    applyZone(z);
    (this.scene.background as THREE.Color).setHex(z.sky);
    this.scene.fog!.color.setHex(z.sky);
    if (announce) {
      this.popup(z.name, "#ffd23f", 0.15);
      this.audio.zone();
    }
  }

  // ---------- drawing

  private clearObjects(): void {
    for (const [, v] of this.live) this.release(v.kind, v.obj);
    this.live.clear();
    for (const [, g] of this.gates) this.releaseGate(g);
    this.gates.clear();
    this.sparks.clear();
  }

  private gateFor(gate: Gate): GateModel {
    let g = this.gates.get(gate.row);
    if (!g) {
      g = this.gatePool.pop() ?? this.makeGate();
      configureGate(g, gate.open, gate.kind);
      g.group.visible = true;
      if (!g.group.parent) this.scene.add(g.group);
      this.gates.set(gate.row, g);
    }
    return g;
  }

  private releaseGate(g: GateModel): void {
    g.group.visible = false;
    this.gatePool.push(g);
  }

  private acquire(kind: ObjKind): THREE.Object3D {
    const pool = this.pools.get(kind) ?? [];
    const o = pool.pop() ?? this.make(kind);
    o.visible = true;
    if (!o.parent) this.scene.add(o);
    return o;
  }

  private release(kind: ObjKind, o: THREE.Object3D): void {
    o.visible = false;
    if (!this.pools.has(kind)) this.pools.set(kind, []);
    this.pools.get(kind)!.push(o);
  }

  private draw(dt: number, t: number): void {
    const w = this.world;
    const tr = this.track;
    // The tunnel scrolls by moving its textures and ring frames.
    const m = new THREE.Matrix4();
    for (let i = 0; i < tr.rings.count; i++) {
      m.makeTranslation(0, 0, -(i * tr.ringGap - (w.distance % tr.ringGap)) + 9);
      tr.rings.setMatrixAt(i, m);
    }
    const nd = tr.dashes.count / 2;
    for (let i = 0; i < nd; i++) {
      const z = -(i * tr.dashGap - (w.distance % tr.dashGap)) + 9;
      for (const [j, x] of [[0, -1.5 * LANE], [1, 1.5 * LANE]] as const) {
        m.makeTranslation(x, 0.003, z);
        tr.dashes.setMatrixAt(i * 2 + j, m);
      }
    }
    tr.dashes.instanceMatrix.needsUpdate = true;
    tr.rings.instanceMatrix.needsUpdate = true;

    // A new zone is a new tunnel.
    if (this.state === "playing") this.setZone(Math.floor(w.distance / ZONE_LENGTH) % this.zones.length, true);

    const speed = this.state === "playing" ? w.speed : 4;

    // Walls of blocks.
    const seenGates = new Set<number>();
    for (const gate of w.gates) {
      const z = w.gateZ(gate);
      if (z > Z_FAR + 2 || z < -8) continue;
      seenGates.add(gate.row);
      const g = this.gateFor(gate);
      g.group.position.z = -z;
      if (g.glowT >= 0) {
        g.glowT += dt;
        // One smooth pulse: quick rise, gentle fade (no flashing).
        const glow = g.glowT < 0.08 ? g.glowT / 0.08 : Math.max(0, 1 - (g.glowT - 0.08) / 0.7);
        setGateGlow(g, REDUCED_MOTION ? glow * 0.6 : glow, g.combo);
        if (glow <= 0) g.glowT = -1;
      }
    }
    for (const [row, g] of this.gates)
      if (!seenGates.has(row)) {
        this.releaseGate(g);
        this.gates.delete(row);
      }

    // Pickups.
    const seen = new Set<number>();
    for (const o of w.objs) {
      if (o.gone || o.z > Z_FAR + 2) continue;
      if (o.kind === "wall" || o.kind === "barrier" || o.kind === "beam") continue; // drawn as part of a wall above
      seen.add(o.id);
      let v = this.live.get(o.id);
      if (!v) {
        v = { kind: o.kind, obj: this.acquire(o.kind) };
        this.live.set(o.id, v);
      }
      this.placeObj(o, v.obj, t);
    }
    for (const [id, v] of this.live)
      if (!seen.has(id)) {
        this.release(v.kind, v.obj);
        this.live.delete(id);
      }

    this.sparks.update(dt, 0);
    const intensity = this.state === "playing" ? Math.max(0, Math.min(1, (w.speed - 9) / 15)) : 0;
    this.audio.intensity = intensity;
    const lines = this.state === "playing" ? Math.max(0, Math.min(1, (w.speed - 12) / 10)) : 0;
    this.speedLines.update(dt, this.state === "playing" ? w.speed : 0, REDUCED_MOTION ? lines * 0.4 : lines);

    this.drawHero(dt, t);

    // Camera: field of view widens a little with speed; a near miss or crash gives one small, smooth bump.
    this.jolt = Math.max(0, this.jolt - dt * 3.5);
    const bump = Math.sin(this.jolt * Math.PI) * (REDUCED_MOTION ? 0.02 : 0.06);
    // The view slides with your lane (smoothly), so moving left or right moves the camera too.
    const targetX = this.state === "title" ? 0 : w.laneX * LANE * 0.9;
    this.camX += (targetX - this.camX) * Math.min(1, dt * 9);
    this.camera.position.set(this.camBase.x + this.camX + bump * this.joltDir, this.camBase.y - bump * 0.5, this.camBase.z);
    // A gentle lean into the move.
    this.camera.rotation.z = -(targetX - this.camX) * 0.05;
    const fov = this.baseFov + intensity * 6 + bump * 25;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // Screen-edge glow after a clean pass, fading smoothly.
    this.edgeGlow = Math.max(0, this.edgeGlow - dt * 1.6);
    const ge = this.hud.glow!;
    const op = (REDUCED_MOTION ? 0.5 : 1) * this.edgeGlow;
    const ops = op.toFixed(2);
    if (ge.style.opacity !== ops) ge.style.opacity = ops;

    this.drawHud();
  }

  private placeObj(o: Obj, obj: THREE.Object3D, t: number): void {
    const x = (o.x ?? o.lane) * LANE;
    obj.position.set(x, o.y, -o.z);
    if (o.kind === "coin") obj.rotation.y = t * 3 + o.id * 0.5;
    if (o.kind === "shield" || o.kind === "magnet") {
      obj.position.y = 0.55 + Math.sin(t * 3 + o.id) * 0.08;
      obj.rotation.y = t * 1.5;
    }
  }

  private drawHero(dt: number, t: number): void {
    const w = this.world;
    const h = this.hero;
    const visible = this.state !== "title";
    h.root.visible = h.shadow.visible = visible;
    if (!visible) return;
    const x = w.laneX * LANE;
    // Drawn a bit lower than the rules' jump height, so a jump never hides what's coming.
    const y = w.jumpHeight * 0.72;
    h.root.position.set(x, y, 0);
    h.root.scale.setScalar(HERO_SCALE);
    h.shadow.position.set(x, 0.01, 0);
    const sh = 1 - Math.min(0.6, y / 2);
    h.shadow.scale.set(sh, sh, 1);

    // Landing squash.
    const inAir = y > 0.02;
    if (this.wasInAir && !inAir) this.squash = -1;
    this.wasInAir = inAir;
    this.squash *= Math.pow(0.0005, dt); // ease back to normal quickly
    const sq = this.squash;
    const sy = 1 + sq * 0.18;
    const sxz = 1 - sq * 0.1;

    const running = this.state === "playing" && !inAir && !w.sliding;
    const swing = running ? Math.sin(t * 14) * 0.7 : 0;
    h.legL.rotation.x = inAir ? -0.6 : swing;
    h.legR.rotation.x = inAir ? 0.3 : -swing;
    h.armL.rotation.x = inAir ? -2.4 : -swing * 0.8;
    h.armR.rotation.x = inAir ? -2.4 : swing * 0.8;
    if (w.sliding) {
      h.body.rotation.x = 1.2; // lean back into a slide
      h.body.position.set(0, 0.18, 0.25);
      h.body.scale.set(1, 1, 1);
    } else {
      h.body.rotation.x = 0;
      h.body.position.set(0, 0, 0);
      h.body.scale.set(sxz, sy, sxz);
    }
    h.bubble.visible = w.shield;
    h.bubble.rotation.y = t;
    h.magnetRing.visible = w.magnetLeft > 0;
    h.magnetRing.rotation.z = t * 3;
    // Gentle see-through while protected after a shield hit (no flashing).
    h.body.visible = true;
  }

  private drawHud(): void {
    const w = this.world;
    const playing = this.state !== "title";
    this.hud.score!.textContent = playing ? String(w.score) : "";
    this.hud.coins!.textContent = playing ? `● ${w.coins}` : "";
    this.hud.combo!.textContent = playing && w.combo >= 2 ? `COMBO ${w.combo}${w.multiplier > 1 ? `  x${w.multiplier}` : ""}` : "";
    this.hud.best!.textContent = this.best > 0 ? `BEST ${this.best}` : "";
    const powers: string[] = [];
    if (playing && w.shield) powers.push("SHIELD");
    if (playing && w.magnetLeft > 0) powers.push(`MAGNET ${Math.ceil(w.magnetLeft)}`);
    this.hud.powers!.textContent = powers.join("  ");
    const prompt = this.state === "playing" && this.tutorial ? this.tutorial.text(this.controls.lastSource as InputSource) : "";
    this.hud.prompt!.hidden = !prompt;
    if (this.hud.prompt!.textContent !== prompt) this.hud.prompt!.textContent = prompt;
  }
}
