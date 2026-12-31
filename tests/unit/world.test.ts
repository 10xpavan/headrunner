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

// A simple robot player that sees what's coming and reacts. If it survives,
// the track always leaves a way through.
function bot(w: World) {
  const ahead = (lane: number, maxZ: number) =>
    w.objs
      .filter((o) => !o.gone && o.lane === lane && o.z > 0 && o.z < maxZ && ["wall", "barrier", "beam"].includes(o.kind))
      .sort((a, b) => a.z - b.z)[0];
  const lane = w.lane;
  const look = w.speed * 0.9;
  const danger = (l: number) => {
    const o = ahead(l, look);
    return o ? (o.kind === "wall" ? 100 - o.z : 1) : 0;
  };
  const o = ahead(lane, look);
  if (o && o.kind === "wall") {
    const options = [lane - 1, lane + 1].filter((l) => l >= -1 && l <= 1);
    // Prefer the neighbour with no wall; if both have walls, go towards the far side's open lane.
    options.sort((a, b) => danger(a) - danger(b));
    const best = options[0]!;
    if (danger(best) < 50 && w.laneX === lane) w.act(best < lane ? "left" : "right");
    else if (w.laneX === lane) w.act(best < lane ? "left" : "right");
    return;
  }
  if (o && o.kind === "barrier" && o.z < w.speed * 0.3 && w.jumpT < 0) w.act("jump" as Action);
  if (o && o.kind === "beam" && o.z < w.speed * 0.25 && !w.sliding) w.act("slide");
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
