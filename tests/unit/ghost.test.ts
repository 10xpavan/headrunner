import { test, expect } from "bun:test";
import { World, type Action } from "../../src/game/world";
import { GhostRecorder, GhostPlayer, encodeGhost, decodeGhost } from "../../src/game/ghost";

// Same simple robot as in world.test.ts.
function bot(w: World) {
  const g = w.gates.filter((g) => w.gateZ(g) > 0).sort((a, b) => w.gateZ(a) - w.gateZ(b))[0];
  if (!g) return;
  const z = w.gateZ(g);
  if (z > w.speed * 0.9) return;
  if (g.open !== w.lane) {
    if (w.laneX === w.lane) w.act(g.open < w.lane ? "left" : "right");
    return;
  }
  if (g.kind === "high" && z < w.speed * 0.3 && w.jumpT < 0) w.act("jump");
  if (g.kind === "low" && z < w.speed * 0.25 && !w.sliding) w.act("slide");
}

function record(seed: number, seconds: number, frame = 1 / 60) {
  const w = new World({ seed });
  const rec = new GhostRecorder();
  for (let t = 0; t < seconds && w.alive; t += frame) {
    bot(w);
    w.update(frame);
    for (const e of w.events) {
      if (e.type === "lane") rec.add(w.distance, e.dir < 0 ? "left" : "right");
      if (e.type === "jump" || e.type === "slide") rec.add(w.distance, e.type);
    }
    w.events.length = 0;
  }
  return { w, rec };
}

test("a seed makes exactly the same course on a fast or a slow computer", () => {
  const course = (frame: number) => {
    const w = new World({ seed: 77 });
    const seen = new Map<number, string>();
    const drones = new Set<number>();
    for (let t = 0; t < 90; t += frame) {
      w.shield = true;
      w.update(frame);
      for (const g of w.gates) seen.set(Math.round(g.row / 100), `${g.open}${g.kind}${g.golden ? "G" : ""}`);
      for (const o of w.objs) if (o.kind === "drone") drones.add(o.id);
      w.events.length = 0;
    }
    return { gates: [...seen.entries()].filter(([k]) => k < 9000).sort((a, b) => a[0] - b[0]), drones: drones.size };
  };
  const fast = course(1 / 144);
  const slow = course(1 / 30);
  expect(fast.gates.length).toBeGreaterThan(30);
  expect(slow.gates.slice(0, fast.gates.length - 3)).toEqual(fast.gates.slice(0, fast.gates.length - 3));
  expect(slow.drones).toBe(fast.drones);
});

test("a ghost packs small and unpacks the same", () => {
  const { w, rec } = record(5, 200);
  const s = rec.encode(w.distance);
  expect(s.length).toBeLessThan(1600);
  const g = decodeGhost(s)!;
  expect(g.moves.length).toBe(rec.moves.length);
  g.moves.forEach((m, i) => {
    expect(m.a).toBe(rec.moves[i]!.a);
    expect(Math.abs(m.d - rec.moves[i]!.d)).toBeLessThan(0.11);
  });
});

test("replaying a ghost's moves on the same seed flies the same safe path", () => {
  const { w, rec } = record(9, 120);
  const g = decodeGhost(rec.encode(w.distance))!;
  const replay = new World({ seed: 9 });
  const ghost = new GhostPlayer(g);
  let i = 0;
  const frame = 1 / 45; // a different frame rate on purpose
  for (let t = 0; t < 120 && replay.alive; t += frame) {
    while (i < g.moves.length && g.moves[i]!.d <= replay.distance + 0.05) replay.act(g.moves[i++]!.a as Action);
    replay.update(frame);
    ghost.update(replay.distance, frame);
    replay.events.length = 0;
  }
  expect(replay.alive).toBe(true);
  expect(ghost.lane).toBe(replay.lane);
});

test("damaged ghosts are ignored", () => {
  expect(decodeGhost("")).toBeNull();
  expect(decodeGhost("2abc")).toBeNull();
  expect(decodeGhost("1$$$")).toBeNull();
  expect(decodeGhost("1" + "_".repeat(7000))).toBeNull();
  expect(decodeGhost(encodeGhost({ end: 100, moves: [{ d: 10, a: "left" }] }))!.moves[0]!.a).toBe("left");
});
