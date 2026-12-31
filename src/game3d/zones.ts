// Each zone is a differently coloured tunnel. Textures are 16x16 pixels drawn in code (original art).

import * as THREE from "three";
import { pixelTexture } from "./textures";

export interface Zone {
  name: string;
  sky: number; // background and fog colour
  ring: number; // ring frames along the tunnel
  ringGlow: number;
  floor: THREE.CanvasTexture;
  wall: THREE.CanvasTexture; // tunnel walls (transparent window pixels show space)
  ceiling: THREE.CanvasTexture;
  block: THREE.CanvasTexture; // the blocks that walls of the track are built from
}

/** How far you run in each zone before the next one. */
export const ZONE_LENGTH = 800;

const pick = (rnd: () => number, a: string[]) => a[Math.floor(rnd() * a.length)]!;

function windowWall(frame: string, edge: string, body: string[]) {
  return pixelTexture((x, y, r) => {
    if (x >= 4 && x <= 11 && y >= 5 && y <= 10) return "rgba(0,0,0,0)";
    if ((x === 3 || x === 12) && y >= 4 && y <= 11) return frame;
    if ((y === 4 || y === 11) && x >= 3 && x <= 12) return frame;
    if (y === 0 || y === 15) return edge;
    return pick(r, body);
  });
}

export function makeZones(): Zone[] {
  const station: Zone = {
    name: "SPACE STATION",
    sky: 0x1a1150,
    ring: 0x8c7dff,
    ringGlow: 0x2a1880,
    floor: pixelTexture((x, y, r) => {
      if (x === 0 || x === 15) return "#7fe3ff";
      if (y === 0) return "#5d5fc4";
      if ((x === 2 || x === 13) && (y === 2 || y === 13)) return "#a7a9ff";
      return pick(r, ["#3a3c8f", "#3a3c8f", "#3f4199", "#36388a"]);
    }),
    wall: windowWall("#ffd1ea", "#3ee0ff", ["#5a3fd0", "#5a3fd0", "#6247d8", "#5238c4"]),
    ceiling: pixelTexture((x, y, r) => {
      if (x >= 6 && x <= 9) return y % 4 === 0 ? "#ffffff" : "#bff6ff";
      if (x === 0 || x === 15) return "#2a1f78";
      return pick(r, ["#3b2c9e", "#3b2c9e", "#4232a8", "#352792"]);
    }),
    block: pixelTexture((x, y, r) => {
      if (x === 0 || y === 0) return "#9fd8ff";
      if (x === 15 || y === 15) return "#1d3a9a";
      if (x >= 6 && x <= 9 && y >= 6 && y <= 9) return x === 6 || y === 6 ? "#16307e" : "#7ff0ff";
      return pick(r, ["#3a6cf0", "#3a6cf0", "#4579f5", "#3262e0"]);
    }, 16, 11),
  };
  const asteroid: Zone = {
    name: "ASTEROID BELT",
    sky: 0x2b1236,
    ring: 0xffa45c,
    ringGlow: 0x5a2200,
    floor: pixelTexture((x, y, r) => {
      if (x === 0 || x === 15) return "#ffb347";
      if (y === 0) return "#7a4a3a";
      return pick(r, ["#5b3a33", "#5b3a33", "#654038", "#4e322c", "#6d4a3e"]);
    }, 16, 3),
    wall: windowWall("#ffcf7a", "#ff8a3d", ["#7a4b3a", "#7a4b3a", "#86553f", "#6b4033", "#5e3a30"]),
    ceiling: pixelTexture((x, y, r) => {
      if (x >= 6 && x <= 9) return y % 4 === 0 ? "#fff2c2" : "#ffc861";
      return pick(r, ["#4a2e2a", "#4a2e2a", "#553530", "#3f2724"]);
    }, 16, 5),
    block: pixelTexture((x, y, r) => {
      if (x === 0 || y === 0) return "#c98a5e";
      if (x === 15 || y === 15) return "#3a2018";
      const crater = Math.hypot(x - 10, y - 5) < 2.2 || Math.hypot(x - 5, y - 11) < 1.6;
      if (crater) return "#5a3324";
      return pick(r, ["#9a6244", "#9a6244", "#a86d4c", "#8a573c", "#b0784f"]);
    }, 16, 13),
  };
  const candy: Zone = {
    name: "CANDY PLANET",
    sky: 0x4a1f78,
    ring: 0xffe066,
    ringGlow: 0x664400,
    floor: pixelTexture((x, y) => {
      if (x === 0 || x === 15) return "#ffffff";
      return (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0 ? "#7ff5c8" : "#c8fff0";
    }),
    wall: windowWall("#ffffff", "#ffe066", ["#ff7ac8", "#ff7ac8", "#ff8ad0", "#f56cbe"]),
    ceiling: pixelTexture((x, y, r) => {
      if (x >= 6 && x <= 9) return y % 4 === 0 ? "#ffffff" : "#fff59a";
      return pick(r, ["#b88cff", "#b88cff", "#c49aff", "#ad80f5"]);
    }, 16, 9),
    block: pixelTexture((x, y) => {
      if (x === 0 || y === 0) return "#ffffff";
      if (x === 15 || y === 15) return "#c2408a";
      return Math.floor((x + y) / 3) % 2 === 0 ? "#ff5fb8" : "#fff0f8";
    }),
  };
  return [station, asteroid, candy];
}
