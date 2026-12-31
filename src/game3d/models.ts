// Blocky voxel models built from boxes with pixel textures.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ObjKind, OpeningKind } from "../game/world";
import { CEIL } from "./camera";
import type { Textures } from "./textures";
import type { Zone } from "./zones";

export const LANE = 3.2 / 3; // world units between lane centres
export const TUNNEL_HALF = 1.75; // tunnel walls, either side

function mat(tex: THREE.Texture, repeatX = 1, repeatY = 1, extra: Partial<THREE.MeshLambertMaterialParameters> = {}) {
  const t = tex.clone();
  t.needsUpdate = true;
  t.repeat.set(repeatX, repeatY);
  return new THREE.MeshLambertMaterial({ map: t, ...extra });
}

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}

export interface Astronaut {
  root: THREE.Group; // moves with the player
  body: THREE.Group; // squash, stretch and slide pose
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  bubble: THREE.Mesh;
  magnetRing: THREE.Mesh;
  shadow: THREE.Mesh;
}

/** The blocky astronaut hero, seen from behind. About 1.15 tall. */
export function makeAstronaut(tx: Textures): Astronaut {
  const suit = mat(tx.suit);
  const boot = mat(tx.boot);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const limb = (x: number, y: number, w: number, h: number, withBoot: boolean) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    g.add(box(w, h, w, suit, 0, -h / 2, 0));
    if (withBoot) g.add(box(w * 1.1, 0.1, w * 1.25, boot, 0, -h + 0.05, -0.02));
    body.add(g);
    return g;
  };
  const legL = limb(-0.12, 0.42, 0.16, 0.42, true);
  const legR = limb(0.12, 0.42, 0.16, 0.42, true);
  body.add(box(0.44, 0.38, 0.28, suit, 0, 0.6, 0)); // torso
  body.add(box(0.46, 0.06, 0.3, boot, 0, 0.43, 0)); // orange belt
  const armL = limb(-0.29, 0.76, 0.13, 0.34, false);
  const armR = limb(0.29, 0.76, 0.13, 0.34, false);
  body.add(box(0.34, 0.32, 0.16, mat(tx.pack), 0, 0.62, 0.2)); // backpack (towards the camera)
  body.add(box(0.4, 0.36, 0.38, mat(tx.helmet), 0, 0.98, 0)); // helmet
  body.add(box(0.06, 0.12, 0.06, boot, 0.12, 1.21, 0.08)); // antenna
  body.add(box(0.09, 0.07, 0.09, new THREE.MeshBasicMaterial({ color: 0xff3fa4 }), 0.12, 1.3, 0.08)); // antenna light

  const bubble = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.85, 1),
    new THREE.MeshBasicMaterial({ color: 0x3ee0ff, transparent: true, opacity: 0.22, depthWrite: false }),
  );
  bubble.position.y = 0.6;
  bubble.visible = false;
  root.add(bubble);
  const magnetRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.75, 0.05, 4, 16),
    new THREE.MeshBasicMaterial({ color: 0xff4d4d, transparent: true, opacity: 0.7 }),
  );
  magnetRing.rotation.x = Math.PI / 2;
  magnetRing.position.y = 0.05;
  magnetRing.visible = false;
  root.add(magnetRing);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.6, 0.4),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  return { root, body, legL, legR, armL, armR, bubble, magnetRing, shadow };
}

/** Makes a fresh mesh for each pickup on the track (shared geometry and materials). Walls are drawn by makeGate. */
export function makeObjectFactory(tx: Textures) {
  const m = {
    coin: mat(tx.coin, 1, 1, { emissive: 0x553300 }),
    coinEdge: new THREE.MeshLambertMaterial({ color: 0xe0a100, emissive: 0x332000 }),
    shield: mat(tx.shield, 1, 1, { emissive: 0x0a3a44 }),
    magnet: mat(tx.magnet, 1, 1, { emissive: 0x3a0808 }),
    tip: new THREE.MeshLambertMaterial({ color: 0xe8ecff }),
  };
  return (kind: ObjKind): THREE.Object3D => {
    const g = new THREE.Group();
    switch (kind) {
      case "coin": {
        const c = new THREE.Group();
        c.add(box(0.36, 0.36, 0.07, m.coin));
        c.add(box(0.28, 0.44, 0.06, m.coinEdge));
        c.add(box(0.44, 0.28, 0.06, m.coinEdge));
        g.add(c);
        break;
      }
      case "shield":
        g.add(box(0.42, 0.42, 0.42, m.shield, 0, 0, 0));
        break;
      case "magnet":
        g.add(box(0.14, 0.4, 0.14, m.magnet, -0.16, 0, 0));
        g.add(box(0.14, 0.4, 0.14, m.magnet, 0.16, 0, 0));
        g.add(box(0.46, 0.14, 0.14, m.magnet, 0, -0.2, 0));
        g.add(box(0.14, 0.1, 0.14, m.tip, -0.16, 0.24, 0));
        g.add(box(0.14, 0.1, 0.14, m.tip, 0.16, 0.24, 0));
        break;
    }
    return g;
  };
}

// ---------- Zone skins: materials whose textures change when you enter a new zone.

type SkinKey = "floor" | "wall" | "ceiling" | "block";
const skinned: { m: THREE.MeshLambertMaterial; key: SkinKey; rx: number; ry: number }[] = [];

function skinMat(key: SkinKey, rx: number, ry: number, extra: Partial<THREE.MeshLambertMaterialParameters> = {}) {
  const m = new THREE.MeshLambertMaterial(extra);
  skinned.push({ m, key, rx, ry });
  return m;
}

/** Re-skin the tunnel and the walls of blocks for a zone. */
export function applyZone(z: Zone, track: Track): void {
  for (const s of skinned) {
    s.m.map?.dispose();
    const t = z[s.key].clone();
    t.needsUpdate = true;
    t.repeat.set(s.rx, s.ry);
    s.m.map = t;
    s.m.needsUpdate = true;
  }
  track.ringMat.color.setHex(z.ring);
  track.ringMat.emissive.setHex(z.ringGlow);
}

export interface Track {
  group: THREE.Group;
  floorMat: THREE.MeshLambertMaterial;
  railTex: THREE.Texture;
  wallMat: THREE.MeshLambertMaterial;
  ceilMat: THREE.MeshLambertMaterial;
  rings: THREE.InstancedMesh;
  ringMat: THREE.MeshLambertMaterial;
  ringGap: number;
}

/** A frame around the tunnel's cross-section: two posts and a top beam. */
export function frameGeometry(thick = 0.14, depth = 0.25): THREE.BufferGeometry {
  const post = (x: number) => new THREE.BoxGeometry(thick, CEIL, depth).translate(x, CEIL / 2, 0);
  const top = new THREE.BoxGeometry(TUNNEL_HALF * 2 + thick, thick, depth).translate(0, CEIL, 0);
  return mergeGeometries([post(-TUNNEL_HALF), post(TUNNEL_HALF), top])!;
}

/** The tunnel: tiled floor, glowing rails, walls with windows to space, a lit ceiling and ring frames. */
export function makeTrack(tx: Textures, length: number): Track {
  const group = new THREE.Group();
  const zMid = -length / 2 + 9; // starts behind the camera, even on tall phone screens
  const floorMat = skinMat("floor", 3, length / LANE);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(3.2, length), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = zMid;
  group.add(floor);
  const gutter = new THREE.MeshLambertMaterial({ color: 0x24206a });
  group.add(box(TUNNEL_HALF * 2, 0.1, length, gutter, 0, -0.06, zMid));
  const railMat = mat(tx.rail, length, 1, { emissive: 0x0a4050 });
  for (const x of [-1.66, 1.66]) group.add(box(0.14, 0.24, length, railMat, x, 0.12, zMid));

  // Walls face inwards; transparent window pixels let the stars and planets show through.
  const wallMat = skinMat("wall", length / 2, 1.5, { side: THREE.DoubleSide, alphaTest: 0.5 });
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(length, CEIL), wallMat);
    wall.rotation.y = side * Math.PI / 2;
    wall.position.set(side * TUNNEL_HALF, CEIL / 2, zMid);
    group.add(wall);
  }
  const ceilMat = skinMat("ceiling", 2, length / 2, { side: THREE.DoubleSide, emissive: 0x150c40 });
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(TUNNEL_HALF * 2, length), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, CEIL, zMid);
  group.add(ceil);

  const ringGap = 4;
  const ringMat = new THREE.MeshLambertMaterial({ color: 0x8c7dff, emissive: 0x2a1880 });
  const rings = new THREE.InstancedMesh(frameGeometry(0.12, 0.18), ringMat, Math.ceil(length / ringGap));
  group.add(rings);
  return { group, floorMat, railTex: railMat.map!, wallMat, ceilMat, rings, ringMat, ringGap };
}

// ---------- Walls of blocks with one opening

export const HIGH_GAP_BOTTOM = 0.5; // jump: blocked below this
export const HIGH_GAP_TOP = 2.3; // ...and above this
export const LOW_GAP_TOP = 0.8; // slide: open below this
const GATE_DEPTH = 0.5;
const BLOCK = 0.53; // size of one block on the wall's texture

/** Bright colour of each move, for the opening's outline and glow. */
export const MOVE_COLOR: Record<OpeningKind, number> = { gap: 0x4aa8ff, high: 0xff9a1f, low: 0xff3fa4 };

export interface GateModel {
  group: THREE.Group;
  cells: THREE.Mesh[]; // one per lane, floor to ceiling
  highBottom: THREE.Mesh;
  highTop: THREE.Mesh;
  lowTop: THREE.Mesh;
  bars: THREE.Mesh[]; // outline of the opening
  barMat: THREE.MeshBasicMaterial;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  color: THREE.Color;
  opening: { x: number; y0: number; y1: number };
  glowT: number; // seconds since it lit up (-1 = not lit)
  combo: number;
}

let haloTex: THREE.Texture | null = null;
function softGlowTexture(): THREE.Texture {
  if (haloTex) return haloTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  haloTex = new THREE.CanvasTexture(c);
  return haloTex;
}

export function makeGateFactory(tx: Textures) {
  const full = skinMat("block", 2, CEIL / BLOCK);
  const topHigh = skinMat("block", 2, (CEIL - HIGH_GAP_TOP) / BLOCK);
  const filler = skinMat("block", 0.3, CEIL / BLOCK);
  const barrier = mat(tx.barrier, 2, 1);
  const beam = mat(tx.beam, 2, 3);
  const cellW = LANE - 0.02;
  const unit = new THREE.BoxGeometry(1, 1, 1);
  return (): GateModel => {
    const group = new THREE.Group();
    const cells = [-1, 0, 1].map((l) => {
      const c = box(cellW, CEIL, GATE_DEPTH, full, l * LANE, CEIL / 2, 0);
      group.add(c);
      return c;
    });
    // Fill the strip between the outer lanes and the tunnel walls.
    const fw = TUNNEL_HALF - 1.5 * LANE + 0.02;
    for (const side of [-1, 1]) group.add(box(fw, CEIL, GATE_DEPTH, filler, side * (TUNNEL_HALF - fw / 2), CEIL / 2, 0));
    const highBottom = box(cellW, HIGH_GAP_BOTTOM, GATE_DEPTH, barrier, 0, HIGH_GAP_BOTTOM / 2, 0);
    const highTop = box(cellW, CEIL - HIGH_GAP_TOP, GATE_DEPTH, topHigh, 0, (CEIL + HIGH_GAP_TOP) / 2, 0);
    const lowTop = box(cellW, CEIL - LOW_GAP_TOP, GATE_DEPTH, beam, 0, (CEIL + LOW_GAP_TOP) / 2, 0);
    group.add(highBottom, highTop, lowTop);
    const barMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const bars = [0, 1, 2, 3].map(() => {
      const b = new THREE.Mesh(unit, barMat);
      group.add(b);
      return b;
    });
    const haloMat = new THREE.MeshBasicMaterial({
      map: softGlowTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
    halo.renderOrder = 5;
    group.add(halo);
    return {
      group, cells, highBottom, highTop, lowTop, bars, barMat, halo, haloMat,
      color: new THREE.Color(), opening: { x: 0, y0: 0, y1: CEIL }, glowT: -1, combo: 0,
    };
  };
}

/** Set a gate model up for a wall with its opening at `open` of the given kind. */
export function configureGate(g: GateModel, open: number, kind: OpeningKind): void {
  const x = open * LANE;
  g.cells.forEach((c, i) => (c.visible = i - 1 !== open));
  g.highBottom.visible = g.highTop.visible = kind === "high";
  g.lowTop.visible = kind === "low";
  for (const m of [g.highBottom, g.highTop, g.lowTop]) m.position.x = x;
  const y0 = kind === "high" ? HIGH_GAP_BOTTOM : 0;
  const y1 = kind === "high" ? HIGH_GAP_TOP : kind === "low" ? LOW_GAP_TOP : CEIL - 0.02;
  g.opening = { x, y0, y1 };
  g.color.setHex(MOVE_COLOR[kind]);
  g.glowT = -1;
  g.combo = 0;
  setGateGlow(g, 0);
}

/** Outline thickness and brightness: dim outline before you pass, a bright soft glow after a clean pass. */
export function setGateGlow(g: GateModel, glow: number, combo = 0): void {
  const { x, y0, y1 } = g.opening;
  const w = LANE - 0.02;
  const t = 0.07 + glow * (0.06 + Math.min(combo, 20) * 0.006);
  const z = GATE_DEPTH / 2 + 0.03;
  const [left, right, bottom, top] = g.bars as [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  left.scale.set(t, y1 - y0 + t, 0.06);
  left.position.set(x - w / 2, (y0 + y1) / 2, z);
  right.scale.copy(left.scale);
  right.position.set(x + w / 2, (y0 + y1) / 2, z);
  top.scale.set(w + t, t, 0.06);
  top.position.set(x, y1, z);
  bottom.scale.copy(top.scale);
  bottom.position.set(x, y0, z);
  bottom.visible = y0 > 0.01; // no bar on the floor
  // Dim: the move's colour at half strength. Lit: towards white-hot.
  g.barMat.color.copy(g.color).multiplyScalar(0.55 + 0.45 * Math.min(1, glow * 2)).lerp(new THREE.Color(0xffffff), glow * 0.5);
  const size = 1.25 + glow * Math.min(combo, 20) * 0.06;
  g.halo.scale.set(w * size * 1.6, (y1 - y0) * size + 0.6, 1);
  g.halo.position.set(x, (y0 + y1) / 2, z + 0.02);
  g.haloMat.color.copy(g.color);
  g.haloMat.opacity = glow * Math.min(1, 0.55 + combo * 0.03);
  g.halo.visible = g.haloMat.opacity > 0.005; // skip drawing it when unlit
}

/** Small blocks that burst out of the opening's edges on a clean pass. */
export class Sparks {
  mesh: THREE.InstancedMesh;
  private p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; c: THREE.Color }[] = [];
  private m = new THREE.Matrix4();
  constructor(private max = 220) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 0.07, 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }
  burst(x: number, y0: number, y1: number, z: number, color: THREE.Color, n: number): void {
    const w = LANE / 2;
    for (let i = 0; i < n && this.p.length < this.max; i++) {
      // Start on the outline, fly outwards and towards the camera.
      const side = i % 4;
      const u = Math.random();
      const px = side < 2 ? x + (side === 0 ? -w : w) : x - w + u * 2 * w;
      const py = side < 2 ? y0 + u * (y1 - y0) : side === 2 ? y1 : Math.max(y0, 0.05);
      const dx = px - x;
      const dy = py - (y0 + y1) / 2;
      const len = Math.hypot(dx, dy) || 1;
      const sp = 1.5 + Math.random() * 2.5;
      this.p.push({
        x: px, y: py, z,
        vx: (dx / len) * sp, vy: (dy / len) * sp + 1, vz: 2 + Math.random() * 4,
        life: 0.5 + Math.random() * 0.4,
        c: color.clone().lerp(new THREE.Color(0xffffff), Math.random() * 0.5),
      });
    }
  }
  update(dt: number, scroll: number): void {
    this.p = this.p.filter((q) => (q.life -= dt) > 0);
    this.p.forEach((q, i) => {
      q.vy -= 6 * dt;
      q.x += q.vx * dt;
      q.y = Math.max(0.03, q.y + q.vy * dt);
      q.z += (q.vz + scroll) * dt;
      const s = Math.min(1, q.life * 2.5);
      this.m.makeScale(s, s, s).setPosition(q.x, q.y, q.z);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, q.c);
    });
    this.mesh.count = this.p.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  clear(): void {
    this.p = [];
    this.mesh.count = 0;
  }
}

/** Streaks along the tunnel that appear as you go faster. */
export class SpeedLines {
  mesh: THREE.InstancedMesh;
  private items: { x: number; y: number; z: number; len: number }[] = [];
  private m = new THREE.Matrix4();
  private mat: THREE.MeshBasicMaterial;
  constructor(count = 40) {
    this.mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.025, 0.025, 1), this.mat, count);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) this.items.push(this.spawn(-Math.random() * 30));
  }
  private spawn(z: number) {
    // Around the edges of the tunnel (walls and ceiling), never through the middle where the openings are.
    const onCeil = Math.random() < 0.35;
    const x = onCeil ? (Math.random() * 2 - 1) * (TUNNEL_HALF - 0.1) : (Math.random() < 0.5 ? -1 : 1) * (TUNNEL_HALF - 0.08);
    const y = onCeil ? CEIL - 0.08 : 0.3 + Math.random() * (CEIL - 0.5);
    return { x, y, z, len: 1 + Math.random() * 2.5 };
  }
  update(dt: number, speed: number, strength: number): void {
    this.mat.opacity = strength * 0.55;
    this.mesh.visible = strength > 0.01;
    this.items.forEach((q, i) => {
      q.z += speed * 1.6 * dt;
      if (q.z > 4) Object.assign(q, this.spawn(-30 - Math.random() * 6));
      const len = q.len * (0.5 + strength);
      this.m.makeScale(1, 1, len).setPosition(q.x, q.y, q.z);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Bright, cheerful starfield with coloured stars. */
export function makeStars(count = 700): THREE.Points {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const palette = [0xffffff, 0xffffff, 0xbff6ff, 0xffc2e8, 0xfff2a8, 0xc8b8ff].map((c) => new THREE.Color(c));
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (Math.random() - 0.5) * 160;
    pos[i * 3 + 1] = Math.random() * 70 - 8;
    pos[i * 3 + 2] = -Math.random() * 160 + 10;
    const c = palette[Math.floor(Math.random() * palette.length)]!;
    col.set([c.r, c.g, c.b], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return new THREE.Points(
    geo,
    new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, fog: false }),
  );
}

/** A big blocky planet in the sky. */
export function makePlanet(radius: number, color: number, ring = false): THREE.Group {
  const g = new THREE.Group();
  g.add(
    new THREE.Mesh(
      new THREE.IcosahedronGeometry(radius, 1),
      new THREE.MeshLambertMaterial({ color, flatShading: true, emissive: new THREE.Color(color).multiplyScalar(0.25), fog: false }),
    ),
  );
  if (ring) {
    const r = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 1.6, radius * 0.12, 3, 24),
      new THREE.MeshLambertMaterial({ color: 0xffe08a, flatShading: true, fog: false }),
    );
    r.rotation.x = Math.PI / 2.4;
    g.add(r);
  }
  return g;
}
