// Each zone is a differently coloured neon tunnel.

export interface Zone {
  name: string;
  sky: number; // background and fog: the far end of the tunnel fades into this
  panel: number; // dark base colour of the tunnel panels
  accentA: number; // neon grid on the floor, alternate rings
  accentB: number; // neon grid on walls and ceiling, lane lines, other rings
  gateLow: number; // gate panels: gradient from bottom...
  gateHigh: number; // ...to top
  lines: number; // speed lines
}

/** How far you run in each zone before the next one. */
export const ZONE_LENGTH = 800;

export function makeZones(): Zone[] {
  return [
    {
      name: "NEON CITY",
      sky: 0x0a0620,
      panel: 0x120a30,
      accentA: 0xff2fd6,
      accentB: 0x29c8ff,
      gateLow: 0x6a2cff,
      gateHigh: 0xff3fa4,
      lines: 0x9be8ff,
    },
    {
      name: "LAVA CORE",
      sky: 0x1a0505,
      panel: 0x220806,
      accentA: 0xff6a00,
      accentB: 0xffc21f,
      gateLow: 0xd8241f,
      gateHigh: 0xff9a1f,
      lines: 0xffd08a,
    },
    {
      name: "AURORA",
      sky: 0x02141a,
      panel: 0x041e24,
      accentA: 0x2bff9a,
      accentB: 0xa36bff,
      gateLow: 0x14b8a6,
      gateHigh: 0x8b5cf6,
      lines: 0xb6ffe0,
    },
  ];
}
