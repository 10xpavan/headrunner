// Turns a stream of face positions into game gestures: left, right, jump, slide.
// Pure logic with no browser APIs, so it can be unit tested with fake data.

export type Gesture = "left" | "right" | "jump" | "slide";
export type LateralMode = "tilt" | "lean";

/** One video frame's face points, in MIRRORED normalised coords (0..1, x grows to the player's right, y grows down). */
export interface FaceSample {
  t: number; // milliseconds
  noseX: number;
  noseY: number;
  eyeAX: number; // the two outer eye corners, in any order
  eyeAY: number;
  eyeBX: number;
  eyeBY: number;
}

export interface GestureSettings {
  mode: LateralMode;
  /** 0.5 (needs big moves) .. 2 (tiny moves). Scales all thresholds. */
  sensitivity: number;
}

export const DEFAULT_SETTINGS: GestureSettings = { mode: "tilt", sensitivity: 1 };

// Base thresholds at sensitivity 1. Distances are in "eye widths" so they work at any distance from the camera.
const TILT_DEG = 13;
const LEAN = 0.3;
const VERT = 0.16;
const VERT_SPEED = 1.3; // eye widths per second
const RELEASE = 0.5; // must come back under this fraction of the threshold before the same gesture fires again
const VERT_COOLDOWN_MS = 350;
const CALIBRATION_FRAMES = 8;
const BASELINE_ADAPT_MS = 3000; // slowly follows the player's resting position when they are still

export interface GestureDebug {
  tracking: boolean;
  calibrated: boolean;
  tilt: number; // degrees from rest, negative = left
  lean: number; // eye widths from rest, negative = left
  vert: number; // eye widths from rest, negative = up
  vertSpeed: number; // eye widths per second, negative = up
  tiltThreshold: number;
  leanThreshold: number;
  vertThreshold: number;
}

interface Features {
  x: number;
  y: number;
  tilt: number;
  eye: number;
}

function features(s: FaceSample): Features {
  const leftEyeFirst = s.eyeAX <= s.eyeBX;
  const lx = leftEyeFirst ? s.eyeAX : s.eyeBX;
  const ly = leftEyeFirst ? s.eyeAY : s.eyeBY;
  const rx = leftEyeFirst ? s.eyeBX : s.eyeAX;
  const ry = leftEyeFirst ? s.eyeBY : s.eyeAY;
  const eye = Math.hypot(rx - lx, ry - ly) || 1e-6;
  // Head tilted to the player's left drops the screen-left eye, so the angle goes negative.
  const tilt = (Math.atan2(ry - ly, rx - lx) * 180) / Math.PI;
  return { x: s.noseX, y: (ly + ry + s.noseY) / 3, tilt, eye };
}

export class GestureDetector {
  settings: GestureSettings;
  private base: Features | null = null;
  private calib: Features[] = [];
  private lateralLatch: "none" | "left" | "right" = "none";
  private vertLatch: "none" | "up" | "down" = "none";
  private lastVertGestureT = -Infinity;
  private lastLateralGestureT = -Infinity;
  private lastT = -Infinity;
  private history: { t: number; vert: number }[] = [];
  debug: GestureDebug = {
    tracking: false,
    calibrated: false,
    tilt: 0,
    lean: 0,
    vert: 0,
    vertSpeed: 0,
    tiltThreshold: TILT_DEG,
    leanThreshold: LEAN,
    vertThreshold: VERT,
  };

  constructor(settings: Partial<GestureSettings> = {}) {
    this.settings = { ...DEFAULT_SETTINGS, ...settings };
  }

  /** Forget the resting position; the next few frames become the new one. */
  recalibrate(): void {
    this.base = null;
    this.calib = [];
    this.lateralLatch = "none";
    this.vertLatch = "none";
    this.history = [];
    this.debug.calibrated = false;
  }

  /** Call when no face is visible. */
  lost(): void {
    this.debug.tracking = false;
    this.lateralLatch = "none";
    this.vertLatch = "none";
    this.history = [];
  }

  /** Feed one frame. Returns the gestures that fired on this frame (usually none). */
  update(s: FaceSample): Gesture[] {
    const out: Gesture[] = [];
    const f = features(s);
    const dt = Math.max(0, Math.min(200, s.t - this.lastT));
    this.lastT = s.t;
    this.debug.tracking = true;

    if (!this.base) {
      this.calib.push(f);
      if (this.calib.length < CALIBRATION_FRAMES) return out;
      const n = this.calib.length;
      const avg = (k: keyof Features) => this.calib.reduce((a, c) => a + c[k], 0) / n;
      this.base = { x: avg("x"), y: avg("y"), tilt: avg("tilt"), eye: avg("eye") };
      this.calib = [];
      this.debug.calibrated = true;
    }
    const b = this.base;

    const k = Math.max(0.25, this.settings.sensitivity);
    const tiltThr = TILT_DEG / k;
    const leanThr = LEAN / k;
    const vertThr = VERT / k;
    const speedThr = VERT_SPEED / k;

    const eye = (f.eye + b.eye) / 2;
    const tilt = f.tilt - b.tilt;
    const lean = (f.x - b.x) / eye;
    const vert = (f.y - b.y) / eye;

    // Vertical speed over the last ~120 ms.
    this.history.push({ t: s.t, vert });
    while (this.history.length > 2 && s.t - this.history[0]!.t > 120) this.history.shift();
    const h0 = this.history[0]!;
    const span = s.t - h0.t;
    const vertSpeed = span > 0 ? ((vert - h0.vert) / span) * 1000 : 0;

    Object.assign(this.debug, {
      tilt,
      lean,
      vert,
      vertSpeed,
      tiltThreshold: tiltThr,
      leanThreshold: leanThr,
      vertThreshold: vertThr,
    });

    // ---- Left / right: fire once when the threshold is crossed, then wait for a return towards rest.
    const lateral = this.settings.mode === "tilt" ? tilt / tiltThr : lean / leanThr; // 1 = threshold
    if (this.lateralLatch === "none") {
      if (lateral <= -1) {
        out.push("left");
        this.lateralLatch = "left";
        this.lastLateralGestureT = s.t;
      } else if (lateral >= 1) {
        out.push("right");
        this.lateralLatch = "right";
        this.lastLateralGestureT = s.t;
      }
    } else if (Math.abs(lateral) < RELEASE) {
      this.lateralLatch = "none";
    } else if (this.lateralLatch === "left" && lateral >= 1) {
      out.push("right");
      this.lateralLatch = "right";
    } else if (this.lateralLatch === "right" && lateral <= -1) {
      out.push("left");
      this.lateralLatch = "left";
    }

    // ---- Jump / slide: a quick vertical move past the threshold. Must be mostly vertical, not a lean.
    const vertDominant = Math.abs(vert) > Math.abs(lean) * 0.8;
    const sinceVert = s.t - this.lastVertGestureT;
    if (this.vertLatch === "none") {
      if (sinceVert > VERT_COOLDOWN_MS && vertDominant) {
        if (vert <= -vertThr && vertSpeed <= -speedThr) {
          out.push("jump");
          this.vertLatch = "up";
          this.lastVertGestureT = s.t;
        } else if (vert >= vertThr && vertSpeed >= speedThr) {
          out.push("slide");
          this.vertLatch = "down";
          this.lastVertGestureT = s.t;
        }
      }
    } else if (Math.abs(vert) < vertThr * RELEASE) {
      this.vertLatch = "none";
    }

    // ---- Slowly follow the resting position while the player is steady and not mid-move.
    // This copes with slouching, and with starting off-centre then sitting straight.
    // It covers anything short of a trigger, so an off-centre rest always corrects itself.
    const still =
      this.lateralLatch === "none" &&
      this.vertLatch === "none" &&
      Math.abs(lateral) < 1 &&
      Math.abs(vert) < vertThr &&
      Math.abs(vertSpeed) < speedThr * 0.3 &&
      sinceVert > 800 &&
      s.t - this.lastLateralGestureT > 800;
    if (still && dt > 0) {
      const a = Math.min(1, dt / BASELINE_ADAPT_MS);
      b.x += (f.x - b.x) * a;
      b.y += (f.y - b.y) * a;
      b.tilt += (f.tilt - b.tilt) * a;
      b.eye += (f.eye - b.eye) * a;
    }

    return out;
  }
}
