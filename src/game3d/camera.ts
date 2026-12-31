// Places the 3D camera behind the runner so that, on any screen shape:
// the horizon sits at a fixed height (the sky band above holds the score and webcam window),
// the player's feet sit near the bottom, and all three lanes fit the width.
// Pure maths (no WebGL), so it can be unit tested.

import * as THREE from "three";
import { makeLayout, type Layout } from "../game/layout";

export const ROAD_HALF = 1.6; // half the road width, in world units (one lane = 1)

export interface CameraFit {
  layout: Layout;
  dist: number;
  height: number;
  pitch: number; // radians, looking down
}

const FEET_AT = 0.86; // player's feet at 86% of the screen height

function place(cam: THREE.PerspectiveCamera, dist: number, pitch: number, feetAngle: number): number {
  const height = dist * Math.tan(feetAngle);
  cam.position.set(0, height, dist);
  cam.rotation.set(-pitch, 0, 0);
  cam.updateMatrixWorld(true);
  return height;
}

/** World point to screen pixels. */
export function toScreen(cam: THREE.PerspectiveCamera, W: number, H: number, x: number, y: number, z: number) {
  const v = new THREE.Vector3(x, y, z).project(cam);
  return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H, behind: v.z > 1 };
}

export function fitCamera(cam: THREE.PerspectiveCamera, W: number, H: number): CameraFit {
  const layout = makeLayout(W, H);
  const aspect = W / H;
  cam.aspect = aspect;
  cam.fov = layout.portrait ? 62 : 58;
  cam.near = 0.1;
  cam.far = 200;
  cam.updateProjectionMatrix();
  const t = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  // Horizon height on screen sets the pitch; feet height sets the camera's angle down to the player.
  const hf = layout.horizonY / H;
  const pitch = Math.atan((0.5 - hf) * 2 * t);
  const feetAngle = pitch + Math.atan((FEET_AT - 0.5) * 2 * t);
  // Find the distance where the road's edges at the player sit at the wanted screen width.
  const want = layout.portrait ? 0.96 : Math.min(0.48, (layout.lanePx * 3.2) / W);
  let lo = 1;
  let hi = 40;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    place(cam, mid, pitch, feetAngle);
    const l = toScreen(cam, W, H, -ROAD_HALF, 0, 0).x;
    const r = toScreen(cam, W, H, ROAD_HALF, 0, 0).x;
    if ((r - l) / W > want) lo = mid;
    else hi = mid;
  }
  const dist = (lo + hi) / 2;
  const height = place(cam, dist, pitch, feetAngle);
  return { layout, dist, height, pitch };
}
