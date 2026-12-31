// Where things go on screen, for any window size (phone portrait or laptop landscape).
// The road sits in the lower part; the sky band above it holds the score (top left)
// and a reserved corner for the webcam preview (top right), so neither ever covers play.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Layout {
  W: number;
  H: number;
  portrait: boolean;
  cx: number;
  horizonY: number;
  groundY: number; // where the player's feet are
  lanePx: number; // one lane's width at the player
  hud: Rect; // score area, top left
  cam: Rect; // webcam preview area, top right (stage 3)
  camSmall: Rect; // smaller preview option
  prompt: { x: number; y: number; maxW: number }; // tutorial text, centred in the sky band
}

const CAM_DEPTH = 3.2; // camera distance behind the player, in lanes

export function makeLayout(W: number, H: number): Layout {
  const portrait = H > W * 1.05;
  const horizonY = Math.round(H * (portrait ? 0.34 : 0.3));
  const groundY = Math.round(H * (portrait ? 0.87 : 0.86));
  const lanePx = portrait ? W * 0.29 : Math.min(W * 0.17, H * 0.32);
  const m = Math.max(8, Math.round(Math.min(W, H) * 0.02));
  // Webcam box: 4:3, as large as fits in the sky band's right corner.
  const camW = Math.round(Math.min(portrait ? W * 0.34 : W * 0.2, (horizonY - m * 3) * (4 / 3), 280));
  const camH = Math.round((camW * 3) / 4);
  const cam = { x: W - camW - m, y: m, w: camW, h: camH };
  const sw = Math.round(camW * 0.6);
  const camSmall = { x: W - sw - m, y: m, w: sw, h: Math.round((sw * 3) / 4) };
  const hud = { x: m, y: m, w: Math.round(portrait ? W * 0.4 : Math.min(W * 0.2, 260)), h: Math.round(horizonY * 0.55) };
  return {
    W,
    H,
    portrait,
    cx: W / 2,
    horizonY,
    groundY,
    lanePx,
    hud,
    cam,
    camSmall,
    prompt: { x: W / 2, y: Math.round(horizonY - m * 1.5), maxW: Math.round(portrait ? W * 0.9 : W * 0.5) },
  };
}

/** Screen position and scale of a world point (x in lanes, y up in lanes, z ahead in lanes). */
export function project(L: Layout, x: number, y: number, z: number): { sx: number; sy: number; s: number } {
  const s = CAM_DEPTH / (Math.max(z, -CAM_DEPTH * 0.7) + CAM_DEPTH);
  return {
    sx: L.cx + x * L.lanePx * s,
    sy: L.horizonY + (L.groundY - L.horizonY) * s - y * L.lanePx * s,
    s,
  };
}

export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
