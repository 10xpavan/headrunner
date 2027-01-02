// The 3D game: screens (title, countdown, play, pause, game over), the HUD, head controls, and drawing with Three.js.
// Game rules live in ../game/world.ts; this file only shows them.

import { StatsReporter } from "./stats";
import type { Controls as StatControls, End } from "../game/stats";
import { BOOSTERS, loadBoosters, payFor, priceToday, type BoosterId, type BoosterState } from "../game/boosters";
import { GhostRecorder, GhostPlayer, decodeGhost, type GhostData } from "../game/ghost";
import { loadRank, addPoints, pointsToNext, runPoints, rewardFor, rewardText, type RankState, type Reward } from "../game/rank";
import { loadReveal, revealKey, shown, isNew, markSeen, newlyShown, type Feature, type RevealState } from "../game/reveal";
import { Online } from "./online";
import { dailySeed, dayKey } from "../game/online";
import { MIX_EVERY } from "./music";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import "@fontsource/orbitron/700.css";
import "@fontsource/orbitron/900.css";
import { World, Z_FAR, JUMP_HEIGHT, DRONE_TIME, type Obj, type ObjKind, type GameEvent, type Gate } from "../game/world";
import { Tutorial, type Coach, type InputSource } from "../game/tutorial";
import { Controls, type ControlEvent } from "../game/input";
import type { Layout } from "../game/layout";
import { fitCamera } from "./camera";
import {
  LANE, SHIP_Y, SHIP_JUMP_Y, SHIP_SLIDE_Y, makeShip, makeGhostShip, makeObjectFactory, makeTrack, makeGateFactory, configureGate, setGateGlow,
  applyZone, Sparks, SpeedLines, MOVE_COLOR, type Ship, type Track, type GateModel,
} from "./models";
import { makeZones, ZONE_LENGTH, type Zone } from "./zones";
import { Audio } from "./audio";
import { HeadControl, STORE_USE_HEAD, prefetchHeadTracker } from "./head";
import { addReportInfo } from "../ui/errors";
import { MissionTracker, loadMissions, emptyRun, missionText, type Mission, type RunStats } from "../game/missions";
import { loadShop, buyOrEquip, claimDailyBonus, item, ITEMS, type ShopState, type ItemType } from "../game/shop";
import { paintShip, frameGeometry } from "./models";

type State = "title" | "countdown" | "playing" | "paused" | "dead";
type PauseReason = "face" | "away" | "manual";

const STORE_BEST = "nodrunner.best";
const STORE_TUTORIAL = "nodrunner.tutorialDone";
const STORE_SHOP = "nodrunner.shop";
const STORE_MISSIONS = "nodrunner.missions";
const STORE_BEST_DIST = "nodrunner.bestDistance";
const STORE_RANK = "nodrunner.rank";
const STORE_DAILY_GHOST = "nodrunner.dailyGhost";
const STORE_BOOSTERS = "nodrunner.boosters";
const GHOST_AHEAD = 1.6; // the ghost flies just in front of you so it's never hidden behind your ship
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
  shop: ShopState = loadShop(localStorage.getItem(STORE_SHOP));
  missions = new MissionTracker(loadMissions(localStorage.getItem(STORE_MISSIONS)));
  /** Pilot rank: points every run, a reward at each rank. */
  rank: RankState = loadRank(localStorage.getItem(STORE_RANK));
  private lastRunPoints = 0;
  /** Pre-run booster: the one picked for the next run (unlocked at pilot rank 4). */
  booster: BoosterId | null = null;
  boosters: BoosterState = loadBoosters(localStorage.getItem(STORE_BOOSTERS));
  /** Ghost race: this run's moves are recorded; a friend's (or your best daily) ghost may fly alongside. */
  private ghostRec = new GhostRecorder();
  ghost: GhostPlayer | null = null;
  private ghostName = "";
  ghostPassed = false;
  private ghostShip!: { root: THREE.Group; mat: THREE.MeshBasicMaterial };
  private race: { seed: number; ghost: GhostData; name: string; daily?: string } | null = null;
  private lastGhost = "";
  /** A friend's ghost from a shared link (?gs=course&g=moves&by=name). */
  private linkGhost: GhostData | null = null;
  run: RunStats = emptyRun();
  private runDone: Mission[] = []; // missions finished this run
  private missionCheckT = 0;
  private bestDist = Number(localStorage.getItem(STORE_BEST_DIST) ?? 0) || 0;
  private bestFlag!: THREE.Group;
  private bestPassed = false;
  private rainbow = false;
  hangarOpen = false;
  settingsOpen = false;
  readonly online = new Online();
  /** Anonymous run stats (see src/game3d/stats.ts). */
  readonly stats = new StatsReporter();
  private lastHit: End = "lane";
  /** Which menu features the player has unlocked by playing (Evolved UI). */
  reveal: RevealState = loadReveal(localStorage.getItem(revealKey), Number(localStorage.getItem("nodrunner.best") ?? 0));
  /** The day of the daily challenge being played, or null for a normal run. */
  dailyDay: string | null = null;
  private boardLine = "";
  private shareNote = "";

  /** A menu screen (hangar or leaderboard) is open over the game: game controls are ignored. */
  get overlayOpen(): boolean {
    return this.hangarOpen || this.online.open || this.settingsOpen;
  }

  constructor(private container: HTMLElement) {
    this.best = Number(localStorage.getItem(STORE_BEST) ?? 0) || 0;
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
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
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.45, 0.9) // soft: strong glow tired the owner's eyes on long runs;
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    // Phones start without the glow: it's the most costly effect, and the face tracker needs the power too.
    // It still steps down further by itself if the frame rate is low. ?quality=high|medium|low forces a level.
    const q = this.params.get("quality");
    if (q === "low" || q === "medium" || q === "high") this.setQuality(q);
    else if (matchMedia("(pointer: coarse)").matches) this.setQuality("medium");

    this.track = makeTrack(TRACK_LEN);
    this.scene.add(this.track.group);
    this.ship = makeShip();
    this.ghostShip = makeGhostShip();
    this.scene.add(this.ghostShip.root);
    this.linkGhost = decodeGhost(this.params.get("g"));
    this.applyLooks();
    this.bestFlag = this.makeBestFlag();
    this.scene.add(this.bestFlag);
    this.scene.add(this.ship.root, this.ship.shadow);
    this.make = makeObjectFactory();
    this.makeGate = makeGateFactory();
    this.zones = makeZones();
    this.setZone(0, false);
    this.scene.add(this.sparks.mesh, this.speedLines.mesh);

    this.buildHud();
    addEventListener("keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape" && this.settingsOpen) {
        e.stopImmediatePropagation();
        this.closeSettings();
        return;
      }
      if (e.key === "Escape" && this.hangarOpen) {
        e.stopImmediatePropagation();
        this.closeHangar();
        return;
      }
      if (e.key === "Escape" && this.online.open) {
        e.stopImmediatePropagation();
        this.online.hide();
        return;
      }
      if (e.key === "m" || e.key === "M") {
        e.stopImmediatePropagation();
        this.toggleMute();
      }
      if ((e.key === "p" || e.key === "P" || e.key === "Escape") && (this.state === "playing" || this.state === "countdown")) {
        e.stopImmediatePropagation();
        this.pause("manual");
      }
    });
    this.controls = new Controls(container);
    this.controls.on((e) => this.onControl(e));

    // Head controls: moves go through the same path as keys; face lost pauses; face back counts down and resumes.
    this.head = new HeadControl(document.body);
    this.head.onGesture = (g) => this.controls.emit({ action: g, source: "head" });
    this.head.onLane = (lane) => {
      if (!this.head.detector.settings.position) return; // only used by position control (off)
      this.controls.lastSource = "head";
      if (this.state === "playing" && !this.head.wizard.open) this.world.setLane(lane);
    };
    this.head.onFaceLost = () => {
      if (this.state === "playing") this.stats.faceLost();
      if (this.state === "playing" || this.state === "countdown") this.pause("face");
    };
    this.head.onFaceBack = () => this.maybeAutoResume();
    this.head.onStatus = () => {
      this.stats.cam = this.head.camera;
      this.stats.cal = this.head.calib;
      if (this.settingsOpen) this.renderSettings();
      this.refreshPanel();
    };

    document.addEventListener("visibilitychange", () => (document.hidden ? this.pause("away") : this.maybeAutoResume()));
    addEventListener("blur", () => this.pause("away"));
    addEventListener("focus", () => this.maybeAutoResume());
    addEventListener("resize", () => this.resize());
    this.resize();

    addReportInfo(() => ({ game: { state: this.state, quality: this.quality, fps: Math.round(this.fps), runs: this.runs, best: this.best } }));

    this.world = this.titleWorld();
    this.showTitle();
    if (this.params.get("head") === "1" || (localStorage.getItem(STORE_USE_HEAD) && this.params.get("head") !== "0")) void this.head.start();
    else prefetchHeadTracker();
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
      #hud .pausebtn[hidden]{display:none}
      #hud .mute,#hud .pausebtn,#hud .setbtn{position:absolute;pointer-events:auto;cursor:pointer;background:#ffffff14;color:#fff;border:1px solid #ffffff44;
        border-radius:999px;font:700 12px Orbitron,system-ui,sans-serif;padding:4px 10px}
      #hud .prompt{position:absolute;transform:translate(-50%,-100%);text-align:center;font-weight:700;color:#fff;
        background:#0a0620aa;border:1px solid #ff3fd666;border-radius:999px;padding:8px 18px;max-width:90vw;box-shadow:0 0 18px #ff3fd644}
      #hud .coach{position:absolute;transform:translateX(-50%);box-sizing:border-box;width:max-content;text-align:center;padding:10px 22px 12px;
        background:linear-gradient(160deg,#1a0c40ee,#0a0620ee);border:2px solid #6ff7ff;border-radius:20px;box-shadow:0 0 24px #29c8ff66;text-shadow:none}
      #hud .coach[hidden]{display:none}
      #hud .coach .ic{font:900 clamp(30px,7vmin,54px)/1 Orbitron,system-ui,sans-serif;color:#6ff7ff;text-shadow:0 0 14px #29c8ff}
      #hud .coach .tt{font:900 clamp(18px,4.4vmin,32px) Orbitron,system-ui,sans-serif;letter-spacing:2px;margin-top:4px;color:#fff}
      #hud .coach .hw{font:600 clamp(14px,2.8vmin,20px) system-ui,sans-serif;color:#e8e4ff;margin-top:2px}
      #hud .coach .hw:empty{display:none}
      #hud .coach .dots{display:flex;gap:6px;justify-content:center;margin-top:8px}
      #hud .coach .dots i{width:8px;height:8px;border-radius:50%;background:#ffffff33}
      #hud .coach .dots i.on{background:#6ff7ff;box-shadow:0 0 8px #29c8ff}
      #hud .coach.good{border-color:#7dffb0;box-shadow:0 0 24px #7dffb066}
      #hud .coach.good .ic,#hud .coach.done .ic{color:#7dffb0;text-shadow:0 0 14px #2bff9a}
      #hud .coach.retry{border-color:#ffd23f}
      #hud .coach.retry .ic{color:#ffd23f;text-shadow:none}
      #hud .coach.wait{border-color:#ff4fd8;box-shadow:0 0 30px #ff3fd688;animation:coachpulse 1.4s ease-in-out infinite}
      #hud .coach.wait .hw{color:#fff;font-weight:800}
      @keyframes coachpulse{0%,100%{transform:translateX(-50%) scale(1)}50%{transform:translateX(-50%) scale(1.05)}}
      #hud .coach .ic.act-left{display:inline-block;animation:actL 1.6s ease-in-out infinite}
      #hud .coach .ic.act-right{display:inline-block;animation:actR 1.6s ease-in-out infinite}
      #hud .coach .ic.act-jump{display:inline-block;animation:actU 1.2s ease-in-out infinite}
      #hud .coach .ic.act-slide{display:inline-block;animation:actD 1.2s ease-in-out infinite}
      @keyframes actL{0%,60%,100%{transform:rotate(0)}25%,40%{transform:rotate(-25deg)}}
      @keyframes actR{0%,60%,100%{transform:rotate(0)}25%,40%{transform:rotate(25deg)}}
      @keyframes actU{0%,50%,100%{transform:translateY(0)}20%{transform:translateY(-10px) rotateX(25deg)}}
      @keyframes actD{0%,50%,100%{transform:translateY(0)}20%{transform:translateY(10px) rotateX(-25deg)}}
      @media (prefers-reduced-motion:reduce){#hud .coach.wait,#hud .coach .ic[class*="act-"]{animation:none}}
      #hud.tut .score,#hud.tut .coins,#hud.tut .combo,#hud.tut .best,#hud.tut .powers{visibility:hidden}
      #hud .panel{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);text-align:center;
        background:linear-gradient(160deg,#1a0c40e6,#0a0620e6);border:2px solid #ff3fd6;border-radius:22px;padding:22px 30px;
        width:min(620px,92vw);box-sizing:border-box;max-height:92%;overflow-y:auto;overscroll-behavior:contain;
        box-shadow:0 0 30px #ff3fd666,inset 0 0 30px #29c8ff22}
      @media (max-width:520px){#hud .panel{padding:16px 14px;top:50%}}
      #hud .panel h1{margin:0 0 10px;font-size:clamp(26px,6vmin,58px);font-weight:900;letter-spacing:4px;
        background:linear-gradient(90deg,#6ff7ff,#ff4fd8,#ffd23f);-webkit-background-clip:text;background-clip:text;color:transparent;
        text-shadow:none;filter:drop-shadow(0 0 12px #ff3fd688)}
      #hud .panel p{margin:4px 0;font-family:system-ui,sans-serif;font-size:clamp(14px,2.3vmin,19px);white-space:pre-line;text-shadow:none;color:#e8e4ff}
      #hud .panel .btns{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px}
      #hud .panel button{pointer-events:auto;cursor:pointer;font:700 clamp(13px,2vmin,16px) Orbitron,system-ui,sans-serif;color:#fff;
        border-radius:999px;padding:10px 18px;border:2px solid #6ff7ff;background:#29c8ff22;box-shadow:0 0 14px #29c8ff55}
      #hud .panel button.primary{border-color:#ff4fd8;background:linear-gradient(90deg,#ff3fa4,#a855f7);box-shadow:0 0 18px #ff3fd688}
      #hud .panel button[hidden]{display:none}
      #hud .panel .big{font:900 clamp(44px,12vmin,96px) Orbitron,system-ui,sans-serif;line-height:1.05;color:#fff;text-shadow:0 0 18px #29c8ff,0 0 4px #000}
      #hud .panel .big:empty{display:none}
      #hud .panel .fine{margin-top:12px;font:11px system-ui,sans-serif;color:#aab;text-shadow:none;display:flex;flex-direction:column;gap:6px;align-items:center}
      #hud .panel .fine[hidden],#hud .panel .fine a[hidden]{display:none}
      #hud .panel .fine a{color:#9ff;cursor:pointer;pointer-events:auto;text-decoration:underline}
      #hud .audiobar{position:absolute;display:flex;gap:6px;align-items:center}
      #hud .audiobar button{position:static;pointer-events:auto;cursor:pointer;background:#ffffff14;color:#fff;border:1px solid #ffffff44;
        border-radius:999px;font:700 12px Orbitron,system-ui,sans-serif;padding:4px 10px}
      #hud .audiobar button[hidden]{display:none}
      #hud .rank{margin-bottom:10px;padding:8px 10px;border-radius:12px;background:#29c8ff14;border:1px solid #29c8ff55}
      #hud .rank .row{display:flex;justify-content:space-between;font:700 12px Orbitron,system-ui,sans-serif;color:#6ff7ff}
      #hud .rank .bar{height:7px;border-radius:4px;background:#ffffff1a;margin:5px 0 4px;overflow:hidden}
      #hud .rank .bar i{display:block;height:100%;background:linear-gradient(90deg,#29c8ff,#7dffb0);border-radius:4px}
      #hud .rank .next{font:12px system-ui,sans-serif;color:#cfe}
      #hud .rank .gain{color:#7dffb0}
      #hud .new{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;background:#ff3fa4;color:#fff;font:900 10px Orbitron,system-ui,sans-serif;letter-spacing:1px;vertical-align:middle;box-shadow:0 0 10px #ff3fa4}
      #hud .extras{margin:10px auto 0;display:flex;flex-wrap:wrap;gap:6px 8px;justify-content:center;max-width:520px}
      #hud .extras[hidden]{display:none}
      #hud .boosters{margin:10px auto 0;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;align-items:center;font:700 11px Orbitron,system-ui,sans-serif;color:#b8f7ff;letter-spacing:1px}
      #hud .boosters[hidden]{display:none}
      #hud .boosters button{pointer-events:auto;cursor:pointer;background:#29c8ff12;color:#dff;border:1px solid #29c8ff66;border-radius:999px;font:700 12px Orbitron,system-ui,sans-serif;padding:6px 11px}
      #hud .boosters button.on{background:linear-gradient(90deg,#29c8ff,#7dffb0);color:#04121c;border-color:transparent;box-shadow:0 0 14px #29c8ff88}
      #hud .boosters button small{opacity:.8;margin-left:4px}
      #hud .boosters .why{flex-basis:100%;font:12px system-ui,sans-serif;letter-spacing:0;color:#cfe}
      #hud .extras button{pointer-events:auto;cursor:pointer;background:#ffe06614;color:#ffe066;border:1px solid #ffe06688;border-radius:999px;font:700 12px Orbitron,system-ui,sans-serif;padding:6px 12px}
      #hud .extras button.hot{background:#ffe066;color:#1a0c40;box-shadow:0 0 14px #ffe06688}
      #hud .extras button[hidden]{display:none}
      #hud .extras small{flex-basis:100%;font:12px system-ui,sans-serif;color:#ffe9a8;text-shadow:none}
      #hud .extras small:empty{display:none}
      #boards{position:fixed;left:50%;top:5%;transform:translateX(-50%);width:min(560px,94vw);max-height:84vh;overflow:auto;z-index:20;
        font-family:Orbitron,system-ui,sans-serif;color:#fff;background:linear-gradient(160deg,#1a0c40f2,#0a0620f2);
        border:2px solid #ffe066;border-radius:22px;padding:18px 20px;box-shadow:0 0 30px #ffe06655}
      #boards[hidden]{display:none}
      #boards h2{margin:0;font-size:22px;letter-spacing:3px;color:#ffe066}
      #boards .top{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
      #boards button{cursor:pointer;font:700 12px Orbitron,system-ui,sans-serif;color:#fff;border-radius:999px;padding:7px 12px;background:#ffffff10;border:2px solid #ffffff44}
      #boards button.on{border-color:#ffe066;background:#ffe06633}
      #boards .nick{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:12px;font-size:12px}
      #boards .nick input{flex:1;min-width:120px;font:600 15px system-ui,sans-serif;padding:7px 10px;border-radius:10px;border:2px solid #ffffff44;background:#0006;color:#fff}
      #boards .nick small{flex-basis:100%;font:12px system-ui,sans-serif;color:#7dffb0}
      #boards .nick small:empty{display:none}
      #boards .tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px}
      #boards .rows{list-style:none;margin:0;padding:0}
      #boards .rows li{display:grid;grid-template-columns:34px 1fr auto 70px;gap:8px;align-items:center;padding:7px 8px;border-radius:10px;font-size:14px}
      #boards .rows li:nth-child(odd){background:#ffffff08}
      #boards .rows li.me{background:#ffe06633;outline:1px solid #ffe066}
      #boards .rows li b{color:#ffe066}
      #boards .rows li span{font-family:system-ui,sans-serif;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #boards .rows li em{font-style:normal;color:#6ff7ff}
      #boards .rows li small{color:#cfe;text-align:right;font:12px system-ui,sans-serif}
      #boards .rows li.msg{display:block;font:14px system-ui,sans-serif;color:#cfe;text-align:center;padding:16px}
      #boards .fine{font:11px system-ui,sans-serif;color:#aab;margin:12px 0 0;text-align:center}
      #hud .songs{margin:12px auto 0;display:flex;flex-wrap:wrap;gap:6px 10px;justify-content:center;align-items:center;max-width:460px}
      #hud .songs[hidden]{display:none}
      #hud .songs button{pointer-events:auto;cursor:pointer;background:#ffffff14;color:#fff;border:1px solid #ffffff55;border-radius:999px;font:700 12px Orbitron,system-ui,sans-serif;padding:5px 12px}
      #hud .songs small{flex-basis:100%;font:11px system-ui,sans-serif;color:#cfe;text-shadow:none;opacity:.85}
      #hud .songs small a{color:#9ff;cursor:pointer;pointer-events:auto;text-decoration:underline}
      #hud .songs .mashup2.on,#hud .audiobar .mashup.on{border-color:#3fffd8;background:linear-gradient(90deg,#0fb39a,#2563eb);box-shadow:0 0 12px #3fffd888}
      #hud .audiobar small{flex-basis:100%;font:11px system-ui,sans-serif;color:#cfe;text-shadow:0 1px 2px #000;opacity:.9}
      #hud .audiobar small:empty{display:none}
      #hud .audiobar small a{color:#9ff;cursor:pointer;pointer-events:auto;text-decoration:underline}
      #hud .missions{margin:12px auto 0;max-width:420px;text-align:left;font-family:system-ui,sans-serif;text-shadow:none}
      #hud .missions:empty{display:none}
      #hud .missions .head{display:flex;justify-content:space-between;font:700 12px Orbitron,system-ui,sans-serif;color:#ffe066;margin-bottom:6px}
      #hud .mi{margin:6px 0;font-size:clamp(12px,1.9vmin,15px);color:#e8e4ff}
      #hud .mi .row{display:flex;justify-content:space-between;gap:10px}
      #hud .mi .bar{height:6px;border-radius:3px;background:#ffffff1a;margin-top:3px;overflow:hidden}
      #hud .mi .bar i{display:block;height:100%;background:linear-gradient(90deg,#29c8ff,#ff4fd8);border-radius:3px}
      #hud .mi.done{color:#7dffb0}
      #hud .mi .gem{color:#ffe066;white-space:nowrap}
      #hangar{position:fixed;left:50%;top:6%;transform:translateX(-50%);width:min(640px,94vw);max-height:62vh;overflow:auto;z-index:20;
        font-family:Orbitron,system-ui,sans-serif;color:#fff;background:linear-gradient(160deg,#1a0c40f2,#0a0620f2);
        border:2px solid #29c8ff;border-radius:22px;padding:18px 20px;box-shadow:0 0 30px #29c8ff66}
      #hangar[hidden]{display:none}
      #settings{position:fixed;left:50%;top:6%;transform:translateX(-50%);width:min(460px,94vw);max-height:86vh;overflow:auto;z-index:20;
        font-family:Orbitron,system-ui,sans-serif;color:#fff;background:linear-gradient(160deg,#1a0c40f2,#0a0620f2);
        border:2px solid #6ff7ff;border-radius:22px;padding:18px 20px;box-shadow:0 0 30px #29c8ff66}
      #settings[hidden]{display:none}
      #settings .top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
      #settings h2{margin:0;font-size:22px;letter-spacing:3px;color:#6ff7ff}
      #settings h3{margin:16px 0 8px;font-size:12px;letter-spacing:2px;color:#b8f7ff}
      #settings .row{display:flex;gap:8px;flex-wrap:wrap}
      #settings button{cursor:pointer;font:700 13px Orbitron,system-ui,sans-serif;color:#fff;border-radius:999px;padding:9px 14px;border:2px solid #ffffff44;background:#ffffff10}
      #settings button.on{border-color:#ff4fd8;background:linear-gradient(90deg,#ff3fa4,#a855f7)}
      #settings .seg button{flex:1}
      #settings p{margin:8px 0 0;font:13px system-ui,sans-serif;color:#cfe}
      #settings p:empty{display:none}
      #settings a{color:#9ff}
      #hangar h2{margin:0;font-size:22px;letter-spacing:3px;color:#6ff7ff}
      #hangar .top{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}
      #hangar .gems{color:#ffe066;font-weight:700}
      #hangar .tabs{display:flex;gap:8px;margin-bottom:12px}
      #hangar button{cursor:pointer;font:700 13px Orbitron,system-ui,sans-serif;color:#fff;border-radius:999px;padding:8px 14px;
        border:2px solid #ffffff44;background:#ffffff10}
      #hangar button.on{border-color:#ff4fd8;background:#ff3fa433}
      #hangar .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
      #hangar .card{border:2px solid #ffffff22;border-radius:16px;padding:12px;background:#ffffff08;text-align:center}
      #hangar .card.eq{border-color:#7dffb0;box-shadow:0 0 14px #7dffb055}
      #hangar .sw{display:flex;justify-content:center;gap:4px;margin:6px 0 8px;height:22px}
      #hangar .sw i{width:22px;border-radius:6px;display:block}
      #hangar .name{font-size:13px;margin-bottom:8px}
      #hangar .card button{width:100%}
      #hangar .card button.buy{border-color:#ffe066}
      #hangar .card button:disabled{opacity:.45;cursor:default}
      #hangar .close{border-color:#6ff7ff}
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
      <div class="audiobar"><button class="mute" title="Sound on/off (M)"></button>
        <button class="mashup" title="Mashup: blend into a new song every few clean walls">🎧 MASHUP OFF</button>
        <button class="setbtn" title="Settings" aria-label="Settings"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="vertical-align:-3px"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg></button>
        <button class="pausebtn" title="Pause (P or Esc)" hidden>⏸</button></div>
      <div class="prompt" hidden></div><div class="count" hidden></div>
      <div class="coach" hidden role="status" aria-live="polite"><div class="ic"></div><div class="tt"></div><div class="hw"></div><div class="dots"></div></div>
      <div class="panel" hidden><h1></h1><div class="big"></div><p></p><div class="missions"></div><div class="btns">
        <button class="primary" data-act="head">🙂 Play with your head</button>
        <button data-act="keys">⌨ Keyboard / touch</button>
        <button data-act="resume" hidden>▶ Resume</button>
        <button data-act="switch" hidden>⌨ Use keys instead</button>
        <button data-act="menu" hidden>☰ Menu</button>
        <button data-act="recal" hidden>🙂 Head not responding? Set it up again</button>
      </div><div class="boosters" hidden></div><div class="extras" hidden><button data-x="ghost" class="hot" hidden>👻 RACE</button><button data-x="daily">📅 DAILY</button><button data-x="board">🏆 LEADERBOARD</button><button data-x="hangar">🚀 HANGAR</button><button data-x="songs" title="Play your own songs (they stay on this device)">🎵 MY SONGS</button><button data-x="share">📤 SHARE</button><small></small></div><div class="songs" hidden>
        <input type="file" accept="audio/*" multiple hidden><small></small></div>
        <div class="fine" hidden><span>🔒 Your camera stays on your device. We count anonymous game stats (no names, no video). <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></span></div></div>`;
    document.body.appendChild(hud);
    for (const k of ["score", "coins", "combo", "best", "powers", "prompt", "panel", "mute", "pausebtn", "count", "coach"]) this.hud[k] = hud.querySelector(`.${k}`)!;
    this.hud.root = hud;
    this.hud.btnHead = hud.querySelector('[data-act="head"]')!;
    this.hud.btnKeys = hud.querySelector('[data-act="keys"]')!;
    this.hud.btnRecal = hud.querySelector('[data-act="recal"]')!;
    this.hud.btnResume = hud.querySelector('[data-act="resume"]')!;
    this.hud.btnMenu = hud.querySelector('[data-act="menu"]')!;
    this.hud.btnSwitch = hud.querySelector('[data-act="switch"]')!;
    this.hud.setbtn = hud.querySelector(".setbtn")!;
    this.hud.fine = hud.querySelector(".panel .fine")!;
    this.hud.big = hud.querySelector(".panel .big")!;
    this.hud.btnHangar = hud.querySelector('[data-x="hangar"]')!;
    this.hud.missions = hud.querySelector(".missions")!;
    this.hud.audiobar = hud.querySelector(".audiobar")!;
    this.hud.btnMix = hud.querySelector(".mashup")!;
    this.hud.btnSongs = hud.querySelector('[data-x="songs"]')!;
    this.hud.extras = hud.querySelector(".extras")!;
    this.hud.btnDaily = hud.querySelector('[data-x="daily"]')!;
    this.hud.btnBoard = hud.querySelector('[data-x="board"]')!;
    this.hud.btnShare = hud.querySelector('[data-x="share"]')!;
    this.hud.btnGhost = hud.querySelector('[data-x="ghost"]')!;
    this.hud.boosters = hud.querySelector(".boosters")!;
    this.hud.boosters.addEventListener("click", (ev) => {
      const b = (ev.target as HTMLElement).closest("button");
      if (!b) return;
      ev.stopPropagation();
      b.blur();
      const id = b.dataset.b as BoosterId;
      this.booster = this.booster === id ? null : id;
      this.renderBoosters();
    });
    this.hud.extrasNote = hud.querySelector(".extras small")!;
    this.hud.songs = hud.querySelector(".songs")!;
    this.hud.mixNote = hud.querySelector(".songs small")!;
    const fileInput = hud.querySelector(".songs input") as HTMLInputElement;
    this.hud.file = fileInput;
    this.hud.mixNote.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).dataset.act !== "clearsongs") return;
      e.stopPropagation();
      void this.audio.music?.clearSongs();
    });
    for (const ev of ["pointerdown", "pointerup"] as const) this.hud.mixNote.addEventListener(ev, (e) => e.stopPropagation());
    const glow = document.createElement("div");
    glow.id = "edgeglow";
    document.body.appendChild(glow);
    this.hud.glow = glow;
    const stop = (el: HTMLElement, fn: () => void) => {
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("pointerup", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        // Let go of keyboard focus, so pressing Enter or Space to play doesn't click this button again.
        el.blur();
        fn();
      });
    };
    stop(this.hud.mute!, () => this.toggleMute());
    stop(this.hud.pausebtn!, () => this.pause("manual"));
    stop(this.hud.btnHead!, () => {
      this.audio.unlock();
      if (this.head.active) this.head.stop();
      else void this.head.start();
    });
    stop(this.hud.btnKeys!, () => {
      this.audio.unlock();
      if (this.state === "title" || this.state === "dead") this.startRun({ tutorial: this.state === "title" ? undefined : false });
    });
    stop(this.hud.btnHangar!, () => {
      this.seen("hangar");
      this.openHangar();
    });
    stop(this.hud.btnDaily!, () => {
      this.seen("daily");
      this.audio.unlock();
      this.startRun({ daily: dayKey(), tutorial: false, countdown: this.head.status === "ready" });
    });
    stop(this.hud.btnBoard!, () => {
      this.seen("board");
      this.hud.panel!.hidden = true;
      this.online.show(this.dailyDay ? "day" : "week");
    });
    this.online.onClose = () => this.refreshPanel();
    stop(this.hud.btnGhost!, () => {
      const g = this.linkGhost;
      if (!g) return;
      this.audio.unlock();
      const day = this.params.get("daily");
      const okDay = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
      const seed = okDay ? dailySeed(okDay) : Number(this.params.get("gs")) || 1;
      this.startRun({
        seed,
        ghost: g,
        ghostName: this.friendName(),
        daily: okDay === dayKey() ? okDay : undefined,
        tutorial: false,
        countdown: this.head.status === "ready",
      });
    });
    stop(this.hud.btnShare!, () => {
      const w = this.world;
      this.shareNote = "Making your score card…";
      this.updateExtras();
      void this.online
        .share({ score: w.score, distance: w.distance, bestCombo: w.bestCombo, daily: this.dailyDay ?? undefined, seed: w.seed, ghost: this.lastGhost })
        .then((msg) => {
          this.shareNote = msg;
          this.updateExtras();
        })
        .catch((e) => {
          this.shareNote = "Couldn't share this time.";
          this.updateExtras();
          console.warn("Share failed", e);
        });
    });
    this.audio.onReady = (m) => {
      m.onTrack = (t) => {
        if (this.state === "playing" || this.state === "countdown") this.popup(`♫ ${t.name}`, "#3fffd8", 0.18);
      };
      m.onSongsChanged = () => this.updateMixButtons();
    };
    for (const b of [this.hud.btnMix!])
      stop(b, () => {
        this.audio.unlock();
        this.audio.setMixMode(!this.audio.mixMode);
        this.updateMixButtons();
      });
    stop(this.hud.btnSongs!, () => {
      this.seen("songs");
      this.audio.unlock();
      fileInput.click();
    });
    fileInput.addEventListener("change", () => {
      const files = fileInput.files;
      if (!files?.length || !this.audio.music) return;
      this.mixMessage = "Reading your songs (on this device only)…";
      this.updateMixButtons();
      void this.audio.music.addSongs(files).then((n) => {
        fileInput.value = "";
        this.mixMessage = n ? "" : "Couldn't play those files. Try MP3, M4A, OGG or WAV.";
        this.updateMixButtons();
      });
    });
    stop(this.hud.btnRecal!, () => {
      this.setPanel("", "");
      this.head.startSetup();
    });
    stop(this.hud.btnResume!, () => this.startCountdown());
    stop(this.hud.btnMenu!, () => this.goHome());
    stop(this.hud.btnSwitch!, () => this.useHead(!this.head.active));
    stop(this.hud.setbtn!, () => this.openSettings());
    const priv = this.hud.fine!.querySelector('a[href]') as HTMLElement;
    for (const ev of ["pointerdown", "pointerup", "click"] as const) priv.addEventListener(ev, (e) => e.stopPropagation());
    this.updateMuteButton();
    this.updateMixButtons();
  }

  private saveReveal(): void {
    localStorage.setItem(revealKey, JSON.stringify(this.reveal));
  }

  /** Put a label on a menu button, with a NEW! tag if the feature just unlocked; hide it if still locked. */
  private label(el: HTMLElement, f: Feature, text: string): void {
    el.hidden = !shown(this.reveal, f);
    el.innerHTML = text + (isNew(this.reveal, f) ? '<span class="new">NEW!</span>' : "");
  }

  private seen(f: Feature): void {
    if (markSeen(this.reveal, f)) this.saveReveal();
  }

  private friendName(): string {
    return (this.params.get("by") ?? "").slice(0, 16) || "A friend";
  }

  private renderBoosters(): void {
    const el = this.hud.boosters!;
    const menu = this.state === "title" && !this.hud.panel!.hidden;
    el.hidden = !menu || !this.rank.unlocked.includes("boosters");
    if (el.hidden) return;
    const day = dayKey();
    const free = priceToday("turbo", this.boosters, day) === 0;
    const chosen = BOOSTERS.find((b) => b.id === this.booster);
    el.innerHTML =
      `<span>BOOSTER${free ? " · 1 FREE TODAY" : ""}:</span>` +
      BOOSTERS.map((b) => {
        const price = priceToday(b.id, this.boosters, day);
        return `<button data-b="${b.id}" class="${this.booster === b.id ? "on" : ""}" title="${b.desc}">${b.icon} ${b.name}<small>${price ? `${price} ◆` : "FREE"}</small></button>`;
      }).join("") +
      (chosen ? `<span class="why">${chosen.desc}. Used on your next run (not in the daily challenge).</span>` : "");
  }

  private updateExtras(): void {
    this.renderBoosters();
    const menu = (this.state === "title" || this.state === "dead") && !this.hud.panel!.hidden;
    this.hud.extras!.hidden = !menu;
    if (!menu) return;
    const home = this.state === "title";
    this.hud.btnShare!.hidden = home;
    this.hud.btnGhost!.hidden = !(home && this.linkGhost);
    this.hud.btnGhost!.textContent = `👻 RACE ${this.friendName().toUpperCase()}'S GHOST`;
    const beat = this.params.get("beat");
    this.hud.btnDaily!.classList.toggle("hot", !!this.params.get("daily") && home);
    // The extras live on the home screen only.
    const extra: [HTMLElement, Feature, string][] = [
      [this.hud.btnDaily!, "daily", "📅 DAILY"],
      [this.hud.btnBoard!, "board", "🏆 LEADERBOARD"],
      [this.hud.btnHangar!, "hangar", "🚀 HANGAR"],
    ];
    for (const [el, f, text] of extra) {
      this.label(el, f, text);
      if (!home) el.hidden = true;
    }
    const n = this.audio.music?.own.length ?? 0;
    this.label(this.hud.btnSongs!, "songs", n ? `🎵 MY SONGS (${n}) +` : "🎵 MY SONGS");
    if (!home) this.hud.btnSongs!.hidden = true;
    // Hide the whole row while nothing in it is showing (first visit).
    const anyShown = [...this.hud.extras!.querySelectorAll("button")].some((b) => !b.hidden);
    if (!anyShown && !(home && beat) && !(this.state === "dead" && (this.boardLine || this.shareNote))) this.hud.extras!.hidden = true;
    const lines: string[] = [];
    if (this.state === "title" && beat && /^\d+$/.test(beat)) {
      const by = (this.params.get("by") ?? "").slice(0, 16) || "A friend";
      lines.push(`${by} scored ${Number(beat).toLocaleString()}${this.params.get("daily") ? " on a daily challenge" : ""}. Can you beat it?`);
    }
    if (this.state === "dead") {
      if (this.boardLine) lines.push(this.boardLine);
      if (this.shareNote) lines.push(this.shareNote);
    }
    this.hud.extrasNote!.textContent = lines.join("  ·  ");
  }

  private mixMessage = "";

  private updateMixButtons(): void {
    const on = this.audio.mixMode;
    for (const b of [this.hud.btnMix!]) {
      b.textContent = on ? "🎧 MASHUP ON" : "🎧 MASHUP OFF";
      b.classList.toggle("on", on);
    }
    const m = this.audio.music;
    const n = m?.own.length ?? 0;
    // The note and the song button only show on menus (start, pause, game over), never over the action.
    const menu = this.state === "title";
    this.hud.songs!.hidden = !menu || this.hud.panel!.hidden;
    const note = this.mixMessage
      ? this.mixMessage
      : n
        ? `Playing only your ${n} song${n > 1 ? "s" : ""} (saved on this device, never uploaded). <a data-act="clearsongs">Remove them</a>`
        : "Music: Kevin MacLeod (incompetech.com), CC BY 4.0";
    this.hud.mixNote!.innerHTML = menu ? note : "";
  }

  private toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.muted);
    this.updateMuteButton();
  }

  private updateMuteButton(): void {
    this.hud.mute!.textContent = this.audio.muted ? "🔇 OFF" : "🔊 ON";
  }

  private setPanel(title: string, text: string, buttons = false): void {
    const p = this.hud.panel!;
    p.hidden = !title;
    p.querySelector("h1")!.textContent = title;
    p.querySelector("p")!.textContent = text;
    (p.querySelector(".btns") as HTMLElement).hidden = !buttons;
    // Home has the goals and extras; the crash screen only the score and two buttons; pause only resume.
    const home = this.state === "title", dead = this.state === "dead", paused = this.state === "paused";
    this.hud.missions!.innerHTML =
      buttons && home
        ? (shown(this.reveal, "rank") ? this.rankHtml() : "") + (shown(this.reveal, "missions") ? this.missionsHtml() : "")
        : buttons && dead ? this.doneHtml() : "";
    if (!dead || !buttons) this.hud.big!.textContent = "";
    this.hud.btnHead!.hidden = !(home && !this.head.active);
    this.hud.btnKeys!.hidden = !(home || dead);
    this.hud.btnKeys!.textContent = dead ? "▶ Play again" : this.head.active ? "▶ Start" : "⌨ Keyboard / touch";
    this.hud.btnKeys!.classList.toggle("primary", dead || this.head.active);
    this.hud.btnMenu!.hidden = !dead;
    this.hud.btnResume!.hidden = !paused;
    this.hud.btnRecal!.hidden = !(paused && this.head.status === "ready");
    this.hud.fine!.hidden = !(home && buttons);
    // Switch controls any time: home (when head is on) and the crash screen.
    this.hud.btnSwitch!.hidden = !((home && this.head.active) || dead) || this.head.status === "loading";
    this.hud.btnSwitch!.textContent = this.head.active ? "⌨ Use keys instead" : "🙂 Use head";
    this.updateMixButtons();
    this.updateExtras();
  }

  private popup(text: string, color: string, yFrac = 0.55): void {
    if (this.tutorial && this.state === "playing") return; // keep the tutorial calm: only the coach card talks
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
    Object.assign(this.hud.audiobar!.style, { left: `${L.hud.x}px`, top: `${L.hud.y + 124 * k}px` });
    put(this.hud.prompt!, L.prompt.x, L.prompt.y, 16);
    // Coach card (tutorial): in the sky band, clear of the walls. Phones: under the top buttons; wide screens: top centre.
    const coachTop = L.portrait ? L.hud.y + 124 * k + 38 * k : L.hud.y;
    Object.assign(this.hud.coach!.style, { left: `${L.cx}px`, top: `${Math.round(coachTop)}px`, maxWidth: `${Math.round(L.portrait ? W * 0.92 : W * 0.46)}px` });
    this.hud.prompt!.style.maxWidth = `${L.prompt.maxW}px`;
    this.head?.setRects(L.cam, L.camSmall);
  }

  /** Where the webcam window goes: the reserved top-right corner. */
  get camRects() {
    return { normal: this.layout.cam, small: this.layout.camSmall };
  }

  private setQuality(q: "high" | "medium" | "low"): void {
    this.quality = q;
    if (this.stats) this.stats.quality = q;
    this.bloom.enabled = q === "high";
    this.renderer.setPixelRatio(q === "low" ? Math.min(devicePixelRatio, 0.75) : Math.min(devicePixelRatio, q === "high" ? 1.5 : 1));
    if (this.layout) this.resize();
    console.info(`Graphics quality: ${q}`);
  }

  // ---------- looks, missions, hangar

  /** Paint the ship and set the trail from what's equipped in the hangar. */
  private applyLooks(): void {
    paintShip(this.ship, item(this.shop.ship).colors as number[]);
    const tr = item(this.shop.trail).colors;
    this.rainbow = tr === "rainbow";
    if (tr !== "rainbow") this.trailColor = new THREE.Color(tr[0]!).multiplyScalar(1.6);
  }

  private save(): void {
    localStorage.setItem(STORE_SHOP, JSON.stringify(this.shop));
    localStorage.setItem(STORE_MISSIONS, JSON.stringify(this.missions.state));
    localStorage.setItem(STORE_RANK, JSON.stringify(this.rank));
  }

  /** Hand out a rank reward. An item you already own becomes gems instead. */
  private giveReward(r: Reward): string {
    if (r.kind === "gems") {
      this.shop.gems += r.amount;
      return `+${r.amount} ◆`;
    }
    if (r.kind === "item") {
      if (this.shop.owned.includes(r.id)) {
        this.shop.gems += 100;
        return `+100 ◆ (you already had the ${r.name})`;
      }
      this.shop.owned.push(r.id);
      return `${r.name} unlocked! Equip it in the Hangar`;
    }
    return `${r.name} unlocked!`;
  }

  private rankHtml(): string {
    const r = this.rank;
    const need = pointsToNext(r.rank);
    const pct = Math.min(100, Math.round((r.points / need) * 100));
    const gained = this.lastRunPoints ? ` <span class="gain">+${this.lastRunPoints}</span>` : "";
    return `<div class="rank"><div class="row"><span>PILOT RANK ${r.rank}${gained}</span><span>${r.points}/${need}</span></div>
      <div class="bar"><i style="width:${pct}%"></i></div><div class="next">Next rank: ${rewardText(rewardFor(r.rank + 1))}</div></div>`;
  }

  /** A gold frame across the tunnel with "YOUR BEST" on it, at your best distance. */
  private makeBestFlag(): THREE.Group {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(frameGeometry(0.12, 0.12), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd23f).multiplyScalar(1.8) })));
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 96;
    const x = c.getContext("2d")!;
    x.font = "900 60px Orbitron, system-ui, sans-serif";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.fillStyle = "#ffe066";
    x.shadowColor = "#ff9a1f";
    x.shadowBlur = 16;
    x.fillText("YOUR BEST", 256, 50);
    const tex = new THREE.CanvasTexture(c);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.45), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
    label.position.y = 2.5;
    g.add(label);
    g.visible = false;
    // Redraw once the font has loaded.
    void document.fonts?.ready.then(() => {
      x.clearRect(0, 0, 512, 96);
      x.fillText("YOUR BEST", 256, 50);
      tex.needsUpdate = true;
    });
    return g;
  }

  private missionsHtml(): string {
    const rows = this.missions.state.active
      .map((m) => {
        const pct = Math.min(100, Math.round((m.progress / m.target) * 100));
        const prog = m.scope === "total" || this.state === "dead" ? ` (${Math.min(m.progress, m.target)}/${m.target})` : "";
        return `<div class="mi"><div class="row"><span>${missionText(m)}${prog}</span><span class="gem">+${m.reward} ◆</span></div><div class="bar"><i style="width:${pct}%"></i></div></div>`;
      })
      .join("");
    const done = this.runDone
      .map((m) => `<div class="mi done"><div class="row"><span>✔ ${missionText(m)}</span><span class="gem">+${m.reward} ◆</span></div></div>`)
      .join("");
    return `<div class="head"><span>MISSIONS</span><span>◆ ${this.shop.gems} gems</span></div>${done}${rows}`;
  }

  /** Crash screen: only the missions finished in this run, if any. */
  private doneHtml(): string {
    return this.runDone
      .map((m) => `<div class="mi done"><div class="row"><span>✔ ${missionText(m)}</span><span class="gem">+${m.reward} ◆</span></div></div>`)
      .join("");
  }

  private completeMissions(done: Mission[]): void {
    for (const m of done) {
      this.shop.gems += m.reward;
      this.runDone.push(m);
      if (this.state === "playing") {
        this.popup(`MISSION DONE! +${m.reward} ◆`, "#ffe066", 0.2);
        this.audio.powerup();
      }
    }
    if (done.length) this.save();
  }

  private openHangar(tab: ItemType = "ship"): void {
    this.hangarOpen = true;
    let el = document.getElementById("hangar");
    if (!el) {
      el = document.createElement("div");
      el.id = "hangar";
      for (const ev of ["pointerdown", "pointerup", "click", "keydown"]) el.addEventListener(ev, (e) => e.stopPropagation());
      document.body.appendChild(el);
    }
    const render = (t: ItemType) => {
      const s = this.shop;
      const cards = ITEMS.filter((i) => i.type === t)
        .map((i) => {
          const owned = s.owned.includes(i.id);
          const equipped = s.ship === i.id || s.trail === i.id;
          const sw = i.colors === "rainbow"
            ? ["#ff3fa4", "#ffd23f", "#2bff9a", "#29c8ff", "#a36bff"].map((c) => `<i style="background:${c}"></i>`).join("")
            : i.colors.map((c) => `<i style="background:#${c.toString(16).padStart(6, "0")}"></i>`).join("");
          const btn = equipped
            ? `<button disabled>✔ Equipped</button>`
            : owned
              ? `<button data-id="${i.id}">Equip</button>`
              : `<button class="buy" data-id="${i.id}" ${s.gems < i.price ? "disabled" : ""}>◆ ${i.price}</button>`;
          return `<div class="card${equipped ? " eq" : ""}"><div class="sw">${sw}</div><div class="name">${i.name}</div>${btn}</div>`;
        })
        .join("");
      el!.innerHTML = `<div class="top"><h2>HANGAR</h2><span class="gems">◆ ${s.gems}</span><button class="close">✕ Close</button></div>
        <div class="tabs"><button data-tab="ship" class="${t === "ship" ? "on" : ""}">Ships</button><button data-tab="trail" class="${t === "trail" ? "on" : ""}">Trails</button></div>
        <div class="grid">${cards}</div>`;
      el!.querySelector(".close")!.addEventListener("click", () => this.closeHangar());
      el!.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => b.addEventListener("click", () => render(b.dataset.tab as ItemType)));
      el!.querySelectorAll<HTMLButtonElement>("[data-id]").forEach((b) =>
        b.addEventListener("click", () => {
          const r = buyOrEquip(this.shop, b.dataset.id!);
          if (r === "bought") this.audio.powerup();
          this.applyLooks();
          this.save();
          render(t);
        }),
      );
    };
    render(tab);
    el.hidden = false;
    this.hud.panel!.hidden = true;
  }

  // ---------- settings (⚙ in the top bar): controls, head setup, sound

  /** Switch between head controls and keys/touch (keys and swipes always work anyway). */
  private useHead(on: boolean): void {
    this.audio.unlock();
    if (on) {
      if (this.settingsOpen) this.closeSettings(); // the camera question / setup guide needs the screen
      void this.head.start();
    } else this.head.stop();
    this.refreshPanel();
  }

  private openSettings(): void {
    this.audio.unlock();
    if (this.state === "playing" || this.state === "countdown") this.pause("manual");
    this.settingsOpen = true;
    let el = document.getElementById("settings");
    if (!el) {
      el = document.createElement("div");
      el.id = "settings";
      el.setAttribute("role", "dialog");
      for (const ev of ["pointerdown", "pointerup", "click", "keydown"]) el.addEventListener(ev, (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest("button");
        if (!b) return;
        b.blur();
        const s = b.dataset.s;
        if (b.classList.contains("close")) return this.closeSettings();
        if (s === "head") return this.head.active ? undefined : this.useHead(true);
        if (s === "keys") return this.head.active || this.head.status === "error" ? this.useHead(false) : undefined;
        if (s === "setup") {
          this.closeSettings();
          this.setPanel("", "");
          return this.head.startSetup();
        }
        if (s === "mute") this.toggleMute();
        if (s === "mix") {
          this.audio.setMixMode(!this.audio.mixMode);
          this.updateMixButtons();
        }
        if (s === "songs") {
          this.seen("songs");
          (this.hud.file as HTMLInputElement).click();
        }
        this.renderSettings();
      });
      document.body.appendChild(el);
    }
    this.hud.panel!.hidden = true;
    el.hidden = false;
    this.renderSettings();
  }

  private renderSettings(): void {
    const el = document.getElementById("settings");
    if (!el) return;
    const h = this.head;
    const headOn = h.active || h.status === "loading";
    const status =
      h.status === "loading" ? h.message
      : h.status === "error" ? `⚠ ${h.message}`
      : h.status === "ready" ? "Head controls on: tilt ← → to move, nod up to jump, nod down to slide."
      : "Using arrow keys (or swipes on a phone).";
    const n = this.audio.music?.own.length ?? 0;
    el.innerHTML = `<div class="top"><h2>SETTINGS</h2><button class="close">✕ Close</button></div>
      <h3>CONTROLS</h3>
      <div class="row seg"><button data-s="head" class="${headOn ? "on" : ""}">🙂 Head</button><button data-s="keys" class="${headOn ? "" : "on"}">⌨ Keys / touch</button></div>
      <p>${status}</p>
      ${h.status === "ready" ? `<div class="row" style="margin-top:8px"><button data-s="setup">🙂 Head not responding? Set it up again</button></div>` : ""}
      <p>Arrow keys and swipes always work too, even with head controls on.</p>
      <h3>SOUND</h3>
      <div class="row"><button data-s="mute" class="${this.audio.muted ? "" : "on"}">${this.audio.muted ? "🔇 Sound off" : "🔊 Sound on"}</button>
        <button data-s="mix" class="${this.audio.mixMode ? "on" : ""}">🎧 Mashup ${this.audio.mixMode ? "on" : "off"}</button>
        <button data-s="songs">🎵 My songs${n ? ` (${n})` : ""}</button></div>
      <p>Mashup blends into a new song every few clean walls. My songs plays music from your device (never uploaded).</p>
      <h3>PRIVACY</h3>
      <p>🔒 Your camera stays on your device. We count anonymous game stats (no names, no video). <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></p>`;
  }

  private closeSettings(): void {
    this.settingsOpen = false;
    const el = document.getElementById("settings");
    if (el) el.hidden = true;
    this.refreshPanel();
  }

  private closeHangar(): void {
    this.hangarOpen = false;
    const el = document.getElementById("hangar");
    if (el) el.hidden = true;
    this.refreshPanel();
  }

  // ---------- states

  private refreshPanel(): void {
    if (this.overlayOpen) return;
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
      : h.status === "ready" ? "Tilt ← → to move, nod up to jump, nod down to slide.\nNod up to start."
      : "Steer with your head (tilt and nod), or with keys or swipes.";
    this.setPanel("NOD RUNNER", ["Fly through the gaps. Don't hit the walls!", headLine].join("\n"), true);
  }

  startRun(opts: { tutorial?: boolean; seed?: number; countdown?: boolean; daily?: string; ghost?: GhostData; ghostName?: string } = {}): void {
    // Playing again after a ghost race races the same ghost again.
    if (opts.ghost) this.race = { seed: opts.seed ?? 1, ghost: opts.ghost, name: opts.ghostName ?? "Ghost", daily: opts.daily };
    else if (this.state === "dead" && this.race && !opts.daily) {
      opts.seed = this.race.seed;
      opts.ghost = this.race.ghost;
      opts.ghostName = this.race.name;
      opts.daily = this.race.daily;
      opts.tutorial = false;
    } else this.race = null;
    // Playing again after a daily challenge stays on the daily course (same day).
    const daily = opts.daily ?? (this.state === "dead" && this.dailyDay === dayKey() ? this.dailyDay : undefined);
    this.dailyDay = daily ?? null;
    if (daily) opts.tutorial = false;
    this.boardLine = "";
    this.shareNote = "";
    this.seen("missions"); // they were on screen before this run
    const seedParam = this.params.get("seed");
    const seed = daily ? dailySeed(daily) : (opts.seed ?? (seedParam ? Number(seedParam) : Date.now()));
    const tutParam = this.params.get("tutorial");
    const wantTutorial =
      opts.tutorial ?? (tutParam === "1" ? true : tutParam === "0" ? false : !localStorage.getItem(STORE_TUTORIAL));
    this.world = new World({ seed, autoSpawn: !wantTutorial, forgiving: wantTutorial });
    this.tutorial = wantTutorial ? new Tutorial(this.world) : null;
    if (this.booster && !daily && !wantTutorial) {
      const b = BOOSTERS.find((x) => x.id === this.booster)!;
      if (payFor(b.id, this.boosters, this.shop, dayKey())) {
        this.world.applyBooster(b.id);
        localStorage.setItem(STORE_BOOSTERS, JSON.stringify(this.boosters));
        this.save();
        setTimeout(() => this.popup(`${b.icon} ${b.name.toUpperCase()}!`, "#7dffb0", 0.3), 200);
      } else setTimeout(() => this.popup(`Not enough gems for ${b.name}`, "#cfe8ff", 0.3), 200);
      this.booster = null;
    }
    this.ghostRec = new GhostRecorder();
    this.lastGhost = "";
    this.ghostPassed = false;
    let ghost = opts.ghost ?? null;
    let ghostName = opts.ghostName ?? "";
    if (!ghost && daily) {
      // Daily challenge: race your own best run of the day.
      const mine = this.loadDailyGhost();
      if (mine && mine.day === daily) {
        ghost = decodeGhost(mine.g);
        ghostName = "Your best";
      }
    }
    this.ghost = ghost && !wantTutorial ? new GhostPlayer(ghost) : null;
    this.ghostName = ghostName;
    if (this.ghost) setTimeout(() => this.popup(`👻 RACE: ${ghostName.toUpperCase()} · ${Math.floor(ghost!.end)} m`, "#b59bff", 0.4), 900);
    this.clearObjects();
    this.setZone(0, false);
    this.audio.unlock();
    this.newBest = false;
    this.runs++;
    this.run = emptyRun();
    this.runDone = [];
    this.lastRunPoints = 0;
    this.missions.startRun();
    this.bestPassed = false;
    const bonus = claimDailyBonus(this.shop);
    if (bonus) {
      this.save();
      setTimeout(() => this.popup(`DAILY BONUS +${bonus} ◆`, "#ffe066", 0.18), 400);
    }
    this.setPanel("", "");
    if (daily) setTimeout(() => this.popup(`DAILY CHALLENGE · ${daily}`, "#ffe066", 0.3), 300);
    this.stats.cam = this.head.camera;
    this.stats.cal = this.head.calib;
    this.stats.runStarted(this.controlsNow(), wantTutorial);
    console.info(`Run ${this.runs} started (seed ${seed}${wantTutorial ? ", tutorial" : ""})`);
    if (opts.countdown) this.startCountdown();
    else {
      this.state = "playing";
      this.audio.startMusic();
      this.syncHeadLane();
    }
  }

  private loadDailyGhost(): { day: string; score: number; g: string } | null {
    try {
      const v = JSON.parse(localStorage.getItem(STORE_DAILY_GHOST) ?? "");
      return typeof v?.day === "string" && typeof v?.g === "string" ? v : null;
    } catch {
      return null;
    }
  }

  /** With head control, start in the lane your head is in. */
  private syncHeadLane(): void {
    if (this.head.status === "ready" && this.head.detector.settings.position) this.world.setLane(this.head.lane);
  }

  private startCountdown(): void {
    this.state = "countdown";
    this.countdownLeft = COUNTDOWN;
    this.setPanel("", "");
    this.audio.stopMusic();
  }

  /** Which controls the player is using, for the stats. */
  private controlsNow(): StatControls {
    if (this.head.status === "ready") return "head";
    return this.controls.lastSource === "touch" ? "touch" : "keys";
  }

  private gameOver(): void {
    this.state = "dead";
    this.stats.runEnded(this.lastHit, this.world.time, this.world.score, this.controlsNow());
    this.deadAt = performance.now();
    this.audio.stopMusic();
    const score = this.world.score;
    this.lastPrevBest = this.best;
    this.ghost = null;
    this.ghostShip.root.visible = false;
    if (!this.tutorial) {
      this.lastGhost = this.ghostRec.encode(this.world.distance);
      const mine = this.loadDailyGhost();
      if (this.dailyDay && (!mine || mine.day !== this.dailyDay || score > mine.score))
        localStorage.setItem(STORE_DAILY_GHOST, JSON.stringify({ day: this.dailyDay, score, g: this.lastGhost }));
    }
    this.syncRun();
    this.completeMissions(this.missions.endRun(this.run));
    this.shop.gems += this.world.coins;
    if (this.world.distance > this.bestDist) {
      this.bestDist = Math.floor(this.world.distance);
      localStorage.setItem(STORE_BEST_DIST, String(this.bestDist));
    }
    this.save();
    if (score > this.best) {
      this.best = score;
      this.newBest = true;
      localStorage.setItem(STORE_BEST, String(score));
    }
    // Pilot rank points for this run, and any rank-ups with their rewards.
    this.lastRunPoints = runPoints(score, this.world.gatesCleared);
    const ups = addPoints(this.rank, this.lastRunPoints);
    ups.forEach((u, i) => {
      const what = this.giveReward(u.reward);
      setTimeout(() => {
        this.popup(`RANK UP! PILOT RANK ${u.rank}`, "#7dffb0", 0.22);
        this.popup(what, "#ffe066", 0.3);
        this.audio.powerup();
      }, 900 + i * 1600);
    });
    this.save();
    const before = this.reveal.runs;
    this.reveal.runs++;
    this.saveReveal();
    const unlocked = newlyShown(before, this.reveal.runs);
    const NAMES: Record<Feature, string> = { missions: "Missions", hangar: "Hangar", daily: "Daily challenge", board: "Leaderboard", songs: "My songs", rank: "Pilot rank" };
    if (unlocked.length) setTimeout(() => this.popup(`NEW: ${unlocked.filter((f) => f !== "rank").map((f) => NAMES[f]).join(" + ")}!`, "#ff7ad9", 0.4), 600);
    this.showGameOver();
    this.submitScore();
  }

  /** Send the run to the leaderboard (only with a nickname; the tutorial doesn't count). */
  private submitScore(): void {
    const w = this.world;
    if (this.tutorial || w.score < 50) return;
    if (!this.online.nickname) {
      this.boardLine = "Pick a nickname in 🏆 LEADERBOARD to get your scores on the board.";
      this.updateExtras();
      return;
    }
    const run = { name: this.online.nickname, score: w.score, distance: w.distance, coins: w.coins, gates: w.gatesCleared, nearMisses: w.nearMisses, time: w.time, drones: w.drones, daily: this.dailyDay ?? undefined };
    void this.online.submit(run).then((r) => {
      if (this.state !== "dead" || this.world !== w) return;
      if (r.ok && r.ranks) {
        const parts = [r.ranks.day ? `#${r.ranks.day} today` : "", `#${r.ranks.week} this week`, `#${r.ranks.all} all time`].filter(Boolean);
        this.boardLine = `🏆 ${parts.join(" · ")}`;
      } else this.boardLine = r.why && r.why !== "no-name" ? `Leaderboard: ${r.why}` : "";
      this.updateExtras();
    });
  }

  private lastPrevBest = 0;

  private showGameOver(): void {
    const w = this.world;
    const score = w.score;
    const gems = w.coins + this.runDone.reduce((a, m) => a + m.reward, 0);
    const again = this.head.status === "ready" ? "Nod up to fly again" : this.controls.lastSource === "touch" ? "Tap to fly again" : "Press any key to fly again";
    this.setPanel(
      this.newBest ? "NEW BEST!" : "CRASHED",
      [
        (this.newBest ? "" : `Best ${this.lastPrevBest.toLocaleString()}`) + (gems ? `${this.newBest ? "" : "  ·  "}+${gems} ◆` : ""),
        this.runs % BREAK_EVERY === 0 ? "You've played a while. Rest your neck and eyes for a minute? 🙂" : "",
        again,
      ].filter(Boolean).join("\n"),
      true,
    );
    this.hud.big!.textContent = score.toLocaleString();
  }

  /** Back to the home screen (from the crash screen's Menu button). */
  private goHome(): void {
    this.state = "title";
    this.race = null;
    this.dailyDay = null;
    this.world = this.titleWorld();
    this.clearObjects();
    this.showTitle();
  }

  private showPaused(): void {
    const why =
      this.pauseReason === "face" ? "Can't see your face. Come back into view and it carries on by itself."
      : this.head.active ? "Look at the screen and it carries on by itself, or press any key."
      : this.controls.lastSource === "touch" ? "Tap to continue" : "Press any key to continue";
    this.setPanel("PAUSED", why, true);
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
    if (this.head.wizard.open || this.overlayOpen) return;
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
    const showPause = this.state === "playing" || this.state === "countdown";
    if (this.hud.pausebtn!.hidden === showPause) this.hud.pausebtn!.hidden = !showPause;
    if (now - this.fpsStart >= 1000) {
      this.fps = (this.frames * 1000) / (now - this.fpsStart);
      if (this.state === "playing") {
        this.stats.frame(this.fps);
        if (this.head.status === "ready") this.stats.headSample(this.head.tracker.checksPerSec, this.head.tracker.msPerCheck, this.head.tracker.brightness);
        this.stats.progress(this.world.time, this.world.score, this.controlsNow());
      }
      this.frames = 0;
      this.fpsStart = now;
      this.adaptQuality();
    }
    const w = this.world;
    if (this.state === "playing") {
      w.update(dt);
      if (this.ghost) {
        this.ghost.update(w.distance, dt);
        if (!this.ghostPassed && this.ghost.done(w.distance)) {
          this.ghostPassed = true;
          this.popup(`YOU BEAT ${this.ghostName.toUpperCase()}'S GHOST!`, "#b59bff", 0.3);
          this.audio.powerup();
        }
      }
      this.tutorial?.update(dt);
      if (this.tutorial?.finished) {
        localStorage.setItem(STORE_TUTORIAL, "1");
        this.tutorial = null;
      }
      for (const e of w.events) this.onEvent(e);
      w.events.length = 0;
      this.missionCheckT += dt;
      if (this.missionCheckT > 0.25 && w.alive) {
        this.missionCheckT = 0;
        this.syncRun();
        this.completeMissions(this.missions.update(this.run));
      }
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
        this.syncHeadLane();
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

  /** Copy what the rules know into this run's mission stats. */
  private syncRun(): void {
    const w = this.world;
    this.run.distance = Math.floor(w.distance);
    this.run.gems = w.coins;
    this.run.combo = w.bestCombo;
    this.run.nearMiss = w.nearMisses;
    this.run.gates = w.gatesCleared;
    this.run.zone = Math.max(this.run.zone, Math.min(2, Math.floor(w.distance / ZONE_LENGTH)));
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
        if (e.golden) this.popup("GOLDEN WALL!  COMBO x2", "#ffd23f", 0.34);
        if (e.how === "jump") this.run.jumps++;
        if (e.how === "slide") this.run.slides++;
        const g = this.gates.get(e.row);
        if (g) {
          g.glowT = 0;
          g.combo = e.combo;
          const n = REDUCED_MOTION ? 8 : 14 + Math.min(e.combo, 20) * 2;
          this.sparks.burst(g.opening.x, g.opening.y0, g.opening.y1, -0.3, g.color, n);
        }
        const color = e.how === "jump" ? MOVE_COLOR.high : e.how === "slide" ? MOVE_COLOR.low : MOVE_COLOR.gap;
        const hex = `#${color.toString(16).padStart(6, "0")}`;
        // Gentle: at top speed this comes every second, so it must stay easy on the eyes.
        this.edgeGlow = Math.min(0.35, 0.22 + e.combo * 0.01);
        // Painted once per pass (bigger with combos); each frame only fades its opacity, which is cheap.
        const inner = Math.max(30, 62 - Math.min(e.combo, 20));
        this.hud.glow!.style.background = `radial-gradient(ellipse at center, transparent ${inner}%, ${hex}55 88%, ${hex}aa 100%)`;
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
      case "drone":
        this.popup(`CAUGHT THE DRONE! +${e.gems} ◆`, "#ffd23f", 0.3);
        this.sparks.burst(this.world.laneX * LANE, SHIP_Y, SHIP_Y + 0.8, -0.5, new THREE.Color(0xffd23f), REDUCED_MOTION ? 10 : 30);
        a.powerup();
        break;
      case "droneAway":
        this.popup("The drone got away. Follow its lane next time!", "#cfe8ff", 0.3);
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
        this.lastHit = e.kind === "barrier" ? "jump" : e.kind === "beam" ? "slide" : "lane";
        this.jolt = 1;
        if (!this.world.shield) a.crash();
        break;
      case "jump":
        a.jump();
        if (!this.tutorial) this.ghostRec.add(this.world.distance, "jump");
        break;
      case "slide":
        a.slide();
        if (!this.tutorial) this.ghostRec.add(this.world.distance, "slide");
        break;
      case "lane":
        a.lane();
        if (!this.tutorial) this.ghostRec.add(this.world.distance, e.dir < 0 ? "left" : "right");
        break;
    }
  }

  /** Scenery behind the title: a few gates drifting past. */
  private coachKey = "";

  /** The tutorial's coach card: a big icon, what to do, how to do it with these controls, and progress dots. */
  private renderCoach(c: Coach | null): void {
    const el = this.hud.coach!;
    const key = c ? JSON.stringify(c) : "";
    if (key === this.coachKey) return;
    this.coachKey = key;
    el.hidden = !c;
    if (!c) return;
    el.className = `coach ${c.mood}${c.waiting ? " wait" : ""}`;
    (el.querySelector(".ic") as HTMLElement).className = `ic${c.icon === "🙂" && c.move ? ` act-${c.move}` : ""}`;
    (el.querySelector(".ic") as HTMLElement).textContent = c.icon;
    (el.querySelector(".tt") as HTMLElement).textContent = c.title;
    (el.querySelector(".hw") as HTMLElement).textContent = c.waiting && c.how ? `${c.how} now!` : c.how;
    (el.querySelector(".dots") as HTMLElement).innerHTML = Array.from({ length: c.total }, (_, i) => `<i class="${i < c.step ? "on" : ""}"></i>`).join("");
  }

  /** While the treasure drone is on screen, say what it is and which way to go to catch it. */
  private droneHint(): string {
    const d = this.world.drone;
    if (!d) return "";
    const me = Math.round(this.world.laneX);
    if (d.lane === me) return "🎁 Gold drone! Stay in its lane to catch it ✔";
    return d.lane < me ? "🎁 Gold drone! ← Move left to follow it and catch it" : "🎁 Gold drone! Follow it and catch it: move right →";
  }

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
      configureGate(g, gate.open, gate.kind, !!gate.golden);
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

    // Your best distance: a gold frame across the tunnel.
    const bz = this.bestDist - w.distance;
    const showFlag = this.state === "playing" && !this.tutorial && this.bestDist > 100;
    this.bestFlag.visible = showFlag && bz > -6 && bz < Z_FAR;
    if (this.bestFlag.visible) this.bestFlag.position.z = -bz;
    if (showFlag && bz < 0 && !this.bestPassed) {
      this.bestPassed = true;
      this.popup("NEW BEST DISTANCE!", "#ffe066", 0.22);
      this.audio.zone();
    }
    if (this.rainbow) this.trailColor = new THREE.Color().setHSL((t * 0.6) % 1, 1, 0.6).multiplyScalar(1.6);

    this.drawShip(dt, t);
    this.drawGhost(dt, t);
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
    if (o.kind === "drone") {
      // Glide smoothly between lanes, bob and spin; in its last second it shrinks away (no flashing).
      const prev = obj.userData.x ?? x;
      const nx = prev + (x - prev) * 0.12;
      obj.userData.x = nx;
      const left = DRONE_TIME - (o.age ?? 0);
      obj.position.set(nx, SHIP_Y + 0.35 + Math.sin(t * 4) * 0.1, -o.z);
      obj.rotation.z = Math.sin(t * 3) * 0.2;
      obj.getObjectByName("core")!.rotation.y = t * 4;
      obj.getObjectByName("ring")!.rotation.x = t * 2.5;
      obj.scale.setScalar(left > 1 ? 1 : Math.max(0.3, left));
    }
  }

  private drawGhost(dt: number, t: number): void {
    const gs = this.ghostShip;
    const g = this.ghost;
    const fade = this.ghostPassed ? Math.max(0, gs.mat.opacity - dt * 0.8) : 0.5;
    gs.mat.opacity = fade;
    gs.root.visible = !!g && (this.state === "playing" || this.state === "countdown" || this.state === "paused") && fade > 0.01;
    if (!gs.root.visible || !g) return;
    let y = SHIP_Y + g.jumpK * (SHIP_JUMP_Y - SHIP_Y);
    if (g.slideT >= 0) y = SHIP_SLIDE_Y;
    const prev = gs.root.position.y || SHIP_Y;
    gs.root.position.set(g.laneX * LANE, g.jumpT >= 0 || g.slideT >= 0 ? y : prev + (y - prev) * Math.min(1, dt * 18), -GHOST_AHEAD - (this.ghostPassed ? (1 - fade / 0.5) * 6 : 0));
    gs.root.rotation.z = (g.lane - g.laneX) * -0.9 + Math.sin(t * 4) * 0.03;
  }

  private drawShip(dt: number, t: number): void {
    const w = this.world;
    const s = this.ship;
    const visible = this.state !== "title" || this.hangarOpen;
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
    const tut = this.state === "playing" && this.tutorial;
    this.hud.root!.classList.toggle("tut", !!tut);
    // With head controls on, always teach the head moves (even if the run was started with a key or a tap).
    const src: InputSource = this.head.status === "ready" ? "head" : (this.controls.lastSource as InputSource);
    this.renderCoach(tut ? this.tutorial!.coach(src) : null);
    const prompt = this.state === "playing" && !this.tutorial ? this.droneHint() : "";
    this.hud.prompt!.hidden = !prompt;
    if (this.hud.prompt!.textContent !== prompt) this.hud.prompt!.textContent = prompt;
  }
}
