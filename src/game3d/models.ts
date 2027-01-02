// The 3D models for the neon hyperspace tunnel: tunnel, gates with one opening, the ship, pickups and effects.
// Everything is built from simple shapes and small textures drawn in code (no downloads).

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { ObjKind, OpeningKind } from "../game/world";
import { CEIL } from "./camera";
import type { Zone } from "./zones";

export const LANE = 3.2 / 3; // world units between lane centres
export const TUNNEL_HALF = 1.75; // tunnel walls, either side

// Heights as drawn. The ship cruises at SHIP_Y; a jump lifts it through a high gap, a slide drops it under a low one.
export const SHIP_Y = 0.85;
export const SHIP_JUMP_Y = 1.8;
export const SHIP_SLIDE_Y = 0.32;
export const HIGH_GAP_BOTTOM = 1.1; // jump: blocked below this
export const HIGH_GAP_TOP = 2.5; // ...and above this
export const LOW_GAP_TOP = 0.68; // slide: open below this
const GATE_DEPTH = 0.4;

/** Bright colour of each move: the opening's outline, arrow and glow. */
export const MOVE_COLOR: Record<OpeningKind, number> = { gap: 0xffffff, high: 0xffd23f, low: 0xff4fd8 };

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  return mesh;
}

function canvasTexture(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// ---------- Zone colours: materials that recolour when you enter a new zone.

type Recolor = (z: Zone) => void;
const recolors: Recolor[] = [];

/** Recolour the tunnel, rings and gates for a zone. */
export function applyZone(z: Zone): void {
  for (const r of recolors) r(z);
}

// ---------- Tunnel

export interface Track {
  group: THREE.Group;
  gridMats: THREE.MeshLambertMaterial[];
  rings: THREE.InstancedMesh;
  ringGap: number;
}

/** A frame around the tunnel's cross-section: two posts and a top beam. */
export function frameGeometry(thick: number, depth: number): THREE.BufferGeometry {
  const post = (x: number) => new THREE.BoxGeometry(thick, CEIL, depth).translate(x, CEIL / 2, 0);
  const top = new THREE.BoxGeometry(TUNNEL_HALF * 2 + thick, thick, depth).translate(0, CEIL, 0);
  return mergeGeometries([post(-TUNNEL_HALF), post(TUNNEL_HALF), top])!;
}

/** Neon grid: bright lines on black, used as a glow map. */
function gridTexture(): THREE.CanvasTexture {
  return canvasTexture(128, (g, s) => {
    g.fillStyle = "#000";
    g.fillRect(0, 0, s, s);
    g.fillStyle = "#fff";
    g.fillRect(0, 0, s, 3);
    g.fillRect(0, 0, 3, s);
    g.fillStyle = "#ffffff33";
    g.fillRect(0, s / 2, s, 1);
    g.fillRect(s / 2, 0, 1, s);
  });
}

/** The tunnel: dark panels with a glowing neon grid, bright lane lines and colourful neon rings. */
export function makeTrack(length: number): Track {
  const group = new THREE.Group();
  const zMid = -length / 2 + 9; // starts behind the camera, even on tall phone screens
  const grid = gridTexture();
  const gridMat = (rx: number, ry: number, side: THREE.Side, accent: "a" | "b") => {
    const t = grid.clone();
    t.needsUpdate = true;
    t.repeat.set(rx, ry);
    const m = new THREE.MeshLambertMaterial({ side, emissiveMap: t, emissiveIntensity: 0.85 });
    recolors.push((z) => {
      m.color.setHex(z.panel);
      m.emissive.setHex(accent === "a" ? z.accentA : z.accentB);
    });
    return m;
  };
  const floorMat = gridMat(3, length / 1.6, THREE.FrontSide, "a");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(TUNNEL_HALF * 2, length), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = zMid;
  group.add(floor);
  // Bright lane lines.
  const laneMat = new THREE.MeshBasicMaterial();
  recolors.push((z) => laneMat.color.setHex(z.accentB).multiplyScalar(1.6));
  for (const x of [-LANE / 2, LANE / 2]) group.add(box(0.05, 0.01, length, laneMat, x, 0.005, zMid));

  const wallMat = gridMat(length / 1.6, 2, THREE.DoubleSide, "b");
  for (const side of [-1, 1]) {
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(length, CEIL), wallMat);
    wall.rotation.y = side * Math.PI / 2;
    if (side === 1) wall.scale.x = -1; // both walls' texture runs the same way, so both scroll towards you
    wall.position.set(side * TUNNEL_HALF, CEIL / 2, zMid);
    group.add(wall);
  }
  const ceilMat = gridMat(2, length / 1.6, THREE.DoubleSide, "b");
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(TUNNEL_HALF * 2, length), ceilMat);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, CEIL, zMid);
  group.add(ceil);

  const ringGap = 6;
  const n = Math.ceil(length / ringGap);
  const rings = new THREE.InstancedMesh(frameGeometry(0.07, 0.07), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
  rings.setColorAt(0, new THREE.Color()); // creates the colour buffer
  recolors.push((z) => {
    const a = new THREE.Color(z.accentA).multiplyScalar(1.5);
    const b = new THREE.Color(z.accentB).multiplyScalar(1.5);
    for (let i = 0; i < n; i++) rings.setColorAt(i, i % 2 ? a : b);
    rings.instanceColor!.needsUpdate = true;
  });
  group.add(rings);
  return { group, gridMats: [floorMat, wallMat, ceilMat], rings, ringGap };
}

// ---------- Gates: panels across the tunnel with one opening

export interface GateModel {
  group: THREE.Group;
  cells: THREE.Mesh[]; // one per lane, floor to ceiling
  highBottom: THREE.Mesh;
  highTop: THREE.Mesh;
  lowTop: THREE.Mesh;
  bars: THREE.Mesh[]; // outline of the opening
  barMat: THREE.MeshBasicMaterial;
  arrow: THREE.Mesh; // floating hint inside the opening: up (jump), down (slide)
  arrowMat: THREE.MeshBasicMaterial;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  color: THREE.Color;
  kind: OpeningKind;
  opening: { x: number; y0: number; y1: number };
  glowT: number; // seconds since it lit up (-1 = not lit)
  combo: number;
  golden: boolean; // rare golden wall: gold outline and a soft gold shimmer
}

let softTex: THREE.Texture | null = null;
function softGlowTexture(): THREE.Texture {
  return (softTex ??= canvasTexture(64, (g) => {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.4, "rgba(255,255,255,0.45)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }));
}

/** Double chevron arrow (white, transparent background). */
function arrowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, (g) => {
    g.strokeStyle = "#fff";
    g.lineWidth = 9;
    g.lineCap = g.lineJoin = "round";
    for (const y of [30, 50]) {
      g.beginPath();
      g.moveTo(14, y);
      g.lineTo(32, y - 16);
      g.lineTo(50, y);
      g.stroke();
    }
  });
}

/** Glass-like panel: soft diagonal lines inside, bright edge. Tinted per zone by vertex colours. */
function panelTexture(): THREE.CanvasTexture {
  return canvasTexture(64, (g, s) => {
    g.fillStyle = "#8a8a8a";
    g.fillRect(0, 0, s, s);
    g.strokeStyle = "#a4a4a4";
    g.lineWidth = 1;
    for (let i = -s; i < s * 2; i += 10) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + s, s);
      g.stroke();
    }
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, s, 3);
    g.fillRect(0, s - 3, s, 3);
    g.fillRect(0, 0, 3, s);
    g.fillRect(s - 3, 0, 3, s);
  });
}

/** A box with a colour per vertex, so a zone can paint it with a gradient from bottom to top. */
function gradientBox(w: number, h: number, d: number, y0: number, mat: THREE.Material, panels: THREE.BufferGeometry[]): THREE.Mesh {
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, y0 + h / 2, 0);
  geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(geo.attributes.position!.count * 3), 3));
  panels.push(geo);
  return new THREE.Mesh(geo, mat);
}

export function makeGateFactory() {
  const panelMat = new THREE.MeshBasicMaterial({ map: panelTexture(), vertexColors: true });
  const arrowTex = arrowTexture();
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const panels: THREE.BufferGeometry[] = [];
  let zone: Zone | null = null;
  const paint = (geos: THREE.BufferGeometry[]) => {
    if (!zone) return;
    const lo = new THREE.Color(zone.gateLow);
    const hi = new THREE.Color(zone.gateHigh);
    const c = new THREE.Color();
    for (const geo of geos) {
      const pos = geo.attributes.position!;
      const col = geo.attributes.color!;
      for (let i = 0; i < pos.count; i++) {
        c.copy(lo).lerp(hi, Math.max(0, Math.min(1, pos.getY(i) / CEIL)));
        col.setXYZ(i, c.r, c.g, c.b);
      }
      col.needsUpdate = true;
    }
  };
  recolors.push((z) => {
    zone = z;
    paint(panels);
  });

  return (): GateModel => {
    const group = new THREE.Group();
    const made: THREE.BufferGeometry[] = [];
    const cells = [-1, 0, 1].map((l) => {
      const c = gradientBox(LANE, CEIL, GATE_DEPTH, 0, panelMat, made);
      c.position.x = l * LANE;
      group.add(c);
      return c;
    });
    const fw = TUNNEL_HALF - 1.5 * LANE + 0.01;
    for (const side of [-1, 1]) {
      const f = gradientBox(fw, CEIL, GATE_DEPTH, 0, panelMat, made);
      f.position.x = side * (TUNNEL_HALF - fw / 2);
      group.add(f);
    }
    const highBottom = gradientBox(LANE, HIGH_GAP_BOTTOM, GATE_DEPTH, 0, panelMat, made);
    const highTop = gradientBox(LANE, CEIL - HIGH_GAP_TOP, GATE_DEPTH, HIGH_GAP_TOP, panelMat, made);
    const lowTop = gradientBox(LANE, CEIL - LOW_GAP_TOP, GATE_DEPTH, LOW_GAP_TOP, panelMat, made);
    group.add(highBottom, highTop, lowTop);
    panels.push(...made);
    paint(made);

    const barMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const bars = [0, 1, 2, 3].map(() => {
      const b = new THREE.Mesh(unit, barMat);
      group.add(b);
      return b;
    });
    const arrowMat = new THREE.MeshBasicMaterial({ map: arrowTex, transparent: true, depthWrite: false });
    const arrow = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), arrowMat);
    group.add(arrow);
    const haloMat = new THREE.MeshBasicMaterial({
      map: softGlowTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    });
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
    halo.renderOrder = 5;
    group.add(halo);
    return {
      group, cells, highBottom, highTop, lowTop, bars, barMat, arrow, arrowMat, halo, haloMat,
      color: new THREE.Color(), kind: "gap", opening: { x: 0, y0: 0, y1: CEIL }, glowT: -1, combo: 0, golden: false,
    };
  };
}

/** Set a gate model up for a wall with its opening at `open` of the given kind. */
export const GOLD = 0xffc21f;

export function configureGate(g: GateModel, open: number, kind: OpeningKind, golden = false): void {
  g.golden = golden;
  const x = open * LANE;
  g.kind = kind;
  g.cells.forEach((c, i) => (c.visible = i - 1 !== open));
  g.highBottom.visible = g.highTop.visible = kind === "high";
  g.lowTop.visible = kind === "low";
  for (const m of [g.highBottom, g.highTop, g.lowTop]) m.position.x = x;
  const y0 = kind === "high" ? HIGH_GAP_BOTTOM : 0;
  const y1 = kind === "high" ? HIGH_GAP_TOP : kind === "low" ? LOW_GAP_TOP : CEIL - 0.02;
  g.opening = { x, y0, y1 };
  g.color.setHex(golden ? GOLD : MOVE_COLOR[kind]);
  // A big arrow on the blocked part of the opening's lane says which way to go: up (jump) or down (slide).
  g.arrow.visible = kind !== "gap";
  g.arrow.rotation.z = kind === "low" ? Math.PI : 0;
  g.arrow.position.set(x, kind === "low" ? LOW_GAP_TOP + 0.5 : HIGH_GAP_BOTTOM - 0.5, GATE_DEPTH / 2 + 0.05);
  g.arrowMat.color.copy(g.color).multiplyScalar(1.4);
  g.glowT = -1;
  g.combo = 0;
  setGateGlow(g, 0);
}

/** Outline: bright in the move's colour; after a clean pass it flares white-hot with a soft halo, bigger with combos. */
export function setGateGlow(g: GateModel, glow: number, combo = 0): void {
  const { x, y0, y1 } = g.opening;
  const w = LANE - 0.02;
  const t = 0.08 + glow * (0.06 + Math.min(combo, 20) * 0.006);
  const z = GATE_DEPTH / 2 + 0.03;
  const [left, right, bottom, top] = g.bars as [THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh];
  left.scale.set(t, y1 - y0 + t, 0.08);
  left.position.set(x - w / 2, (y0 + y1) / 2, z);
  right.scale.copy(left.scale);
  right.position.set(x + w / 2, (y0 + y1) / 2, z);
  top.scale.set(w + t, t, 0.08);
  top.position.set(x, y1, z);
  bottom.scale.copy(top.scale);
  bottom.position.set(x, y0, z);
  bottom.visible = y0 > 0.01;
  // Colours brighter than white are what the bloom turns into glow.
  g.barMat.color.copy(g.color).multiplyScalar(1.3).lerp(new THREE.Color(2, 2, 2), glow * 0.3);
  const size = 1.3 + glow * Math.min(combo, 20) * 0.07;
  g.halo.scale.set(w * size * 1.7, (y1 - y0) * size + 0.8, 1);
  g.halo.position.set(x, (y0 + y1) / 2, z + 0.02);
  g.haloMat.color.copy(g.color);
  g.haloMat.opacity = Math.max(g.golden ? 0.35 : 0, glow * Math.min(1, 0.6 + combo * 0.03));
  g.halo.visible = g.haloMat.opacity > 0.005;
}

// ---------- The ship

export interface Ship {
  root: THREE.Group; // position
  body: THREE.Group; // bank, pitch and squash
  flames: THREE.Mesh[];
  engines: THREE.Vector3[]; // where the trail comes out, relative to root
  bubble: THREE.Mesh;
  magnetRing: THREE.Mesh;
  shadow: THREE.Mesh;
  mats: { hull: THREE.MeshPhongMaterial; wings: THREE.MeshPhongMaterial; glass: THREE.MeshPhongMaterial; glow: THREE.MeshBasicMaterial[] };
}

/** Repaint the ship: [hull, wings, glass, engine glow]. */
export function paintShip(s: Ship, colors: number[]): void {
  const [hull, wings, glass, glow] = colors as [number, number, number, number];
  s.mats.hull.color.setHex(hull);
  s.mats.wings.color.setHex(wings);
  s.mats.wings.emissive.setHex(wings).multiplyScalar(0.18);
  s.mats.glass.color.setHex(glass);
  s.mats.glass.emissive.setHex(glass).multiplyScalar(0.25);
  for (const m of s.mats.glow) m.color.setHex(glow).multiplyScalar(2.2);
}

/** A sleek little racing ship, seen from behind: white and hot pink with cyan glass and glowing engines. */
export function makeShip(): Ship {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(0.85);
  root.add(body);
  const white = new THREE.MeshPhongMaterial({ color: 0xf4f4ff, shininess: 80, specular: 0x666688 });
  const pink = new THREE.MeshPhongMaterial({ color: 0xff3fa4, shininess: 60, emissive: 0x3a0020 });
  const dark = new THREE.MeshPhongMaterial({ color: 0x24204a, shininess: 30 });
  const glass = new THREE.MeshPhongMaterial({ color: 0x5fe8ff, shininess: 120, emissive: 0x0a4a66, transparent: true, opacity: 0.9 });

  const hull = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 12), white);
  hull.scale.set(1, 0.7, 3.2);
  body.add(hull);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.3, 16), pink);
  nose.rotation.x = -Math.PI / 2;
  nose.position.z = -0.6;
  body.add(nose);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), glass);
  canopy.scale.set(1, 0.9, 2.2);
  canopy.position.set(0, 0.07, -0.12);
  body.add(canopy);

  const shape = new THREE.Shape();
  shape.moveTo(0, 0.18);
  shape.lineTo(0.5, -0.22);
  shape.lineTo(0.5, -0.32);
  shape.lineTo(0, -0.2);
  const wingGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1 });
  wingGeo.rotateX(Math.PI / 2);
  const tipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x6ff7ff).multiplyScalar(2) });
  const glowMats: THREE.MeshBasicMaterial[] = [tipMat];
  for (const side of [-1, 1]) {
    const wing = new THREE.Mesh(wingGeo, pink);
    wing.scale.x = side;
    wing.position.set(0.06 * side, 0.02, 0.12);
    body.add(wing);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.14), tipMat);
    tip.position.set(0.56 * side, 0, 0.38);
    body.add(tip);
  }
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 0.22), dark);
  fin.position.set(0, 0.16, 0.38);
  fin.rotation.x = -0.4;
  body.add(fin);

  const flames: THREE.Mesh[] = [];
  const engines: THREE.Vector3[] = [];
  for (const side of [-1, 1]) {
    const eng = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 12), dark);
    eng.rotation.x = Math.PI / 2;
    eng.position.set(0.12 * side, -0.02, 0.48);
    body.add(eng);
    const flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.055, 0.4, 12).translate(0, -0.2, 0).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0x6ff7ff).multiplyScalar(2.2), transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending,
      }),
    );
    glowMats.push(flame.material as THREE.MeshBasicMaterial);
    flame.position.set(0.12 * side, -0.02, 0.56);
    body.add(flame);
    flames.push(flame);
    engines.push(new THREE.Vector3(0.12 * side, -0.02, 0.6));
  }

  const bubble = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x6ff7ff, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }),
  );
  bubble.scale.set(1, 0.7, 1.3);
  bubble.visible = false;
  root.add(bubble);
  const magnetRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.6, 0.025, 6, 40),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff5a5a).multiplyScalar(1.6), transparent: true, opacity: 0.8 }),
  );
  magnetRing.rotation.x = Math.PI / 2;
  magnetRing.visible = false;
  root.add(magnetRing);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 1.3),
    new THREE.MeshBasicMaterial({ map: softGlowTexture(), color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  return { root, body, flames, engines, bubble, magnetRing, shadow, mats: { hull: white, wings: pink, glass, glow: glowMats } };
}

// ---------- Pickups

/** Glowing gems (coins), shield orbs and magnets. */
export function makeObjectFactory() {
  const gemGeo = new THREE.OctahedronGeometry(0.2, 0);
  gemGeo.scale(0.8, 1.15, 0.8);
  const gem = new THREE.MeshPhongMaterial({ color: 0xffd23f, emissive: 0xb07800, shininess: 120, specular: 0xffffff, flatShading: true });
  const gemCore = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff2a0).multiplyScalar(1.5) });
  const shieldMat = new THREE.MeshPhongMaterial({ color: 0x6ff7ff, emissive: 0x157080, transparent: true, opacity: 0.85, shininess: 120 });
  const magnetMat = new THREE.MeshPhongMaterial({ color: 0xff5a5a, emissive: 0x701818, shininess: 80 });
  const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  return (kind: ObjKind): THREE.Object3D => {
    const g = new THREE.Group();
    switch (kind) {
      case "coin":
        g.add(new THREE.Mesh(gemGeo, gem));
        g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), gemCore));
        break;
      case "shield":
        g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.24, 1), shieldMat));
        g.add(new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.025, 6, 32), white));
        break;
      case "magnet": {
        const u = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.07, 10, 20, Math.PI), magnetMat);
        u.rotation.z = Math.PI;
        g.add(u);
        for (const x of [-0.18, 0.18]) {
          const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.12, 12), white);
          tip.position.set(x, 0.06, 0);
          g.add(tip);
        }
        break;
      }
      case "drone": {
        // Treasure drone: a bright gold core with glowing wings and a spinning ring.
        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.26, 0), new THREE.MeshPhongMaterial({ color: 0xffd23f, emissive: 0xc08000, shininess: 140, flatShading: true }));
        core.name = "core";
        g.add(core);
        const wingMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe066).multiplyScalar(1.8) });
        for (const sx of [-1, 1]) {
          const wing = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.16), wingMat);
          wing.position.x = sx * 0.34;
          wing.rotation.z = sx * 0.25;
          g.add(wing);
        }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.02, 6, 40), wingMat);
        ring.name = "ring";
        g.add(ring);
        g.scale.setScalar(1.35);
        break;
      }
    }
    return g;
  };
}

/** A see-through copy of the ship for ghost races. */
export function makeGhostShip(): { root: THREE.Group; mat: THREE.MeshBasicMaterial } {
  const s = makeShip();
  s.bubble.visible = s.magnetRing.visible = false;
  const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xc18bff).multiplyScalar(1.6), transparent: true, opacity: 0.5, depthWrite: false });
  s.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = mat;
  });
  s.root.visible = false;
  return { root: s.root, mat };
}

// ---------- Effects

/** Glowing particles: bursts on clean passes, and the engine trail. */
export class Sparks {
  mesh: THREE.InstancedMesh;
  private p: { x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; max: number; c: THREE.Color; size: number; g: number }[] = [];
  private m = new THREE.Matrix4();
  private col = new THREE.Color();
  constructor(private max = 300) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.OctahedronGeometry(0.05, 0),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      max,
    );
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
  }
  burst(x: number, y0: number, y1: number, z: number, color: THREE.Color, n: number): void {
    const w = LANE / 2;
    for (let i = 0; i < n && this.p.length < this.max; i++) {
      const side = i % 4;
      const u = Math.random();
      const px = side < 2 ? x + (side === 0 ? -w : w) : x - w + u * 2 * w;
      const py = side < 2 ? y0 + u * (y1 - y0) : side === 2 ? y1 : Math.max(y0, 0.05);
      const dx = px - x;
      const dy = py - (y0 + y1) / 2;
      const len = Math.hypot(dx, dy) || 1;
      const sp = 2 + Math.random() * 3;
      const life = 0.5 + Math.random() * 0.4;
      this.p.push({
        x: px, y: py, z, vx: (dx / len) * sp, vy: (dy / len) * sp + 0.5, vz: 1 + Math.random() * 3, life, max: life,
        c: color.clone().multiplyScalar(1.6).lerp(new THREE.Color(2, 2, 2), Math.random() * 0.4), size: 1 + Math.random(), g: 3,
      });
    }
  }
  /** One engine-trail particle behind the ship. */
  trail(x: number, y: number, z: number, color: THREE.Color, speed: number): void {
    if (this.p.length >= this.max) return;
    this.p.push({
      x: x + (Math.random() - 0.5) * 0.06, y: y + (Math.random() - 0.5) * 0.04, z,
      vx: 0, vy: 0, vz: speed * 0.5 + 2, life: 0.28, max: 0.28, c: color, size: 0.4, g: 0,
    });
  }
  update(dt: number): void {
    this.p = this.p.filter((q) => (q.life -= dt) > 0);
    this.p.forEach((q, i) => {
      q.vy -= q.g * dt;
      q.x += q.vx * dt;
      q.y = Math.max(0.03, q.y + q.vy * dt);
      q.z += q.vz * dt;
      const k = q.life / q.max;
      const s = q.size * (0.3 + k);
      this.m.makeScale(s, s, s).setPosition(q.x, q.y, q.z);
      this.mesh.setMatrixAt(i, this.m);
      this.mesh.setColorAt(i, this.col.copy(q.c).multiplyScalar(k));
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

/** Neon streaks along the tunnel edges that appear as you go faster. */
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
    const onCeil = Math.random() < 0.35;
    const x = onCeil ? (Math.random() * 2 - 1) * (TUNNEL_HALF - 0.1) : (Math.random() < 0.5 ? -1 : 1) * (TUNNEL_HALF - 0.08);
    const y = onCeil ? CEIL - 0.08 : 0.3 + Math.random() * (CEIL - 0.5);
    return { x, y, z, len: 1 + Math.random() * 2.5 };
  }
  setColor(c: number): void {
    this.mat.color.setHex(c);
  }
  update(dt: number, speed: number, strength: number): void {
    this.mat.opacity = strength * 0.6;
    this.mesh.visible = strength > 0.01;
    this.items.forEach((q, i) => {
      q.z += speed * 1.6 * dt;
      if (q.z > 4) Object.assign(q, this.spawn(-30 - Math.random() * 6));
      this.m.makeScale(1, 1, q.len * (0.5 + strength)).setPosition(q.x, q.y, q.z);
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
