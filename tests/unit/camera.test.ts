import { test, expect } from "bun:test";
import * as THREE from "three";
import { fitCamera, toScreen, ROAD_HALF, CEIL } from "../../src/game3d/camera";
import { overlaps, type Rect } from "../../src/game/layout";
import { JUMP_HEIGHT, Z_FAR } from "../../src/game/world";

const SIZES: [number, number][] = [
  [360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [768, 1024],
  [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 965], [1920, 1080], [2560, 1300],
];

// Screen box of a world box (x0..x1, y0..y1, at depth zAhead..zAhead+depth). World z ahead = -three z.
function screenBox(cam: THREE.PerspectiveCamera, W: number, H: number, x0: number, x1: number, y0: number, y1: number, z: number, depth = 0.6): Rect {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const zz of [z, z + depth]) {
    const p = toScreen(cam, W, H, x, y, -zz);
    xs.push(p.x);
    ys.push(p.y);
  }
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

test("score and webcam corner never overlap obstacles, coins or the player, on any screen", () => {
  const problems = new Set<string>();
  for (const [W, H] of SIZES) {
    const cam = new THREE.PerspectiveCamera();
    const { layout } = fitCamera(cam, W, H);
    const boxes: Rect[] = [];
    for (const lane of [-1, 0, 1]) {
      // Openings (up to 2.5 high for a jump gap) and coins, from a few steps ahead to the far end of the tunnel.
      // (Once a wall is right on top of you it fills the whole screen, by design.)
      for (let z = 3; z <= Z_FAR; z += 0.5) boxes.push(screenBox(cam, W, H, lane - 0.5, lane + 0.5, 0, 2.5, z));
      // The player at the top of a jump (1.25 up, 1.2 tall), squashed and stretched a little.
      boxes.push(screenBox(cam, W, H, lane - 0.4, lane + 0.4, 0, JUMP_HEIGHT + 1.35, -0.3, 0.6));
    }
    for (const b of boxes) {
      if (overlaps(b, layout.cam)) problems.add(`${W}x${H}: webcam corner overlaps play`);
      if (overlaps(b, layout.hud)) problems.add(`${W}x${H}: score overlaps play`);
    }
  }
  expect([...problems]).toEqual([]);
});

test("the camera is always inside the tunnel, under the ceiling", () => {
  for (const [W, H] of SIZES) {
    const cam = new THREE.PerspectiveCamera();
    const f = fitCamera(cam, W, H);
    expect(f.height).toBeLessThan(CEIL - 0.3);
  }
});

test("all three lanes fit on screen and the player is near the bottom", () => {
  for (const [W, H] of SIZES) {
    const cam = new THREE.PerspectiveCamera();
    fitCamera(cam, W, H);
    const l = toScreen(cam, W, H, -ROAD_HALF, 0, 0);
    const r = toScreen(cam, W, H, ROAD_HALF, 0, 0);
    expect(l.x).toBeGreaterThanOrEqual(0);
    expect(r.x).toBeLessThanOrEqual(W);
    expect(l.y / H).toBeGreaterThan(0.66);
    expect(l.y / H).toBeLessThan(0.92);
  }
});
