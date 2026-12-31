// The 3D game: screens (title, countdown, play, pause, game over), the HUD, head controls, and drawing with Three.js.
// Game rules live in ../game/world.ts; this file only shows them.

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import "@fontsource/orbitron/700.css";
import "@fontsource/orbitron/900.css";
import { World, Z_FAR, JUMP_HEIGHT, type Obj, type ObjKind, type GameEvent, type Gate } from "../game/world";
import { Tutorial, type InputSource } from "../game/tutorial";
import { Controls, type ControlEvent } from "../game/input";
import type { Layout } from "../game/layout";
import { fitCamera } from "./camera";
import {
  LANE, SHIP_Y, SHIP_JUMP_Y, SHIP_SLIDE_Y, makeShip, makeObjectFactory, makeTrack, makeGateFactory, configureGate, setGateGlow,
  applyZone, Sparks, SpeedLines, MOVE_COLOR, type Ship, type Track, type GateModel,
} from "./models";
import { makeZones, ZONE_LENGTH, type Zone } from "./zones";
import { Audio } from "./audio";
import { HeadControl, STORE_USE_HEAD } from "./head";
import { addReportInfo } from "../ui/errors";

type State = "title" | "countdown" | "playing" | "paused" | "dead";
type PauseReason = "face" | "away" | "manual";

const STORE_BEST = "nodrunner.best";
const STORE_TUTORIAL = "nodrunner.tutorialDone";
const REDUCED_MOTION = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TRACK_LEN = Z_FAR + 19;
const COUNTDOWN = 3;
const BREAK_EVERY = 6; // runs between break reminders
const HEAD_RESTART_DELAY = 1500; // ms after a crash before a head nod can restart (no accidental restarts)

export class Game {
  state: State = "title";
  world: World;
  tutorial: Tutorial | null = null;
  controls: Controls;
  head: HeadControl;
  layout!: Layout;
  best = 0;
  runs = 0;
  fps = 0;
  newBest = false;
  quality: "high" | "medium" | "low" = "high";
  pauseReason: PauseReason = "manual";

  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera();
  private camBase = new THREE.Vector3();
  private camX = 0;
  private ship: Ship;
  private track: Track;
  private make: (k: ObjKind) => THREE.Object3D;
  private pools = new Map<ObjKind, THREE.Object3D[]>();
  private live = new Map<number, { kind: ObjKind; obj: THREE.Object3D }>();
  private makeGate: () => GateModel;
  private gatePool: GateModel[] = [];
  private gates = new Map<number, GateModel>();
  private sparks = new Sparks();
  private speedLines = new SpeedLines();
  private zones: Zone[];
  private zoneIndex = -1;
  audio = new Audio();
  private deadAt = 0;
  private countdownLeft = 0;
  private last = performance.now();
  private frames = 0;
  private fpsStart = performance.now();
  private slowSeconds = 0;
  private jolt = 0; // a small, smooth camera bump (near miss, crash); never a violent shake
  private joltDir = 1;
  private baseFov = 60;
  private edgeGlow = 0;
  private bank = 0;
  private trailT = 0;
  private trailColor = new THREE.Color(0x6ff7ff).multiplyScalar(1.6);
  private params = new URLSearchParams(location.search);
  private hud: Record<string, HTMLElement> = {};

  constructor(private container: HTMLElement) {
    this.best = Number(localStorage.getItem(STORE_BEST) ?? 0) || 0;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x000000);
    this.scene.fog = new THREE.Fog(0x000000, Z_FAR * 0.45, Z_FAR + 2);
    this.scene.add(new THREE.HemisphereLight(0xc8d0ff, 0x302050, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 5, 6);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xff6ad5, 1.2);
    rim.position.set(-3, 2, -4);
    this.scene.add(rim);

    // Glow: bright neon (colours above white) blooms softly.
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.55, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    if (this.params.get("quality") === "low") this.setQuality("low");

    this.track = makeTrack(TRACK_LEN);
    this.scene.add(this.track.group);
    this.ship = makeShip();
    this.scene.add(this.ship.root, this.ship.shadow);
    this.make = makeObjectFactory();
    this.makeGate = makeGateFactory();
    this.zones = makeZones();
    this.setZone(0, false);
    this.scene.add(this.sparks.mesh, this.speedLines.mesh);

    this.buildHud();
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "m" || e.key === "M") {
        e.stopImmediatePropagation();
        this.toggleMute();
      }
    });
    this.controls = new Controls(container);
    this.controls.on((e) => this.onControl(e));

    // Head controls: moves go through the same path as keys; face lost pauses; face back counts down and resumes.
    this.head = new HeadControl(document.body);
    this.head.onGesture = (g) => this.controls.emit({ action: g, source: "head" });
    this.head.onFaceLost = () => {
      if (this.state === "playing" || this.state === "countdown") this.pause("face");
    };
    this.head.onFaceBack = () => this.maybeAutoResume();
    this.head.onStatus = () => this.refreshPanel();

    document.addEventListener("visibilitychange", () => (document.hidden ? this.pause("away") : this.maybeAutoResume()));
    addEventListener("blur", () => this.pause("away"));
    addEventListener("focus", () => this.maybeAutoResume());
    addEventListener("resize", () => this.resize());
    this.resize();

    addReportInfo(() => ({ game: { state: this.state, quality: this.quality, fps: Math.round(this.fps), runs: this.runs, best: this.best } }));

    this.world = this.titleWorld();
    this.showTitle();
    if (this.params.get("head") === "1" || (localStorage.getItem(STORE_USE_HEAD) && this.params.get("head") !== "0")) void this.head.start();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------- HUD (HTML on top of the 3D view)

  private buildHud(): void {
    const style = document.createElement("style");
    style.textContent = `
      #hud{position:fixed;inset:0;pointer-events:none;font-family:Orbitron,system-ui,sans-serif;color:#fff;user-select:none;
        text-shadow:0 0 8px #ff3fd6aa,0 0 2px #000}
      #hud .score{position:absolute;font-weight:900;letter-spacing:2px}
      #hud .coins{position:absolute;color:#ffe066;font-weight:700;text-shadow:0 0 10px #ffb800aa}
      #hud .combo{position:absolute;color:#6ff7ff;font-weight:700;text-shadow:0 0 10px #29c8ffcc}
      #hud .best{position:absolute;color:#ffffffaa;font-weight:700}
      #hud .powers{position:absolute;color:#6ff7ff;font-weight:700}
      #hud .mute{position:absolute;pointer-events:auto;cursor:pointer;background:#ffffff14;color:#fff;border:1px solid #ffffff44;
        border-radius:999px;font:700 12px Orbitron,system-ui,sans-serif;padding:4px 10px}
      #hud .prompt{position:absolute;transform:translate(-50%,-100%);text-align:center;font-weight:700;color:#fff;
        background:#0a0620aa;border:1px solid #ff3fd666;border-radius:999px;padding:8px 18px;max-width:90vw;box-shadow:0 0 18px #ff3fd644}
      #hud .panel{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);text-align:center;
        background:linear-gradient(160deg,#1a0c40e6,#0a0620e6);border:2px solid #ff3fd6;border-radius:22px;padding:22px 30px;
        max-width:92vw;box-shadow:0 0 30px #ff3fd666,inset 0 0 30px #29c8ff22}
      #hud .panel h1{margin:0 0 10px;font-size:clamp(26px,6vmin,58px);font-weight:900;letter-spacing:4px;
        background:linear-gradient(90deg,#6ff7ff,#ff4fd8,#ffd23f);-webkit-background-clip:text;background-clip:text;color:transparent;
        text-shadow:none;filter:drop-shadow(0 0 12px #ff3fd688)}
      #hud .panel p{margin:4px 0;font-family:system-ui,sans-serif;font-size:clamp(14px,2.3vmin,19px);white-space:pre-line;text-shadow:none;color:#e8e4ff}
      #hud .panel .btns{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px}
      #hud .panel button{pointer-events:auto;cursor:pointer;font:700 clamp(13px,2vmin,16px) Orbitron,system-ui,sans-serif;color:#fff;
        border-radius:999px;padding:10px 18px;border:2px solid #6ff7ff;background:#29c8ff22;box-shadow:0 0 14px #29c8ff55}
      #hud .panel button.primary{border-color:#ff4fd8;background:linear-gradient(90deg,#ff3fa4,#a855f7);box-shadow:0 0 18px #ff3fd688}
      #hud .panel button[hidden]{display:none}
      #hud .count{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);font-weight:900;font-size:clamp(60px,18vmin,160px);
        color:#fff;text-shadow:0 0 24px #ff3fd6,0 0 50px #29c8ff}
      #edgeglow{position:fixed;inset:0;pointer-events:none;opacity:0;will-change:opacity}
      #hud .popup{position:absolute;transform:translate(-50%,-50%);font-weight:900;font-size:clamp(16px,3.4vmin,30px);
        animation:popup 1.1s ease-out forwards;white-space:nowrap}
      @keyframes popup{0%{opacity:0;transform:translate(-50%,-30%) scale(.7)}15%{opacity:1;transform:translate(-50%,-50%) scale(1.1)}
        100%{opacity:0;transform:translate(-50%,-150%) scale(1)}}
    `;
    document.head.appendChild(style);
    const hud = document.createElement("div");
    hud.id = "hud";
    hud.innerHTML = `<div class="score"></div><div class="coins"></div><div class="combo"></div><div class="best"></div><div class="powers"></div>
      <button class="mute" title="Sound on/off (M)"></button>
      <div class="prompt" hidden></div><div class="count" hidden></div>
      <div class="panel" hidden><h1></h1><p></p><div class="btns">
        <button class="primary" data-act="head">🙂 Play with your head</button>
        <button data-act="keys">⌨ Keyboard / touch</button>
        <button data-act="recal" hidden>⟲ Redo head setup</button>
      </div></div>`;
    document.body.appendChild(hud);
    for (const k of ["score", "coins", "combo", "best", "powers", "prompt", "panel", "mute", "count"]) this.hud[k] = hud.querySelector(`.${k}`)!;
    this.hud.root = hud;
    this.hud.btnHead = hud.querySelector('[data-act="head"]')!;
    this.hud.btnKeys = hud.querySelector('[data-act="keys"]')!;
    this.hud.btnRecal = hud.querySelector('[data-act="recal"]')!;
    const glow = document.createElement("div");
    glow.id = "edgeglow";
    document.body.appendChild(glow);
    this.hud.glow = glow;
    const stop = (el: HTMLElement, fn: () => void) => {
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("pointerup", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        fn();
      });
    };
    stop(this.hud.mute!, () => this.toggleMute());
    stop(this.hud.btnHead!, () => {
      this.audio.unlock();
      if (this.head.active) this.head.stop();
      else void this.head.start();
    });
    stop(this.hud.btnKeys!, () => {
      this.audio.unlock();
      if (this.state === "title" || this.state === "dead") this.startRun({ tutorial: this.state === "title" ? undefined : false });
    });
    stop(this.hud.btnRecal!, () => {
      this.head.detector.recalibrate();
      this.head.wizard.start();
    });
    this.updateMuteButton();
  }

  private toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.updateMuteButton();
  }

  private updateMuteButton(): void {
    this.hud.mute!.textContent = this.audio.muted ? "🔇 SOUND OFF" : "🔊 SOUND ON";
  }

  private setPanel(title: string, text: string, buttons = false): void {
    const p = this.hud.panel!;
    p.hidden = !title;
    p.querySelector("h1")!.textContent = title;
    p.querySelector("p")!.textContent = text;
    (p.querySelector(".btns") as HTMLElement).hidden = !buttons;
    this.hud.btnHead!.textContent = this.head.active ? "🙂 Head controls ON (turn off)" : "🙂 Play with your head";
    this.hud.btnHead!.classList.toggle("primary", !this.head.active);
    this.hud.btnKeys!.textContent = this.state === "dead" ? "▶ Play again" : this.head.active ? "▶ Start now" : "⌨ Keyboard / touch";
    this.hud.btnKeys!.classList.toggle("primary", this.head.active);
    this.hud.btnRecal!.hidden = !(this.head.status === "ready");
  }

  private popup(text: string, color: string, yFrac = 0.55): void {
    const el = document.createElement("div");
    el.className = "popup";
    el.textContent = text;
    el.style.color = color;
    el.style.textShadow = `0 0 14px ${color}`;
    el.style.left = "50%";
    el.style.top = `${this.layout.horizonY + (this.layout.groundY - this.layout.horizonY) * yFrac}px`;
    this.hud.root!.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }

  private resize(): void {
    const W = innerWidth;
    const H = innerHeight;
    this.renderer.setSize(W, H);
    this.composer.setSize(W, H);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.bloom.resolution.set(W / 2, H / 2);
    const fit = fitCamera(this.camera, W, H);
    this.camBase.copy(this.camera.position);
    this.baseFov = this.camera.fov;
    this.layout = fit.layout;
    const L = this.layout;
    const k = Math.max(0.8, Math.min(1.6, Math.min(W, H) / 600));
    const put = (el: HTMLElement, x: number, y: number, size: number) =>
      Object.assign(el.style, { left: `${x}px`, top: `${y}px`, fontSize: `${Math.round(size * k)}px` });
    put(this.hud.score!, L.hud.x, L.hud.y, 30);
    put(this.hud.coins!, L.hud.x, L.hud.y + 40 * k, 17);
    put(this.hud.combo!, L.hud.x, L.hud.y + 64 * k, 14);
    put(this.hud.best!, L.hud.x, L.hud.y + 86 * k, 12);
    put(this.hud.powers!, L.hud.x, L.hud.y + 104 * k, 12);
    Object.assign(this.hud.mute!.style, { left: `${L.hud.x}px`, top: `${L.hud.y + 124 * k}px` });
    put(this.hud.prompt!, L.prompt.x, L.prompt.y, 16);
    this.hud.prompt!.style.maxWidth = `${L.prompt.maxW}px`;
    this.head?.setRects(L.cam, L.camSmall);
  }

  /** Where the webcam window goes: the reserved top-right corner. */
  get camRects() {
    return { normal: this.layout.cam, small: this.layout.camSmall };
  }

  private setQuality(q: "high" | "medium" | "low"): void {
    this.quality = q;
    this.bloom.enabled = q === "high";
    this.renderer.setPixelRatio(q === "low" ? Math.min(devicePixelRatio, 0.75) : Math.min(devicePixelRatio, q === "high" ? 1.5 : 1));
    if (this.layout) this.resize();
    console.info(`Graphics quality: ${q}`);
  }

  // ---------- states

  private inputHint(): string {
    if (this.head.status === "ready") return "Nod UP to start  (or press any key)";
    return this.controls.lastSource === "touch" ? "Tap to start" : "Press any key to start";
  }

  private refreshPanel(): void {
    if (this.state === "title") this.showTitle();
    else if (this.state === "dead") this.showGameOver();
    else if (this.state === "paused") this.showPaused();
  }

  private showTitle(): void {
    const h = this.head;
    if (h.status === "calibrating") return this.setPanel("", ""); // the setup guide is on screen
    const headLine =
      h.status === "loading" ? h.message
      : h.status === "error" ? `⚠ ${h.message}`
      : h.status === "ready" ? "Head controls on: tilt ← →, nod up to jump, nod down to slide"
      : "Steer with your head: tilt left or right, nod up or down.";
    this.setPanel(
      "NOD RUNNER",
      ["Fly through the gaps. Don't hit the walls!", "", headLine, "", this.inputHint(), this.head.active ? "" : "Keys: ← → move   ↑ jump   ↓ slide   M sound"]
        .filter((l, i, a) => l || (i > 0 && a[i - 1])).join("\n"),
      true,
    );
  }

  startRun(opts: { tutorial?: boolean; seed?: number; countdown?: boolean } = {}): void {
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
    this.newBest = false;
    this.runs++;
    this.setPanel("", "");
    console.info(`Run ${this.runs} started (seed ${seed}${wantTutorial ? ", tutorial" : ""})`);
    if (opts.countdown) this.startCountdown();
    else {
      this.state = "playing";
      this.audio.startMusic();
    }
  }

  private startCountdown(): void {
    this.state = "countdown";
    this.countdownLeft = COUNTDOWN;
    this.setPanel("", "");
    this.audio.stopMusic();
  }

  private gameOver(): void {
    this.state = "dead";
    this.deadAt = performance.now();
    this.audio.stopMusic();
    const score = this.world.score;
    this.lastPrevBest = this.best;
    if (score > this.best) {
      this.best = score;
      this.newBest = true;
      localStorage.setItem(STORE_BEST, String(score));
    }
    this.showGameOver();
  }

  private lastPrevBest = 0;

  private showGameOver(): void {
    const w = this.world;
    const score = w.score;
    const again = this.head.status === "ready" ? "Nod UP to fly again  (or press any key)" : this.controls.lastSource === "touch" ? "Tap or swipe to play again" : "Press any key to play again";
    this.setPanel(
      this.newBest ? "NEW BEST!" : "CRASHED!",
      [
        `Score ${score}`,
        `Gems ${w.coins}   Best combo ${w.bestCombo}   Near misses ${w.nearMisses}`,
        this.newBest ? "" : `Best ${this.lastPrevBest}  (only ${this.lastPrevBest - score} short!)`,
        this.runs % BREAK_EVERY === 0 ? "\nYou've played a while. Rest your neck and eyes for a minute? 🙂" : "",
        "",
        again,
      ].filter((l) => l !== "" || true).join("\n").replace(/\n{3,}/g, "\n\n"),
      true,
    );
  }

  private showPaused(): void {
    const why =
      this.pauseReason === "face" ? "Can't see your face. Come back into view and it carries on by itself."
      : this.head.active ? "Look at the screen and it carries on by itself, or press any key."
      : this.controls.lastSource === "touch" ? "Tap to continue" : "Press any key to continue";
    this.setPanel("PAUSED", why);
  }

  pause(reason: PauseReason = "manual"): void {
    if (this.state !== "playing" && this.state !== "countdown") return;
    this.state = "paused";
    this.pauseReason = reason;
    this.audio.stopMusic();
    this.hud.count!.hidden = true;
    this.showPaused();
  }

  /** With head controls on, carry on automatically once the face is visible and the page is in front. */
  private maybeAutoResume(): void {
    if (this.state !== "paused" || !this.head.active || this.head.status !== "ready") return;
    if (document.hidden || !document.hasFocus() || !this.head.faceVisible) return;
    this.startCountdown();
  }

  private onControl(e: ControlEvent): void {
    this.audio.unlock();
    const fromHead = e.source === "head";
    if (this.head.wizard.open) return;
    switch (this.state) {
      case "title":
        // Hands-free start: only a nod up counts, then a 3-2-1 countdown (so it can't start by accident).
        if (fromHead) {
          if (e.action === "jump") this.startRun({ countdown: true });
        } else this.startRun();
        return;
      case "paused":
        if (!fromHead) this.startCountdown();
        return;
      case "dead": {
        const since = performance.now() - this.deadAt;
        if (fromHead) {
          if (e.action === "jump" && since > HEAD_RESTART_DELAY) this.startRun({ tutorial: false, countdown: true });
        } else if (since > 450) this.startRun({ tutorial: false });
        return;
      }
      case "playing":
        if (e.action !== "tap") this.world.act(e.action);
        return;
      case "countdown":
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
      this.adaptQuality();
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
      w.distance = (w.distance + dt * 6) % 60;
    } else if (this.state === "countdown") {
      const before = Math.ceil(this.countdownLeft);
      this.countdownLeft -= dt;
      const n = Math.ceil(this.countdownLeft);
      if (n !== before && n > 0) this.audio.tick(false);
      if (this.countdownLeft <= 0) {
        this.state = "playing";
        this.audio.tick(true);
        this.audio.startMusic();
        this.last = performance.now();
      }
    }
    const c = this.hud.count!;
    const showCount = this.state === "countdown";
    c.hidden = !showCount;
    if (showCount) {
      const txt = this.countdownLeft > 0 ? String(Math.ceil(this.countdownLeft)) : "GO!";
      if (c.textContent !== txt) c.textContent = txt;
    }
    this.draw(dt, now / 1000);
    if (this.bloom.enabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  /** If drawing is slow, step down: no glow, then fewer pixels. */
  private adaptQuality(): void {
    if (document.hidden) return;
    this.slowSeconds = this.fps < 42 ? this.slowSeconds + 1 : 0;
    if (this.slowSeconds >= 2) {
      this.slowSeconds = 0;
      if (this.quality === "high") this.setQuality("medium");
      else if (this.quality === "medium" && this.fps < 30) this.setQuality("low");
    }
  }

  private onEvent(e: GameEvent): void {
    const a = this.audio;
    switch (e.type) {
      case "cleared": {
        const g = this.gates.get(e.row);
        if (g) {
          g.glowT = 0;
          g.combo = e.combo;
          const n = REDUCED_MOTION ? 8 : 14 + Math.min(e.combo, 20) * 2;
          this.sparks.burst(g.opening.x, g.opening.y0, g.opening.y1, -0.3, g.color, n);
        }
        const color = e.how === "jump" ? MOVE_COLOR.high : e.how === "slide" ? MOVE_COLOR.low : MOVE_COLOR.gap;
        const hex = `#${color.toString(16).padStart(6, "0")}`;
        this.edgeGlow = Math.min(0.9, 0.5 + e.combo * 0.025);
        // Painted once per pass (bigger with combos); each frame only fades its opacity, which is cheap.
        const inner = Math.max(30, 62 - Math.min(e.combo, 20));
        this.hud.glow!.style.background = `radial-gradient(ellipse at center, transparent ${inner}%, ${hex}88 88%, ${hex} 100%)`;
        a.pass(e.combo);
        if (e.combo >= 5 && e.combo % 5 === 0) this.popup(`COMBO ${e.combo}!  x${this.world.multiplier}`, "#6ff7ff", 0.25);
        break;
      }
      case "nearMiss":
        this.popup(`NEAR MISS +${e.points}`, "#7dffb0", 0.42);
        this.jolt = 0.7;
        this.joltDir = Math.random() < 0.5 ? -1 : 1;
        a.nearMiss();
        break;
      case "coin":
        a.coin();
        break;
      case "powerup":
        this.popup(e.kind === "shield" ? "SHIELD!" : "MAGNET!", e.kind === "shield" ? "#6ff7ff" : "#ff8a8a", 0.3);
        a.powerup();
        break;
      case "shieldUsed":
        this.popup("SHIELD SAVED YOU!", "#6ff7ff", 0.3);
        this.jolt = 1;
        a.shieldUsed();
        break;
      case "hit":
        this.jolt = 1;
        if (!this.world.shield) a.crash();
        break;
      case "jump":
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

  /** Scenery behind the title: a few gates drifting past. */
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
    this.speedLines.setColor(z.lines);
    this.trailColor.setHex(z.accentB).multiplyScalar(1.6);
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
    // The tunnel scrolls: grid textures slide towards you and rings move past.
    const [floorMat, wallMat, ceilMat] = tr.gridMats as [THREE.MeshLambertMaterial, THREE.MeshLambertMaterial, THREE.MeshLambertMaterial];
    floorMat.emissiveMap!.offset.y = (w.distance / 1.6) % 1;
    wallMat.emissiveMap!.offset.x = -((w.distance / 1.6) % 1);
    ceilMat.emissiveMap!.offset.y = -((w.distance / 1.6) % 1);
    const m = new THREE.Matrix4();
    for (let i = 0; i < tr.rings.count; i++) {
      m.makeTranslation(0, 0, -(i * tr.ringGap - (w.distance % tr.ringGap)) + 9);
      tr.rings.setMatrixAt(i, m);
    }
    tr.rings.instanceMatrix.needsUpdate = true;

    if (this.state === "playing") this.setZone(Math.floor(w.distance / ZONE_LENGTH) % this.zones.length, true);

    // Gates.
    const seenGates = new Set<number>();
    for (const gate of w.gates) {
      const z = w.gateZ(gate);
      if (z > Z_FAR + 2 || z < -8) continue;
      seenGates.add(gate.row);
      const g = this.gateFor(gate);
      g.group.position.z = -z;
      g.arrow.position.y += Math.sin(t * 6) * 0.002; // tiny bob so the arrow catches the eye
      if (g.glowT >= 0) {
        g.glowT += dt;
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
      if (o.kind === "wall" || o.kind === "barrier" || o.kind === "beam") continue; // drawn as part of a gate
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

    const playing = this.state === "playing";
    const intensity = playing ? Math.max(0, Math.min(1, (w.speed - 9) / 15)) : 0;
    this.audio.intensity = intensity;
    const lines = playing ? Math.max(0, Math.min(1, (w.speed - 11) / 10)) : 0;
    this.speedLines.update(dt, playing ? w.speed : 0, REDUCED_MOTION ? lines * 0.4 : lines);

    this.drawShip(dt, t);
    this.sparks.update(dt);

    // Camera: follows your lane, widens a little with speed; a near miss or crash gives one small, smooth bump.
    this.jolt = Math.max(0, this.jolt - dt * 3.5);
    const bump = Math.sin(this.jolt * Math.PI) * (REDUCED_MOTION ? 0.02 : 0.06);
    const targetX = this.state === "title" ? 0 : w.laneX * LANE * 0.9;
    this.camX += (targetX - this.camX) * Math.min(1, dt * 9);
    this.camera.position.set(this.camBase.x + this.camX + bump * this.joltDir, this.camBase.y - bump * 0.5, this.camBase.z);
    this.camera.rotation.z = -(targetX - this.camX) * 0.06;
    const fov = this.baseFov + intensity * 7 + bump * 25;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.edgeGlow = Math.max(0, this.edgeGlow - dt * 1.6);
    const op = ((REDUCED_MOTION ? 0.5 : 1) * this.edgeGlow).toFixed(2);
    if (this.hud.glow!.style.opacity !== op) this.hud.glow!.style.opacity = op;

    this.drawHud();
  }

  private placeObj(o: Obj, obj: THREE.Object3D, t: number): void {
    const x = (o.x ?? o.lane) * LANE;
    // Rules put gems at 0.4 (ground) to 1.5 (top of a jump arc); drawn around the ship's flying heights.
    const y = SHIP_Y + ((o.y - 0.4) / (JUMP_HEIGHT * 0.9)) * (SHIP_JUMP_Y - SHIP_Y);
    obj.position.set(x, y, -o.z);
    if (o.kind === "coin") obj.rotation.y = t * 3 + o.id * 0.5;
    if (o.kind === "shield" || o.kind === "magnet") {
      obj.position.y = SHIP_Y + Math.sin(t * 3 + o.id) * 0.08;
      obj.rotation.y = t * 1.5;
    }
  }

  private drawShip(dt: number, t: number): void {
    const w = this.world;
    const s = this.ship;
    const visible = this.state !== "title";
    s.root.visible = s.shadow.visible = visible;
    if (!visible) return;
    const x = w.laneX * LANE;
    // Flying height: cruise, up through a high gap on a jump, down low under a slide.
    const jumpK = w.jumpHeight / JUMP_HEIGHT;
    let y = SHIP_Y + jumpK * (SHIP_JUMP_Y - SHIP_Y);
    if (w.sliding) y = SHIP_SLIDE_Y;
    const ease = Math.min(1, dt * 18);
    const prevY = s.root.position.y || SHIP_Y;
    const yy = w.sliding || w.jumpT >= 0 ? y : prevY + (y - prevY) * ease;
    const hover = this.state === "playing" ? Math.sin(t * 5) * 0.025 : 0;
    s.root.position.set(x, yy + hover, 0);
    s.shadow.position.set(x, 0.01, 0);
    const sh = 1 - Math.min(0.5, (yy - SHIP_SLIDE_Y) / 3);
    s.shadow.scale.set(sh, sh, 1);

    // Bank into lane changes, pitch up on a jump, flatten on a slide.
    const targetBank = (w.lane - w.laneX) * -0.9;
    this.bank += (targetBank - this.bank) * Math.min(1, dt * 14);
    s.body.rotation.z = this.bank;
    s.body.rotation.x = w.jumpT >= 0 ? (jumpK > 0 && w.jumpT < 0.3 ? 0.25 : -0.12) : 0;
    s.body.scale.set(w.sliding ? 0.98 : 0.85, w.sliding ? 0.64 : 0.85, 0.85);

    // Engine flames stretch with speed and flicker gently; a glowing trail streams out behind.
    const playing = this.state === "playing" || this.state === "countdown";
    const fl = (playing ? 0.8 + w.speed / 24 : 0.5) * (0.9 + Math.sin(t * 40) * 0.08);
    for (const f of s.flames) f.scale.set(1, 1, fl);
    if (this.state === "playing" && !REDUCED_MOTION) {
      this.trailT += dt;
      while (this.trailT > 0.016) {
        this.trailT -= 0.016;
        for (const e of s.engines) this.sparks.trail(x + e.x * 0.85, yy + e.y, e.z * 0.85, this.trailColor, w.speed);
      }
    }
    s.bubble.visible = w.shield;
    s.bubble.rotation.y = t;
    s.magnetRing.visible = w.magnetLeft > 0;
    s.magnetRing.rotation.z = t * 3;
  }

  private drawHud(): void {
    const w = this.world;
    const playing = this.state !== "title";
    this.hud.score!.textContent = playing ? String(w.score) : "";
    this.hud.coins!.textContent = playing ? `◆ ${w.coins}` : "";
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
