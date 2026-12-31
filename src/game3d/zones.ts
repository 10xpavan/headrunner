// Each zone is a differently coloured tunnel. Minimal and calm: a few flat, soft colours per zone.

export interface Zone {
  name: string;
  sky: number; // background and fog: the far end of the tunnel fades into this
  floor: number;
  wall: number;
  ceiling: number;
  block: number; // the walls you dive through
  ring: number; // thin glowing rings along the tunnel
  line: number; // lane lines on the floor
}

/** How far you run in each zone before the next one. */
export const ZONE_LENGTH = 800;

export function makeZones(): Zone[] {
  return [
    {
      name: "Dusk",
      sky: 0x1b1d3a,
      floor: 0x2a2d55,
      wall: 0x24274b,
      ceiling: 0x202344,
      block: 0xe9e7f7,
      ring: 0x8f9bff,
      line: 0x6f7cff,
    },
    {
      name: "Deep sea",
      sky: 0x0f2a33,
      floor: 0x18414c,
      wall: 0x143843,
      ceiling: 0x11313b,
      block: 0xe3f4f1,
      ring: 0x5fe0c8,
      line: 0x46c7b2,
    },
    {
      name: "Sunset",
      sky: 0x34192b,
      floor: 0x4c2538,
      wall: 0x432033,
      ceiling: 0x3a1c2e,
      block: 0xfbeee6,
      ring: 0xffa98a,
      line: 0xff8f7a,
    },
  ];
}
