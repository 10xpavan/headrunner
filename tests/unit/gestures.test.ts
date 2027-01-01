import { test, expect } from "bun:test";
import { GestureDetector, type FaceSample, type Gesture } from "../../src/head/gestures";

// A fake face: eyes 0.12 apart, centred at (cx, cy), rotated by tiltDeg (negative = player's left).
function face(t: number, cx = 0.5, cy = 0.45, tiltDeg = 0): FaceSample {
  const a = (tiltDeg * Math.PI) / 180;
  const half = 0.06;
  const dx = Math.cos(a) * half;
  const dy = Math.sin(a) * half;
  const ey = cy - 0.02;
  return {
    t,
    noseX: cx,
    noseY: ey + 0.06,
    eyeAX: cx - dx,
    eyeAY: ey - dy,
    eyeBX: cx + dx,
    eyeBY: ey + dy,
  };
}

type Pose = { cx?: number; cy?: number; tilt?: number };
/** Run a list of [durationMs, pose] steps at 30 fps with optional noise. */
function run(det: GestureDetector, steps: [number, Pose][], noise = 0): { t: number; g: Gesture }[] {
  const out: { t: number; g: Gesture }[] = [];
  let t = 0;
  let seed = 1;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * noise;
  for (const [dur, p] of steps) {
    const end = t + dur;
    for (; t < end; t += 33) {
      const s = face(t, (p.cx ?? 0.5) + rnd(), (p.cy ?? 0.45) + rnd(), (p.tilt ?? 0) + rnd() * 50);
      for (const g of det.update(s)) out.push({ t, g });
    }
  }
  return out;
}
const names = (r: { g: Gesture }[]) => r.map((e) => e.g);

test("still face: no gestures", () => {
  const d = new GestureDetector();
  expect(run(d, [[5000, {}]], 0.002)).toEqual([]);
});

test("tilt left fires one left, held tilt does not repeat", () => {
  const d = new GestureDetector({ mode: "tilt" });
  expect(names(run(d, [[1000, {}], [1500, { tilt: -20 }], [800, {}]]))).toEqual(["left"]);
});

test("tilt right, back, right again fires twice", () => {
  const d = new GestureDetector({ mode: "tilt" });
  const r = run(d, [[1000, {}], [400, { tilt: 20 }], [400, {}], [400, { tilt: 20 }], [400, {}]]);
  expect(names(r)).toEqual(["right", "right"]);
});

test("small tilt below threshold does nothing", () => {
  const d = new GestureDetector({ mode: "tilt" });
  expect(run(d, [[1000, {}], [1000, { tilt: -7 }], [500, {}]])).toEqual([]);
});

test("lean mode: lean left and right", () => {
  const d = new GestureDetector({ mode: "lean" });
  const r = run(d, [[1000, {}], [400, { cx: 0.44 }], [400, {}], [400, { cx: 0.56 }], [400, {}]]);
  expect(names(r)).toEqual(["left", "right"]);
});

test("lean mode ignores tilt, tilt mode ignores lean", () => {
  expect(run(new GestureDetector({ mode: "lean" }), [[1000, {}], [500, { tilt: -20 }], [500, {}]])).toEqual([]);
  expect(run(new GestureDetector({ mode: "tilt" }), [[1000, {}], [500, { cx: 0.42 }], [500, {}]])).toEqual([]);
});

test("quick move up is a jump, and coming back down is not a slide", () => {
  const d = new GestureDetector();
  const r = run(d, [[1000, {}], [300, { cy: 0.41 }], [1000, {}]]);
  expect(names(r)).toEqual(["jump"]);
});

test("quick move down is a slide, coming back up is not a jump", () => {
  const d = new GestureDetector();
  const r = run(d, [[1000, {}], [300, { cy: 0.49 }], [1000, {}]]);
  expect(names(r)).toEqual(["slide"]);
});

test("slow drift down (slouching) does not slide", () => {
  const d = new GestureDetector();
  const steps: [number, Pose][] = [[1000, {}]];
  for (let i = 1; i <= 60; i++) steps.push([100, { cy: 0.45 + i * 0.001 }]);
  expect(run(d, steps)).toEqual([]);
});

test("jump then slide in a row both register", () => {
  const d = new GestureDetector();
  const r = run(d, [[1000, {}], [300, { cy: 0.41 }], [500, {}], [300, { cy: 0.49 }], [500, {}]]);
  expect(names(r)).toEqual(["jump", "slide"]);
});

test("higher sensitivity catches smaller moves", () => {
  const steps: [number, Pose][] = [[1000, {}], [500, { tilt: -9 }], [500, {}]];
  expect(run(new GestureDetector({ sensitivity: 1 }), steps)).toEqual([]);
  expect(names(run(new GestureDetector({ sensitivity: 1.6 }), steps))).toEqual(["left"]);
});

test("recalibrate adopts a new resting position", () => {
  const d = new GestureDetector({ mode: "tilt" });
  run(d, [[1000, {}]]);
  d.recalibrate();
  // Now resting tilted 10 degrees; a further 15 to the left should fire, returning to 10 should not fire right.
  const r: Gesture[] = [];
  let t = 2000;
  for (const [dur, tilt] of [[800, -10], [400, -28], [600, -10]] as const) {
    for (const end = t + dur; t < end; t += 33) r.push(...d.update(face(t, 0.5, 0.45, tilt)));
  }
  expect(r).toEqual(["left"]);
});

test("losing the face clears state without errors", () => {
  const d = new GestureDetector();
  run(d, [[1000, {}]]);
  d.lost();
  expect(d.debug.tracking).toBe(false);
  expect(d.update(face(5000))).toEqual([]);
});

test("started slightly tilted, then sat straight: both directions still work after a moment", () => {
  const d = new GestureDetector({ mode: "tilt" });
  // Rests at -9 degrees while calibrating, then sits straight (that is +9 from the old rest: below the trigger).
  const r = run(d, [[600, { tilt: -9 }], [5000, {}], [400, { tilt: -20 }], [600, {}], [400, { tilt: 20 }], [600, {}]]);
  expect(names(r)).toEqual(["left", "right"]);
});

test("a held lean in tilt mode is not mistaken for anything", () => {
  const d = new GestureDetector({ mode: "tilt" });
  expect(run(d, [[1000, {}], [4000, { cx: 0.44 }], [1000, {}]])).toEqual([]);
});

test("swing-back past centre after a tilt is not read as the opposite move", () => {
  const d = new GestureDetector({ mode: "tilt" });
  // Tilt left, swing back overshooting to +15 degrees briefly (just past the 13 trigger), then settle.
  const r = run(d, [[1000, {}], [300, { tilt: -20 }], [66, {}], [200, { tilt: 15 }], [800, {}]]);
  expect(names(r)).toEqual(["left"]);
});

test("a deliberate quick left-then-right still works", () => {
  const d = new GestureDetector({ mode: "tilt" });
  const r = run(d, [[1000, {}], [300, { tilt: -20 }], [66, {}], [300, { tilt: 25 }], [800, {}]]);
  expect(names(r)).toEqual(["left", "right"]);
});

test("swing-back up after a slide is not read as a jump", () => {
  const d = new GestureDetector();
  // Slide (down 0.04), back up overshooting by 0.03 (1.25x the jump trigger), then settle.
  const r = run(d, [[1000, {}], [300, { cy: 0.49 }], [400, { cy: 0.42 }], [800, {}]]);
  expect(names(r)).toEqual(["slide"]);
});

test("small head bobs no longer trigger jump or slide", () => {
  const d = new GestureDetector();
  // 0.022 = 0.18 eye widths: triggered with the old setting (0.16), not with the new one (0.22).
  const r = run(d, [[1000, {}], [250, { cy: 0.428 }], [600, {}], [250, { cy: 0.472 }], [600, {}]]);
  expect(r).toEqual([]);
});

test("up/down sensitivity is separate from left/right", () => {
  const steps: [number, Pose][] = [[1000, {}], [250, { cy: 0.428 }], [600, {}]];
  expect(run(new GestureDetector({ sensitivity: 2 }), steps)).toEqual([]);
  expect(names(run(new GestureDetector({ vertSensitivity: 1.5 }), steps))).toEqual(["jump"]);
});

test("the owner's missed slide (rebuilt from a real trace at 66.5-66.9 s) now counts", () => {
    const d = new GestureDetector();
  // Trace samples at 66.5, 66.7, 66.8, 66.9 s: 0.04, 0.295, 0.42, 0.50 eye widths (frames: 6, 3, 3).
  const pts = [0.04, 0.295, 0.42, 0.5].map((v) => 0.45 + v * 0.12);
  const frames = [6, 3, 3];
  const r: Gesture[] = [];
  let t = 0;
  for (; t < 1000; t += 33) r.push(...d.update(face(t)));
  for (let i = 0; i < 3; i++)
    for (let k = 0; k < frames[i]!; k++, t += 33)
      r.push(...d.update(face(t, 0.5, pts[i]! + ((pts[i + 1]! - pts[i]!) * k) / frames[i]!)));
  for (const end = t + 500; t < end; t += 33) r.push(...d.update(face(t, 0.5, pts[3]!)));
  expect(r).toEqual(["slide"]);
});

test("the same gentle move upwards is still not a jump (up unchanged)", () => {
  const d = new GestureDetector();
  // Trace samples at 66.5, 66.7, 66.8, 66.9 s: 0.04, 0.295, 0.42, 0.50 eye widths (frames: 6, 3, 3).
  const pts = [0.04, 0.295, 0.42, 0.5].map((v) => 0.45 - v * 0.12);
  const frames = [6, 3, 3];
  const r: Gesture[] = [];
  let t = 0;
  for (; t < 1000; t += 33) r.push(...d.update(face(t)));
  for (let i = 0; i < 3; i++)
    for (let k = 0; k < frames[i]!; k++, t += 33)
      r.push(...d.update(face(t, 0.5, pts[i]! + ((pts[i + 1]! - pts[i]!) * k) / frames[i]!)));
  for (const end = t + 500; t < end; t += 33) r.push(...d.update(face(t, 0.5, pts[3]!)));
  expect(r).toEqual([]);
});

test("down is 10% easier than up", () => {
  // 0.025 = 0.208 eye widths: past the down line (0.22 / 1.1 = 0.2), short of the up line (0.22).
  expect(names(run(new GestureDetector(), [[1000, {}], [250, { cy: 0.475 }], [800, {}]]))).toEqual(["slide"]);
  expect(run(new GestureDetector(), [[1000, {}], [250, { cy: 0.425 }], [800, {}]])).toEqual([]);
});

test("recentring while moving waits until the head is steady", () => {
  const d = new GestureDetector({ mode: "tilt" });
  run(d, [[1000, {}]]);
  d.recalibrate();
  // Head swings through -20 while recentring, then settles straight: rest must be straight, not tilted.
  const r: Gesture[] = [];
  let t = 2000;
  for (const [dur, tilt] of [[100, -5], [100, -12], [200, -20], [100, -10], [700, 0], [400, -20], [600, 0], [400, 20], [600, 0]] as const)
    for (const end = t + dur; t < end; t += 33) r.push(...d.update(face(t, 0.5, 0.45, tilt)));
  expect(r).toEqual(["left", "right"]);
});

test("after a device switch the resting position is kept", () => {
  const d = new GestureDetector({ mode: "tilt" });
  const r = run(d, [[1000, {}], [300, { tilt: 20 }]]);
  d.softReset();
  let t = 1400;
  const out: Gesture[] = names(r);
  for (const [dur, tilt] of [[600, 0], [400, -20], [600, 0]] as const)
    for (const end = t + dur; t < end; t += 33) out.push(...d.update(face(t, 0.5, 0.45, tilt)));
  expect(out).toEqual(["right", "left"]);
});

test("a resting position stuck far off-centre heals itself after holding still", () => {
  const d = new GestureDetector({ mode: "tilt" });
  // Rest captured at +16 degrees (e.g. a bad first reading), then the player sits straight and still.
  const r: Gesture[] = [];
  let t = 0;
  for (const [dur, tilt] of [[400, 16], [5000, 0], [400, 20], [700, 0], [400, -20], [700, 0]] as const)
    for (const end = t + dur; t < end; t += 33) r.push(...d.update(face(t, 0.5, 0.45, tilt)));
  // Sitting straight first reads as one left (0 is 16 left of the bad rest); after 4 s it heals and both work.
  expect(r).toEqual(["left", "right", "left"]);
});

// ---- Position control (the game's default)

function lanesOver(det: GestureDetector, steps: [number, Pose][]): number[] {
  const seen: number[] = [];
  let t = 0;
  for (const [dur, p] of steps)
    for (const end = t + dur; t < end; t += 33) {
      det.update(face(t, p.cx ?? 0.5, p.cy ?? 0.45, p.tilt ?? 0));
      if (seen[seen.length - 1] !== det.lane) seen.push(det.lane);
    }
  return seen;
}

test("position control: head left, centre or right picks the lane directly", () => {
  const d = new GestureDetector({ mode: "tilt", position: true });
  // Far left to far right in one movement, without stopping in the middle.
  const lanes = lanesOver(d, [[500, {}], [600, { tilt: -10 }], [600, { tilt: 0 }], [600, { tilt: 10 }], [600, { tilt: -10 }]]);
  expect(lanes).toEqual([0, -1, 0, 1, -1]);
});

test("position control: holding a side lane stays there (no drift back to centre)", () => {
  const d = new GestureDetector({ mode: "tilt", position: true });
  lanesOver(d, [[500, {}], [8000, { tilt: 9 }]]);
  expect(d.lane).toBe(1);
});

test("position control: wobbling near the edge of a lane does not flicker", () => {
  const d = new GestureDetector({ mode: "tilt", position: true });
  const steps: [number, Pose][] = [[500, {}]];
  for (let i = 0; i < 12; i++) steps.push([150, { tilt: i % 2 ? 5.5 : 8.5 }]);
  const lanes = lanesOver(d, steps);
  expect(lanes).toEqual([0, 1]);
});

test("position control: jump and slide still work while holding a side lane", () => {
  const d = new GestureDetector({ mode: "tilt", position: true });
  const moves = run(d, [[500, {}], [600, { tilt: -10 }], [200, { tilt: -10, cy: 0.33 }], [700, { tilt: -10 }], [200, { tilt: -10, cy: 0.57 }], [700, { tilt: -10 }]]).map((e) => e.g);
  expect(moves).toEqual(["left", "jump", "slide"]);
  expect(d.lane).toBe(-1);
});

// ---- Nods (tipping the head back or forward, without moving the face up or down)

/** Like face(), but the nose tip moves relative to the eyes: positive = nose lower (looking down). */
function nodFace(t: number, nod: number): FaceSample {
  const f = face(t);
  return { ...f, noseY: f.noseY + nod };
}

function runNod(det: GestureDetector, steps: [number, number][]): Gesture[] {
  const out: Gesture[] = [];
  let t = 0;
  for (const [dur, nod] of steps)
    for (const end = t + dur; t < end; t += 33) out.push(...det.update(nodFace(t, nod)));
  return out;
}

test("a quick nod up (head tipped back) jumps, a nod down slides", () => {
  const d = new GestureDetector();
  // Eye width is 0.12, so 0.02 is ~0.17 eye widths: a ~20° nod.
  expect(runNod(d, [[500, 0], [150, -0.02], [700, 0], [150, 0.022], [700, 0]])).toEqual(["jump", "slide"]);
});

test("a slow nod (looking up at the screen top) does nothing", () => {
  const d = new GestureDetector();
  const steps: [number, number][] = [[500, 0]];
  for (let i = 1; i <= 30; i++) steps.push([100, -0.025 * (i / 30)]);
  steps.push([1000, -0.025]);
  expect(runNod(d, steps)).toEqual([]);
});

test("tilting left and right does not count as a nod", () => {
  const d = new GestureDetector();
  const moves = run(d, [[500, {}], [300, { tilt: -16 }], [500, {}], [300, { tilt: 16 }], [500, {}]]).map((e) => e.g);
  expect(moves).toEqual(["left", "right"]);
});

import { tunedSensitivity, TILT_DEG, MIN_TILT_DEG } from "../../src/head/gestures";

test("the tilt trigger is fitted to how far each player naturally tilts", () => {
  // A small natural tilt (10°) puts the trigger at ~6.5°, held at the 7° floor.
  expect(TILT_DEG / tunedSensitivity(10, 12, 1)).toBeCloseTo(MIN_TILT_DEG, 1);
  // A medium tilt (15°): trigger near 2/3 of it, the smaller side counts.
  expect(TILT_DEG / tunedSensitivity(15, 30, 1)).toBeCloseTo(9.75, 1);
  // A big tilt (30°): stays at the normal 13° (never harder than the default).
  expect(tunedSensitivity(30, 30, 1)).toBe(1);
  // Never makes it harder than what the player already has (e.g. after "Make it easier").
  expect(tunedSensitivity(30, 30, 1.4)).toBe(1.4);
  expect(tunedSensitivity(0, 20, 1.2)).toBe(1.2);
});

import { OneEuro, SampleSmoother } from "../../src/head/gestures";

test("dim-light smoothing calms jitter at rest but keeps up with a real tilt", () => {
  const f = new OneEuro(1.2, 0.05);
  // Grainy picture: tilt readings jumping ±2° around 0 at 30 frames a second.
  let rng = 1;
  const noise = () => ((rng = (rng * 16807) % 2147483647) / 2147483647 - 0.5) * 4;
  const raw: number[] = [], out: number[] = [];
  for (let i = 0; i < 90; i++) {
    const n = noise();
    const v = f.filter(n, i * 33);
    if (i > 10) (raw.push(n), out.push(v));
  }
  const sd = (a: number[]) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  expect(sd(out)).toBeLessThan(sd(raw) * 0.5); // the wobble is at least halved
  // A real 20° tilt made in 200 ms: the smoothed value passes 13° within about 100 ms of the raw one.
  let rawAt = -1, smoothAt = -1;
  for (let i = 0; i < 30; i++) {
    const t = (90 + i) * 33;
    const raw = Math.min(20, (i * 33 / 200) * 20);
    const v = f.filter(raw, t);
    if (rawAt < 0 && raw > 13) rawAt = t;
    if (smoothAt < 0 && v > 13) smoothAt = t;
  }
  expect(smoothAt).toBeGreaterThan(0);
  expect(smoothAt - rawAt).toBeLessThanOrEqual(100);
});

test("the smoother keeps every point of a face sample, including the steadier tilt", () => {
  const sm = new SampleSmoother();
  const s = { t: 0, noseX: 0.5, noseY: 0.4, eyeAX: 0.45, eyeAY: 0.3, eyeBX: 0.55, eyeBY: 0.3, roll: 3 };
  expect(sm.smooth(s)).toEqual(s); // the first sample passes through
  const next = sm.smooth({ ...s, t: 33, roll: 5 });
  expect(next.roll).toBeGreaterThan(3);
  expect(next.roll).toBeLessThan(5);
});
