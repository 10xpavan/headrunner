// Blocky voxel models built from boxes with pixel textures.

import * as THREE from "three";
import type { ObjKind } from "../game/world";
import type { Textures } from "./textures";

export const LANE = 3.2 / 3; // world units between lane centres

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

/** Makes a fresh mesh for each kind of thing on the track (shared geometry and materials). */
export function makeObjectFactory(tx: Textures) {
  const m = {
    barrier: mat(tx.barrier, 3, 1),
    beam: mat(tx.beam, 3, 1),
    post: new THREE.MeshLambertMaterial({ color: 0xc9ceff }),
    wall: mat(tx.wall, 1, 2),
    coin: mat(tx.coin, 1, 1, { emissive: 0x553300 }),
    coinEdge: new THREE.MeshLambertMaterial({ color: 0xe0a100, emissive: 0x332000 }),
    shield: mat(tx.shield, 1, 1, { emissive: 0x0a3a44 }),
    magnet: mat(tx.magnet, 1, 1, { emissive: 0x3a0808 }),
    tip: new THREE.MeshLambertMaterial({ color: 0xe8ecff }),
  };
  return (kind: ObjKind): THREE.Object3D => {
    const g = new THREE.Group();
    switch (kind) {
      case "barrier": // low: jump over it (orange)
        g.add(box(0.94, 0.48, 0.3, m.barrier, 0, 0.24, 0));
        break;
      case "beam": // high: slide under it (magenta)
        g.add(box(0.08, 1.3, 0.08, m.post, -0.47, 0.65, 0));
        g.add(box(0.08, 1.3, 0.08, m.post, 0.47, 0.65, 0));
        g.add(box(1.0, 0.46, 0.3, m.beam, 0, 1.03, 0));
        break;
      case "wall": // tall: change lane (blue)
        g.add(box(0.96, 1.7, 0.6, m.wall, 0, 0.85, -0.3));
        break;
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

export interface Track {
  group: THREE.Group;
  floorTex: THREE.Texture;
  railTex: THREE.Texture;
  pylons: THREE.InstancedMesh;
  pylonGap: number;
}

/** The station walkway: tiled floor, glowing rails and pylons along both sides. */
export function makeTrack(tx: Textures, length: number): Track {
  const group = new THREE.Group();
  const floorMat = mat(tx.floor, 3, length / LANE);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(3.2, length), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -length / 2 + 4;
  group.add(floor);
  // Platform thickness, so it reads as a block.
  group.add(box(3.5, 0.5, length, new THREE.MeshLambertMaterial({ color: 0x24206a }), 0, -0.26, -length / 2 + 4));
  const railMat = mat(tx.rail, length / 1, 1, { emissive: 0x0a4050 });
  for (const x of [-1.72, 1.72]) {
    const rail = box(0.16, 0.3, length, railMat, x, 0.15, -length / 2 + 4);
    railMat.map!.rotation = 0;
    group.add(rail);
  }
  const pylonGap = 6;
  const count = Math.ceil(length / pylonGap) * 2;
  const pylons = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.3, 2.2, 0.3),
    new THREE.MeshLambertMaterial({ color: 0x7b6cff, emissive: 0x1a1050 }),
    count,
  );
  group.add(pylons);
  return { group, floorTex: floorMat.map!, railTex: railMat.map!, pylons, pylonGap };
}

/** Bright, cheerful starfield with coloured stars. */
export function makeStars(count = 1400): THREE.Points {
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
