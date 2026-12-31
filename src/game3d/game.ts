// The 3D game: screens (title, play, pause, game over), the HUD, and drawing each frame with Three.js.
// Game rules live in ../game/world.ts; this file only shows them.

import * as THREE from "three";
import { World, Z_FAR, type Obj, type ObjKind, type GameEvent } from "../game/world";
import { Tutorial, type InputSource } from "../game/tutorial";
import { Controls, type ControlEvent } from "../game/input";
import type { Layout } from "../game/layout";
import { fitCamera } from "./camera";
import { makeTextures } from "./textures";
import { LANE, makeAstronaut, makeObjectFactory, makePlanet, makeStars, makeTrack, type Astronaut, type Track } from "./models";

type State = "title" | "playing" | "paused" | "dead";

const STORE_BEST = "nodrunner.best";
const STORE_TUTORIAL = "nodrunner.tutorialDone";
const SKY = 0x1a1150;
const TRACK_LEN = Z_FAR + 14;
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
  private stars: THREE.Points;
  private planets: THREE.Group[] = [];
  private make: (k: ObjKind) => THREE.Object3D;
  private pools = new Map<ObjKind, THREE.Object3D[]>();
  private live = new Map<number, { kind: ObjKind; obj: THREE.Object3D }>();
  private deadAt = 0;
  private last = performance.now();
  private frames = 0;
  private fpsStart = performance.now();
  private shake = 0;
  private squash = 0; // >0 stretch (take-off), <0 squash (landing)
  private wasInAir = false;
  private params = new URLSearchParams(location.search);
  private hud: Record<string, HTMLElement> = {};

  constructor(private container: HTMLElement) {
    this.best = Number(localStorage.getItem(STORE_BEST) ?? 0) || 0;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, Z_FAR * 0.55, Z_FAR + 4);
    this.scene.add(new THREE.HemisphereLight(0xd8d0ff, 0x3a2a80, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(3, 8, 6);
    this.scene.add(sun);

    const tx = makeTextures();
    this.track = makeTrack(tx, TRACK_LEN);
    this.scene.add(this.track.group);
    this.hero = makeAstronaut(tx);
    this.scene.add(this.hero.root, this.hero.shadow);
    this.make = makeObjectFactory(tx);
    this.stars = makeStars();
    this.scene.add(this.stars);
    const p1 = makePlanet(9, 0xff7ac8, true);
    p1.position.set(-38, 22, -110);
    const p2 = makePlanet(5, 0x5ef0c0);
    p2.position.set(34, 16, -90);
    this.planets.push(p1, p2);
    this.scene.add(p1, p2);

    this.buildHud();
    this.controls = new Controls(container);
    this.controls.on((e) => this.onControl(e));
    document.addEventListener("visibilitychange", () => document.hidden && this.pause());
    addEventListener("blur", () => this.pause());
    addEventListener("resize", () => this.resize());
    this.resize();

    this.world = new World({ seed: 1, autoSpawn: false }); // scenery behind the title
    this.showTitle();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------- HUD (plain HTML on top of the 3D view: crisp text at any size)

  private buildHud(): void {
    const style = document.createElement("style");
    style.textContent = `
      #hud{position:fixed;inset:0;pointer-events:none;font-family:ui-monospace,'Cascadia Mono','DejaVu Sans Mono',Menlo,monospace;color:#fff;
        text-shadow:0 2px 0 #1a1150,2px 0 0 #1a1150,-2px 0 0 #1a1150,0 -2px 0 #1a1150;user-select:none}
      #hud .score{position:absolute;font-weight:800}
      #hud .coins{position:absolute;color:#ffd23f;font-weight:700}
      #hud .best{position:absolute;color:#c8c4ff}
      #hud .powers{position:absolute;color:#3ee0ff;font-weight:700}
      #hud .prompt{position:absolute;transform:translate(-50%,-100%);text-align:center;font-weight:800;color:#ffd23f;
        background:#1a1150cc;border:2px solid #ffd23f55;border-radius:12px;padding:8px 14px;max-width:90vw}
      #hud .panel{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);text-align:center;background:#1a1150dd;
        border:3px solid #7b6cff;border-radius:16px;padding:18px 26px;max-width:92vw;box-shadow:0 8px 0 #0d0830}
      #hud .panel h1{margin:0 0 8px;font-size:clamp(30px,6vmin,56px);letter-spacing:2px;color:#ffd23f}
      #hud .panel p{margin:4px 0;font-size:clamp(14px,2.4vmin,20px);white-space:pre-line}
      #hud .popup{position:absolute;transform:translate(-50%,-50%);font-weight:800;font-size:clamp(18px,3.5vmin,30px);
        animation:popup 1.1s ease-out forwards}
      @keyframes popup{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}15%{opacity:1;transform:translate(-50%,-50%) scale(1.1)}
        100%{opacity:0;transform:translate(-50%,-150%) scale(1)}}
    `;
    document.head.appendChild(style);
    const hud = document.createElement("div");
    hud.id = "hud";
    hud.innerHTML = `<div class="score"></div><div class="coins"></div><div class="best"></div><div class="powers"></div>
      <div class="prompt" hidden></div><div class="panel" hidden><h1></h1><p></p></div>`;
    document.body.appendChild(hud);
    for (const k of ["score", "coins", "best", "powers", "prompt", "panel"]) this.hud[k] = hud.querySelector(`.${k}`)!;
    this.hud.root = hud;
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
    put(this.hud.best!, L.hud.x, L.hud.y + 64 * k, 15);
    put(this.hud.powers!, L.hud.x, L.hud.y + 86 * k, 15);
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
        "Run along the space station!",
        "",
        touch ? "Tap to start" : "Press any key or tap to start",
        "",
        touch ? "Swipe ← → lanes  ↑ jump  ↓ slide" : "← → lanes   ↑ jump   ↓ slide",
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
    this.state = "playing";
    this.newBest = false;
    this.runs++;
    this.setPanel("", "");
    console.info(`Run ${this.runs} started (seed ${seed}${wantTutorial ? ", tutorial" : ""})`);
  }

  private gameOver(): void {
    this.state = "dead";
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
        `Coins ${w.coins}   Near misses ${w.nearMisses}`,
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
    this.setPanel("PAUSED", this.controls.lastSource === "touch" ? "Tap to continue" : "Press any key or tap to continue");
  }

  private resume(): void {
    this.state = "playing";
    this.setPanel("", "");
    this.last = performance.now();
  }

  private onControl(e: ControlEvent): void {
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
      w.distance += dt * 5;
    }
    this.draw(dt, now / 1000);
    this.renderer.render(this.scene, this.camera);
  }

  private onEvent(e: GameEvent): void {
    switch (e.type) {
      case "nearMiss":
        this.popup(`Near miss +${e.points}`, "#7dffb0", 0.42);
        break;
      case "powerup":
        this.popup(e.kind === "shield" ? "Shield!" : "Magnet!", e.kind === "shield" ? "#3ee0ff" : "#ff8a8a", 0.3);
        break;
      case "shieldUsed":
        this.popup("Shield saved you!", "#3ee0ff", 0.3);
        this.shake = 0.25;
        break;
      case "hit":
        this.shake = 0.35;
        break;
      case "jump":
        this.squash = 1;
        break;
    }
  }

  // ---------- drawing

  private clearObjects(): void {
    for (const [, v] of this.live) this.release(v.kind, v.obj);
    this.live.clear();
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
    // Track scrolls by moving its textures and pylons.
    const tiles = w.distance / LANE;
    this.track.floorTex.offset.y = tiles % 1;
    this.track.railTex.offset.x = -(w.distance % 1);
    const m = new THREE.Matrix4();
    const gap = this.track.pylonGap;
    const n = this.track.pylons.count / 2;
    for (let i = 0; i < n; i++) {
      const z = -(i * gap - (w.distance % gap)) + 4;
      m.makeTranslation(-2.15, 1.1, z);
      this.track.pylons.setMatrixAt(i * 2, m);
      m.makeTranslation(2.15, 1.1, z);
      this.track.pylons.setMatrixAt(i * 2 + 1, m);
    }
    this.track.pylons.instanceMatrix.needsUpdate = true;

    // Stars drift towards you; planets turn slowly.
    const speed = this.state === "playing" ? w.speed : 4;
    this.stars.position.z = (this.stars.position.z + speed * dt * 0.15) % 40;
    for (const p of this.planets) p.rotation.y += dt * 0.05;

    // Objects on the track.
    const seen = new Set<number>();
    for (const o of w.objs) {
      if (o.gone || o.z > Z_FAR + 2) continue;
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

    this.drawHero(dt, t);

    // Light screen shake.
    this.shake = Math.max(0, this.shake - dt);
    const s = this.shake * 0.25;
    this.camera.position.set(this.camBase.x + (Math.random() - 0.5) * s, this.camBase.y + (Math.random() - 0.5) * s, this.camBase.z);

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
