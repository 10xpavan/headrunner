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
  /** Optional steadier head tilt in degrees (from whole-eye centres), same sign as the eye-corner angle. */
  roll?: number;
}

// ---- Smoothing for dim light (owner, 2027-01-01: tilts were poor in dim places). A "One Euro" filter: strong
// smoothing while still (calms the grainy-picture jitter), almost none during a quick move (no added delay).
export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(private minCutoff: number, private beta: number, private dCutoff = 1) {}
  private static alpha(cutoff: number, dt: number): number {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(v: number, tMs: number): number {
    if (this.x === null) {
      this.x = v;
      this.t = tMs;
      return v;
    }
    const dt = Math.max(1e-3, (tMs - this.t) / 1000);
    this.t = tMs;
    const d = (v - this.x) / dt;
    this.dx += OneEuro.alpha(this.dCutoff, dt) * (d - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += OneEuro.alpha(cutoff, dt) * (v - this.x);
    return this.x;
  }
  reset(): void {
    this.x = null;
    this.dx = 0;
  }
}

/** Smooths every point of a face sample (positions in screen units, tilt in degrees). */
export class SampleSmoother {
  private pos = Array.from({ length: 6 }, () => new OneEuro(1.2, 20));
  private roll = new OneEuro(1.2, 0.05);
  smooth(s: FaceSample): FaceSample {
    const k = ["noseX", "noseY", "eyeAX", "eyeAY", "eyeBX", "eyeBY"] as const;
    const out = { ...s };
    k.forEach((key, i) => (out[key] = this.pos[i]!.filter(s[key], s.t)));
    if (s.roll !== undefined) out.roll = this.roll.filter(s.roll, s.t);
    return out;
  }
  reset(): void {
    this.pos.forEach((f) => f.reset());
    this.roll.reset();
  }
}

export interface GestureSettings {
  mode: LateralMode;
  /** 0.5 (needs big moves) .. 2 (tiny moves). Scales the left/right thresholds. */
  sensitivity: number;
  /** Position control: head left/centre/right puts you in that lane. Off = one lane per tilt gesture. */
  position?: boolean;
  /** Same scale, for jump and slide. */
  vertSensitivity: number;
}

export const DEFAULT_SETTINGS: GestureSettings = { mode: "tilt", sensitivity: 1, vertSensitivity: 1, position: false };

// Position control (the game's default): where the head is picks the lane directly.
// Enter a side lane past 55% of the gesture threshold; come back to the centre lane below 35%.
// The gap between the two is the dead zone that stops flickering between lanes.
export const POS_ENTER = 0.55;
export const POS_LEAVE = 0.35;
const POS_CONFIRM_MS = 60; // a new lane must hold this long

// Base thresholds at sensitivity 1. Distances are in "eye widths" so they work at any distance from the camera.
export const TILT_DEG = 13;
/** Personal tuning (owner, 2027-01-01: tilts weren't recognised on phones, where people tilt less). */
export const MIN_TILT_DEG = 7; // never more sensitive than this (natural wobble stays well below)
const TUNE_SHARE = 0.65; // trigger at about two-thirds of the player's natural tilt
/** Phones start a bit more sensitive (about 10°): held close and low, people tilt less to keep seeing the screen. */
export const PHONE_SENSITIVITY = 1.3;

/** Sensitivity that puts the trigger at ~2/3 of the player's natural tilt (peaks in degrees, from the practice).
 *  Only ever makes it easier than `current`, and never below MIN_TILT_DEG. */
export function tunedSensitivity(peakLeft: number, peakRight: number, current: number): number {
  const natural = Math.min(Math.abs(peakLeft), Math.abs(peakRight));
  if (!(natural > 0)) return current;
  const thr = Math.min(TILT_DEG, Math.max(MIN_TILT_DEG, natural * TUNE_SHARE));
  return Math.max(current, +(TILT_DEG / thr).toFixed(2));
}
const LEAN = 0.3;
// Up/down raised after first real-camera test (the owner: up/down too sensitive at 0.16 / 1.3; left/right perfect).
const VERT = 0.22;
// Nodding (owner, 2026-12-31: "up and down tilts are not working properly"). A nod barely moves the face, so the
// change in nose-below-eyes distance is added in. A ~20° nod up changes it by ~0.14 eye widths; x1.3 plus the small
// face movement reaches the threshold.
const NOD_WEIGHT = 1.3;
const VERT_SPEED = 1.7; // eye widths per second
const RELEASE = 0.5; // must come back under this fraction of the threshold before the same gesture fires again
const VERT_COOLDOWN_MS = 350;
// After a move, the head often swings back past centre. For this long after returning,
// the opposite move needs a bigger motion, so the swing-back is not read as a move.
const BOUNCE_MS = 450;
const BOUNCE_FACTOR = 1.6;
// Down (slide) only, after the owner's test: the bar crossed the line but slides were missed, because people
// slow down as they reach the bottom of a duck, so the speed was low by the time the line was crossed.
// A slide counts if the head was moving fast at any point in the last 300 ms, and the line is 10% easier.
// the owner's real ducks peaked at ~1.3 eye widths/s versus 1.7 needed, so down needs 0.65x the speed (slouching is ~0.1).
const DOWN_SENS_BOOST = 1.1;
const DOWN_SPEED_FACTOR = 0.65;
const DOWN_SPEED_WINDOW_MS = 300;
// If the head stays perfectly steady in one pose this long, that pose is the new rest (no move fires).
// Heals a resting position that got stuck far off-centre. Nobody holds a game move this long.
const HOLD_ADOPT_MS = 4000;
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
  /** Nod: how far the nose tip sits below the eye line, in eye widths (smaller = looking up). Ignores sideways tilt. */
  nod: number;
}

function features(s: FaceSample): Features {
  const leftEyeFirst = s.eyeAX <= s.eyeBX;
  const lx = leftEyeFirst ? s.eyeAX : s.eyeBX;
  const ly = leftEyeFirst ? s.eyeAY : s.eyeBY;
  const rx = leftEyeFirst ? s.eyeBX : s.eyeAX;
  const ry = leftEyeFirst ? s.eyeBY : s.eyeAY;
  const eye = Math.hypot(rx - lx, ry - ly) || 1e-6;
  // Head tilted to the player's left drops the screen-left eye, so the angle goes negative.
  const tilt = s.roll ?? (Math.atan2(ry - ly, rx - lx) * 180) / Math.PI;
  const ux = (rx - lx) / eye;
  const uy = (ry - ly) / eye;
  const nod = ((s.noseX - (lx + rx) / 2) * -uy + (s.noseY - (ly + ry) / 2) * ux) / eye;
  return { x: s.noseX, y: (ly + ry + s.noseY) / 3, tilt, eye, nod };
}

export class GestureDetector {
  settings: GestureSettings;
  private base: Features | null = null;
  private calib: Features[] = [];
  private lateralLatch: "none" | "left" | "right" = "none";
  private vertLatch: "none" | "up" | "down" = "none";
  private lastVertGestureT = -Infinity;
  private lastLateralGestureT = -Infinity;
  private lateralRelease = { t: -Infinity, from: "none" as "none" | "left" | "right" };
  private vertRelease = { t: -Infinity, from: "none" as "none" | "up" | "down" };
  private lastT = -Infinity;
  private history: { t: number; vert: number; lean: number }[] = [];
  private speeds: { t: number; v: number }[] = [];
  private hold: { t: number; f: Features } | null = null;
  /** Position control: the lane the head is in (-1 left, 0 centre, 1 right). */
  lane = 0;
  private laneCandidate = 0;
  private laneCandidateT = 0;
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
    this.speeds = [];
    this.debug.calibrated = false;
    this.lane = this.laneCandidate = 0;
  }

  /** Clear moves in progress but keep the resting position (e.g. after the tracker switches device). */
  softReset(): void {
    // Latches stay as they are, so a move being held isn't counted a second time.
    this.history = [];
    this.speeds = [];
  }

  /** Call when no face is visible. */
  lost(): void {
    this.debug.tracking = false;
    this.lateralLatch = "none";
    this.vertLatch = "none";
    this.history = [];
    this.speeds = [];
  }

  /** Feed one frame. Returns the gestures that fired on this frame (usually none). */
  update(s: FaceSample): Gesture[] {
    const out: Gesture[] = [];
    const f = features(s);
    const dt = Math.max(0, Math.min(200, s.t - this.lastT));
    this.lastT = s.t;
    this.debug.tracking = true;

    if (!this.base) {
      // Only accept a resting position while the head is steady; if it moves, start collecting again.
      const first = this.calib[0];
      if (first) {
        const e = (first.eye + f.eye) / 2;
        const moved =
          Math.abs(f.tilt - first.tilt) > 3 || Math.abs(f.x - first.x) / e > 0.08 || Math.abs(f.y - first.y) / e > 0.08;
        if (moved) this.calib = [];
      }
      this.calib.push(f);
      if (this.calib.length < CALIBRATION_FRAMES) return out;
      const n = this.calib.length;
      const avg = (k: keyof Features) => this.calib.reduce((a, c) => a + c[k], 0) / n;
      this.base = { x: avg("x"), y: avg("y"), tilt: avg("tilt"), eye: avg("eye"), nod: avg("nod") };
      this.calib = [];
      this.debug.calibrated = true;
    }
    const b = this.base;

    const k = Math.max(0.25, this.settings.sensitivity);
    const kv = Math.max(0.25, this.settings.vertSensitivity ?? 1);
    const tiltThr = TILT_DEG / k;
    const leanThr = LEAN / k;
    const vertThr = VERT / kv;
    const speedThr = VERT_SPEED / kv;

    const eye = (f.eye + b.eye) / 2;
    const tilt = f.tilt - b.tilt;
    const lean = (f.x - b.x) / eye;
    // Up/down = moving the head up/down plus nodding it (tipping back or forward), so both styles work.
    const vert = (f.y - b.y) / eye + NOD_WEIGHT * (f.nod - b.nod);

    // Vertical speed over the last ~120 ms.
    this.history.push({ t: s.t, vert, lean });
    while (this.history.length > 2 && s.t - this.history[0]!.t > 120) this.history.shift();
    const h0 = this.history[0]!;
    const span = s.t - h0.t;
    const vertSpeed = span > 0 ? ((vert - h0.vert) / span) * 1000 : 0;
    this.speeds.push({ t: s.t, v: vertSpeed });
    while (this.speeds.length > 1 && s.t - this.speeds[0]!.t > DOWN_SPEED_WINDOW_MS) this.speeds.shift();
    const peakDownSpeed = this.speeds.reduce((m, e) => Math.max(m, e.v), 0);

    Object.assign(this.debug, {
      tilt,
      lean,
      vert,
      vertSpeed,
      tiltThreshold: tiltThr,
      leanThreshold: leanThr,
      vertThreshold: vertThr,
    });

    const lateral = this.settings.mode === "tilt" ? tilt / tiltThr : lean / leanThr; // 1 = threshold
    const position = !!this.settings.position;
    if (position) {
      // ---- Position control: pick the lane from where the head is, with a dead zone and a short confirm.
      let want = this.lane;
      if (lateral <= -POS_ENTER) want = -1;
      else if (lateral >= POS_ENTER) want = 1;
      else if (Math.abs(lateral) <= POS_LEAVE) want = 0;
      if (want !== this.laneCandidate) {
        this.laneCandidate = want;
        this.laneCandidateT = s.t;
      }
      if (want !== this.lane && s.t - this.laneCandidateT >= POS_CONFIRM_MS) {
        // Entering a side lane also counts as a "left"/"right" move (for practice and the camera window).
        if (want === -1) out.push("left");
        if (want === 1) out.push("right");
        this.lane = want;
        this.lastLateralGestureT = s.t;
      }
    }
    // ---- Left / right gestures: fire once when the threshold is crossed, then wait for a return towards rest.
    const bouncing = s.t - this.lateralRelease.t < BOUNCE_MS;
    const needLeft = bouncing && this.lateralRelease.from === "right" ? BOUNCE_FACTOR : 1;
    const needRight = bouncing && this.lateralRelease.from === "left" ? BOUNCE_FACTOR : 1;
    if (position) {
      // (lanes handled above)
    } else if (this.lateralLatch === "none") {
      if (lateral <= -needLeft) {
        out.push("left");
        this.lateralLatch = "left";
        this.lastLateralGestureT = s.t;
      } else if (lateral >= needRight) {
        out.push("right");
        this.lateralLatch = "right";
        this.lastLateralGestureT = s.t;
      }
    } else if (Math.abs(lateral) < RELEASE) {
      this.lateralRelease = { t: s.t, from: this.lateralLatch };
      this.lateralLatch = "none";
    }

    // ---- Jump / slide: a quick vertical move past the threshold. Must be mostly vertical, not a lean.
    // With position control the head may rest off to one side, so compare with sideways movement just now.
    const leanNow = position ? lean - h0.lean : lean;
    const vertDominant = Math.abs(vert) > Math.abs(leanNow) * 0.8;
    const sinceVert = s.t - this.lastVertGestureT;
    const vBouncing = s.t - this.vertRelease.t < BOUNCE_MS;
    const needUp = vBouncing && this.vertRelease.from === "down" ? BOUNCE_FACTOR : 1;
    const needDown = vBouncing && this.vertRelease.from === "up" ? BOUNCE_FACTOR : 1;
    if (this.vertLatch === "none") {
      if (sinceVert > VERT_COOLDOWN_MS && vertDominant) {
        if (vert <= -vertThr * needUp && vertSpeed <= -speedThr) {
          out.push("jump");
          this.vertLatch = "up";
          this.lastVertGestureT = s.t;
        } else if (vert >= (vertThr / DOWN_SENS_BOOST) * needDown && peakDownSpeed >= speedThr * DOWN_SPEED_FACTOR) {
          out.push("slide");
          this.vertLatch = "down";
          this.lastVertGestureT = s.t;
        }
      }
    } else if (Math.abs(vert) < vertThr * RELEASE) {
      this.vertRelease = { t: s.t, from: this.vertLatch };
      this.vertLatch = "none";
    }

    // ---- Steady in one pose for a long time: adopt it as the rest.
    const h = this.hold;
    const steady =
      h &&
      Math.abs(f.tilt - h.f.tilt) < 3 &&
      Math.abs(f.x - h.f.x) / eye < 0.08 &&
      Math.abs(f.y - h.f.y) / eye < 0.08 &&
      Math.abs(f.nod - h.f.nod) < 0.06;
    if (!steady) this.hold = { t: s.t, f };
    else if (
      s.t - h.t > HOLD_ADOPT_MS &&
      // With position control, holding a side lane is normal; only a stuck up/down rest is healed.
      ((!position && Math.abs(lateral) >= RELEASE) || Math.abs(vert) >= vertThr * RELEASE)
    ) {
      this.base = position ? { ...b, y: f.y, eye: f.eye, nod: f.nod } : { ...f };
      this.lateralLatch = "none";
      this.vertLatch = "none";
      this.lateralRelease = { t: -Infinity, from: "none" };
      this.vertRelease = { t: -Infinity, from: "none" };
      this.hold = { t: s.t, f };
      return out;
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
      // With position control, only follow sideways drift while in the centre lane's quiet zone,
      // so holding a side lane never slowly turns into "centre".
      if (!position || (this.lane === 0 && Math.abs(lateral) < POS_LEAVE)) {
        b.x += (f.x - b.x) * a;
        b.tilt += (f.tilt - b.tilt) * a;
      }
      b.y += (f.y - b.y) * a;
      b.eye += (f.eye - b.eye) * a;
      b.nod += (f.nod - b.nod) * a;
    }

    return out;
  }
}
