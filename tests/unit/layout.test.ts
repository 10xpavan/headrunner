import { test, expect } from "bun:test";
import { makeLayout, project, overlaps, type Rect } from "../../src/game/layout";
import { JUMP_HEIGHT } from "../../src/game/world";

// Common screens: phones in portrait, laptops and tablets in landscape.
const SIZES: [number, number][] = [
  [360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [768, 1024],
  [1024, 768], [1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 965], [1920, 1080], [2560, 1300],
];

// The biggest things that can be on screen: the tallest objects (wall 1.6, beam top 1.35, coins at 1.5)
// anywhere on the road, and the player at the top of a jump.
function playBoxes(W: number, H: number): Rect[] {
  const L = makeLayout(W, H);
  const out: Rect[] = [];
  for (const lane of [-1, 0, 1]) {
    for (let z = -1; z <= 42; z += 0.5) {
      const a = project(L, lane - 0.5, 0, z);
      const b = project(L, lane + 0.5, 1.7, z);
      out.push({ x: a.sx, y: b.sy, w: b.sx - a.sx, h: a.sy - b.sy });
    }
    // Player at the peak of a jump, 1.1 tall plus head room.
    const p = project(L, lane - 0.4, 0, 0);
    const q = project(L, lane + 0.4, JUMP_HEIGHT + 1.3, 0);
    out.push({ x: p.sx, y: q.sy, w: q.sx - p.sx, h: p.sy - q.sy });
  }
  return out;
}

test("webcam corner and score never overlap the road, obstacles, coins or player", () => {
  const problems: string[] = [];
  for (const [W, H] of SIZES) {
    const L = makeLayout(W, H);
    for (const box of playBoxes(W, H)) {
      if (overlaps(box, L.cam)) problems.push(`${W}x${H}: webcam box overlaps play`);
      if (overlaps(box, L.hud)) problems.push(`${W}x${H}: score overlaps play`);
    }
    if (overlaps(L.cam, L.hud)) problems.push(`${W}x${H}: webcam overlaps score`);
  }
  expect([...new Set(problems)]).toEqual([]);
});

test("webcam box is a usable size and stays on screen", () => {
  for (const [W, H] of SIZES) {
    const L = makeLayout(W, H);
    expect(L.cam.w).toBeGreaterThanOrEqual(100);
    expect(L.cam.x).toBeGreaterThanOrEqual(0);
    expect(L.cam.x + L.cam.w).toBeLessThanOrEqual(W);
    expect(L.cam.y + L.cam.h).toBeLessThan(L.horizonY);
  }
});

test("the road fits the screen width", () => {
  for (const [W, H] of SIZES) {
    const L = makeLayout(W, H);
    const left = project(L, -1.5, 0, 0).sx;
    const right = project(L, 1.5, 0, 0).sx;
    expect(left).toBeGreaterThanOrEqual(-1);
    expect(right).toBeLessThanOrEqual(W + 1);
  }
});
