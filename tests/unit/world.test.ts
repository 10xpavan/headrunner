import { test, expect } from "bun:test";
import { World, type Action, type ObjKind } from "../../src/game/world";

const FRAME = 1 / 60;
function step(w: World, seconds: number, onFrame?: (w: World) => void) {
  for (let t = 0; t < seconds; t += FRAME) {
    onFrame?.(w);
    w.update(FRAME);
  }
}
function quiet(seed = 1) {
  return new World({ seed, autoSpawn: false, startSpeed: 10 });
}

test("running into a wall ends the run", () => {
  const w = quiet();
  w.spawn("wall", 0, 5);
  step(w, 1);
  expect(w.alive).toBe(false);
  expect(w.events.some((e) => e.type === "dead")).toBe(true);
});

test("changing lane avoids a wall", () => {
  const w = quiet();
  w.spawn("wall", 0, 5);
  w.act("left");
  step(w, 1);
  expect(w.alive).toBe(true);
  expect(w.lane).toBe(-1);
});

test("can't run off the edge", () => {
  const w = quiet();
  w.act("right");
  w.act("right");
  w.act("right");
  expect(w.lane).toBe(1);
});

test("jumping clears a barrier but not a beam", () => {
  const a = quiet();
  a.spawn("barrier", 0, 3);
  step(a, 0.1);
  a.act("jump");
  step(a, 1);
  expect(a.alive).toBe(true);

  const b = quiet();
  b.spawn("beam", 0, 3);
  step(b, 0.1);
  b.act("jump");
  step(b, 1);
  expect(b.alive).toBe(false);
});

test("sliding clears a beam but not a barrier", () => {
  const a = quiet();
  a.spawn("beam", 0, 3);
  step(a, 0.1);
  a.act("slide");
  step(a, 1);
  expect(a.alive).toBe(true);

  const b = quiet();
  b.spawn("barrier", 0, 3);
  step(b, 0.1);
  b.act("slide");
  step(b, 1);
  expect(b.alive).toBe(false);
});

test("jumping too early lands before the barrier and hits it", () => {
  const w = quiet();
  w.spawn("barrier", 0, 15);
  w.act("jump");
  step(w, 2);
  expect(w.alive).toBe(false);
});

test("a shield survives one hit, then is used up", () => {
  const w = quiet();
  w.spawn("shield", 0, 2);
  w.spawn("wall", 0, 8);
  w.spawn("wall", 0, 25);
  step(w, 1.2);
  expect(w.alive).toBe(true);
  expect(w.events.some((e) => e.type === "shieldUsed")).toBe(true);
  expect(w.shield).toBe(false);
  step(w, 2.5);
  expect(w.alive).toBe(false);
});

test("coins in your lane are collected, others are not", () => {
  const w = quiet();
  for (let i = 0; i < 5; i++) w.spawn("coin", 0, 3 + i, 0.4);
  for (let i = 0; i < 5; i++) w.spawn("coin", 1, 3 + i, 0.4);
  step(w, 1.5);
  expect(w.coins).toBe(5);
});

test("the magnet pulls in coins from the next lane", () => {
  const w = quiet();
  w.spawn("magnet", 0, 1);
  for (let i = 0; i < 5; i++) w.spawn("coin", 1, 6 + i, 0.4);
  step(w, 2);
  expect(w.coins).toBe(5);
});

test("coins are collected even on a very slow frame", () => {
  const w = new World({ seed: 1, autoSpawn: false, startSpeed: 24 });
  w.spawn("coin", 0, 1, 0.4);
  w.update(0.05);
  w.update(0.05);
  expect(w.coins).toBe(1);
});

test("dodging at the last moment is a near miss, dodging early is not", () => {
  const late = quiet();
  late.spawn("wall", 0, 2);
  step(late, 0.12); // wall now ~0.8 ahead
  late.act("right");
  step(late, 0.5);
  expect(late.alive).toBe(true);
  expect(late.nearMisses).toBe(1);

  const early = quiet();
  early.spawn("wall", 0, 8);
  early.act("right");
  step(early, 1.2);
  expect(early.alive).toBe(true);
  expect(early.nearMisses).toBe(0);
});

test("speed rises slowly with distance", () => {
  const w = new World({ seed: 1, autoSpawn: false });
  const start = w.speed;
  step(w, 60);
  expect(w.speed).toBeGreaterThan(start + 2);
  expect(w.speed).toBeLessThan(25);
});

test("score counts distance, coins and near misses", () => {
  const w = quiet();
  w.distance = 100;
  w.coins = 3;
  w.bonus = 50;
  expect(w.score).toBe(180);
});

// A simple robot player that sees the next wall only when it is about 0.9 s away, like a person
// reacting with their head. It moves one lane at a time to the opening, then jumps or slides.
// If it survives, the walls always leave enough time.
function bot(w: World) {
  const g = w.gates.filter((g) => w.gateZ(g) > 0).sort((a, b) => w.gateZ(a) - w.gateZ(b))[0];
  if (!g) return;
  const z = w.gateZ(g);
  if (z > w.speed * 0.9) return;
  if (g.open !== w.lane) {
    if (w.laneX === w.lane) w.act(g.open < w.lane ? "left" : "right");
    return;
  }
  if (g.kind === "high" && z < w.speed * 0.3 && w.jumpT < 0) w.act("jump" as Action);
  if (g.kind === "low" && z < w.speed * 0.25 && !w.sliding) w.act("slide");
}

test("a robot player survives 5 minutes on 20 different random tracks", () => {
  const deaths: string[] = [];
  for (let seed = 1; seed <= 20; seed++) {
    const w = new World({ seed });
    let killer: ObjKind | undefined;
    for (let t = 0; t < 300 && w.alive; t += FRAME) {
      bot(w);
      w.update(FRAME);
      for (const e of w.events) if (e.type === "hit") killer = e.kind;
      w.events.length = 0;
    }
    if (!w.alive) deaths.push(`seed ${seed}: hit ${killer} at ${w.distance.toFixed(0)}m, speed ${w.speed.toFixed(1)}`);
  }
  expect(deaths).toEqual([]);
});

test("same seed gives the same track", () => {
  const a = new World({ seed: 42 });
  const b = new World({ seed: 42 });
  step(a, 20);
  step(b, 20);
  expect(a.objs.map((o) => `${o.kind}${o.lane}${o.z.toFixed(2)}`)).toEqual(b.objs.map((o) => `${o.kind}${o.lane}${o.z.toFixed(2)}`));
});

test("passing through a gate cleanly announces how, once per gate", () => {
  const cleared = (w: World) => w.events.filter((e) => e.type === "cleared").map((e) => (e as { how: string }).how);
  // Lane gate: walls in two lanes, open in the third.
  const a = quiet();
  a.spawn("wall", 0, 5);
  a.spawn("wall", 1, 5);
  a.act("left");
  step(a, 1);
  expect(cleared(a)).toEqual(["lane"]);
  // Jump gate.
  const b = quiet();
  for (const l of [-1, 0, 1]) b.spawn("barrier", l, 3);
  step(b, 0.1);
  b.act("jump");
  step(b, 1);
  expect(cleared(b)).toEqual(["jump"]);
  // Slide gate.
  const c = quiet();
  for (const l of [-1, 0, 1]) c.spawn("beam", l, 3);
  step(c, 0.1);
  c.act("slide");
  step(c, 1);
  expect(cleared(c)).toEqual(["slide"]);
});

test("crashing into a gate does not light it up", () => {
  const w = quiet();
  w.shield = true;
  w.spawn("wall", 0, 5);
  w.spawn("wall", 1, 5);
  step(w, 1);
  expect(w.events.some((e) => e.type === "cleared")).toBe(false);
});

test("every wall fills the tunnel except one opening", () => {
  const w = new World({ seed: 7 });
  step(w, 60);
  expect(w.gates.length).toBeGreaterThanOrEqual(2);
  for (const g of w.gates) {
    const cells = w.objs.filter((o) => o.row === g.row && ["wall", "barrier", "beam"].includes(o.kind));
    if (!cells.length) continue; // already passed
    expect(cells.filter((o) => o.kind === "wall").map((o) => o.lane).sort()).toEqual([-1, 0, 1].filter((l) => l !== g.open));
    const inOpening = cells.find((o) => o.lane === g.open);
    expect(inOpening?.kind).toBe(g.kind === "high" ? "barrier" : g.kind === "low" ? "beam" : undefined);
  }
});

test("clean passes build a combo and multiplier; a shielded crash resets it", () => {
  const w = quiet();
  for (let i = 0; i < 6; i++) {
    w.spawnGate(0, "gap", 4);
    step(w, 0.6);
  }
  expect(w.combo).toBe(6);
  expect(w.multiplier).toBe(2);
  w.shield = true;
  w.spawnGate(1, "gap", 4);
  step(w, 0.6);
  expect(w.combo).toBe(0);
});

test("a near miss also adds to the combo", () => {
  const w = quiet();
  w.spawnGate(1, "gap", 2.2);
  // Change lane at the last moment: a near miss and a clean pass.
  step(w, 2.2 / w.speed - 0.1);
  w.act("right");
  step(w, 0.5);
  expect(w.nearMisses).toBe(1);
  expect(w.combo).toBe(2);
});

test("position control can jump straight from one side lane to the other", () => {
  const w = quiet();
  w.setLane(-1);
  step(w, 0.5);
  expect(w.laneX).toBe(-1);
  w.setLane(1);
  step(w, 0.5);
  expect(w.laneX).toBe(1);
  w.setLane(5);
  expect(w.lane).toBe(1);
});

test("treasure drone: stay in its lane to catch it for gems; otherwise it escapes", () => {
  // Caught: follow it.
  let w = new World({ seed: 11 });
  let caught = 0;
  let away = 0;
  for (let t = 0; t < 120 && w.alive; t += FRAME) {
    const d = w.drone;
    bot(w);
    if (d && w.laneX === w.lane && d.lane !== w.lane && w.gates.every((g) => w.gateZ(g) > 6 || w.gateZ(g) < 0 || g.open === d.lane)) w.act(d.lane < w.lane ? "left" : "right");
    w.update(FRAME);
    for (const e of w.events) {
      if (e.type === "drone") caught++;
      if (e.type === "droneAway") away++;
    }
    w.events.length = 0;
  }
  expect(caught + away).toBeGreaterThan(0);
  expect(w.drones).toBe(caught);
  // Never chased: it always escapes after DRONE_TIME.
  w = new World({ seed: 12, autoSpawn: false });
  const d = w.spawn("drone", 1, 14, 0);
  d.age = 0;
  let escaped = false;
  for (let t = 0; t < 7; t += FRAME) {
    w.update(FRAME);
    if (w.events.some((e) => e.type === "droneAway")) escaped = true;
    w.events.length = 0;
  }
  expect(escaped).toBe(true);
  expect(w.coins).toBe(0);
});

test("golden walls count double for the combo", () => {
  let seen = false;
  for (let seed = 1; seed <= 10 && !seen; seed++) {
    const w = new World({ seed });
    for (let t = 0; t < 200 && w.alive && !seen; t += FRAME) {
      bot(w);
      const before = w.combo;
      w.update(FRAME);
      for (const e of w.events) if (e.type === "cleared" && e.golden) {
        expect(w.combo - before).toBe(2);
        seen = true;
      }
      w.events.length = 0;
    }
  }
  expect(seen).toBe(true);
});

test("turbo start booster: faster, and walls can't hurt you while it lasts", () => {
  const a = new World({ seed: 3 });
  const b = new World({ seed: 3 });
  b.applyBooster("turbo");
  for (let t = 0; t < 6; t += FRAME) {
    a.shield = true; // the plain run is kept alive just to compare distance
    a.update(FRAME);
    b.update(FRAME);
  }
  expect(b.alive).toBe(true);
  expect(b.distance).toBeGreaterThan(a.distance * 1.4);
  const c = new World({ seed: 3 });
  c.applyBooster("magnet");
  expect(c.magnetLeft).toBe(25);
});
