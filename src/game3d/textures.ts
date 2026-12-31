// Crisp 16x16 pixel textures, drawn in code (original art, so no licence worries, and tiny downloads).
// Nearest-neighbour filtering keeps every pixel sharp, block-game style.

import * as THREE from "three";
import { Rng } from "../game/rng";

export type PixelFn = (x: number, y: number, rnd: () => number) => string;

export function pixelTexture(fn: PixelFn, size = 16, seed = 7): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  const r = new Rng(seed);
  const rnd = () => r.next();
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      ctx.fillStyle = fn(x, y, rnd);
      ctx.fillRect(x, y, 1, 1);
    }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestMipmapNearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const pick = (rnd: () => number, a: string[]) => a[Math.floor(rnd() * a.length)]!;

// One colour per action: orange = jump, magenta = slide, blue = dodge.
export const PALETTE = {
  jump: "#ff9a1f",
  slide: "#ff3fa4",
  dodge: "#3b7bff",
  coin: "#ffd23f",
  shield: "#3ee0ff",
  magnet: "#ff4d4d",
};

export function makeTextures() {
  return {
    // Station floor: one tile per lane, purple-blue panels with bright edges and rivets.
    floor: pixelTexture((x, y, r) => {
      if (x === 0 || x === 15) return "#7fe3ff";
      if (y === 0) return "#5d5fc4";
      if ((x === 2 || x === 13) && (y === 2 || y === 13)) return "#a7a9ff";
      return pick(r, ["#3a3c8f", "#3a3c8f", "#3f4199", "#36388a"]);
    }),
    // Side rail: glowing cyan stripe on a dark frame.
    rail: pixelTexture((x, y) => (y >= 6 && y <= 9 ? (x % 4 === 0 ? "#bff6ff" : "#3ee0ff") : y % 15 === 0 ? "#8c8fe0" : "#2b2d70")),
    // Jump barrier: orange and dark hazard stripes.
    barrier: pixelTexture((x, y, r) => {
      if (y === 0 || y === 15) return "#ffe08a";
      return Math.floor((x + y) / 4) % 2 === 0 ? pick(r, ["#ff9a1f", "#ffa733"]) : "#3a1d00";
    }),
    // Slide beam: hot magenta with white chevrons.
    beam: pixelTexture((x, y, r) => {
      if (y === 0 || y === 15) return "#ffd1ea";
      const chevron = Math.abs((x % 8) - 4) === Math.abs(y - 8) % 8 && y > 3 && y < 12;
      return chevron ? "#ffffff" : pick(r, ["#ff3fa4", "#ff52ad", "#f23596"]);
    }),
    // Dodge wall: bright blue tech block with a light frame and a window.
    wall: pixelTexture((x, y, r) => {
      if (x === 0 || y === 0 || x === 15 || y === 15) return "#a9c6ff";
      if (x === 1 || y === 1 || x === 14 || y === 14) return "#1f4fd1";
      if (x >= 5 && x <= 10 && y >= 5 && y <= 10) return x === 5 || y === 5 ? "#0b1d5c" : "#7ff0ff";
      return pick(r, ["#3b7bff", "#3b7bff", "#4a86ff", "#3372f0"]);
    }),
    // Tunnel wall: violet panels with a window (transparent pixels show space behind).
    tunnelWall: pixelTexture((x, y, r) => {
      if (x >= 4 && x <= 11 && y >= 5 && y <= 10) return "rgba(0,0,0,0)";
      if ((x === 3 || x === 12) && y >= 4 && y <= 11) return "#ffd1ea";
      if ((y === 4 || y === 11) && x >= 3 && x <= 12) return "#ffd1ea";
      if (y === 0 || y === 15) return "#3ee0ff";
      return pick(r, ["#5a3fd0", "#5a3fd0", "#6247d8", "#5238c4"]);
    }),
    // Tunnel ceiling: panels with a strip of lights.
    ceiling: pixelTexture((x, y, r) => {
      if (x >= 6 && x <= 9) return y % 4 === 0 ? "#ffffff" : "#bff6ff";
      if (x === 0 || x === 15) return "#2a1f78";
      return pick(r, ["#3b2c9e", "#3b2c9e", "#4232a8", "#352792"]);
    }),
    coin: pixelTexture((x, y) => {
      const d = Math.hypot(x - 7.5, y - 7.5);
      if (d > 7.6) return "#c98a00";
      if (d > 6.2) return "#e0a100";
      if ((x === 5 || x === 6) && y >= 4 && y <= 8) return "#fff6c2";
      return "#ffd23f";
    }),
    // Astronaut suit: white with soft shading pixels, cheerful orange trim added in the model.
    suit: pixelTexture((x, y, r) => pick(r, ["#f4f6ff", "#f4f6ff", "#e6eaff", "#ffffff"])),
    pack: pixelTexture((x, y, r) => {
      if (y >= 3 && y <= 5 && x >= 3 && x <= 12) return x % 3 === 0 ? "#bff6ff" : "#3ee0ff";
      if (x === 0 || x === 15 || y === 0 || y === 15) return "#6b72b8";
      return pick(r, ["#9aa3dd", "#8f98d4", "#a3abe3"]);
    }),
    helmet: pixelTexture((x, y, r) => (y === 15 ? "#ff9a1f" : pick(r, ["#ffffff", "#f4f6ff", "#eef1ff"]))),
    boot: pixelTexture((x, y, r) => pick(r, ["#ff9a1f", "#ff8a0a", "#ffa733"])),
    shield: pixelTexture((x, y) => {
      if (x === 0 || y === 0 || x === 15 || y === 15) return "#bff6ff";
      if ((x >= 7 && x <= 8) || (y >= 7 && y <= 8)) return "#ffffff";
      return "#3ee0ff";
    }),
    magnet: pixelTexture((x, y) => {
      if (y <= 3) return "#e8ecff";
      if (x === 0 || x === 15) return "#b02020";
      return "#ff4d4d";
    }),
  };
}

export type Textures = ReturnType<typeof makeTextures>;
