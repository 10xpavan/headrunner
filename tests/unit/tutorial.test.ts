import { test, expect } from "bun:test";
import { World } from "../../src/game/world";
import { Tutorial, TUTORIAL_STEPS } from "../../src/game/tutorial";

const FRAME = 1 / 60;
function newTut() {
  const w = new World({ seed: 1, autoSpawn: false, forgiving: true });
  return { w, tut: new Tutorial(w) };
}
function tick(w: World, tut: Tutorial) {
  w.update(FRAME);
  tut.update(FRAME);
  w.events.length = 0;
}
// Does the right move for whatever is coming, at a sensible moment.
function goodPlayer(w: World) {
  const o = w.objs.filter((o) => !o.gone && o.z > 0 && ["wall", "barrier", "beam"].includes(o.kind) && o.lane === w.lane)[0];
  if (!o) return;
  if (o.kind === "wall" && o.z < 8) w.act(w.lane < 1 ? "right" : "left");
  if (o.kind === "barrier" && o.z < w.speed * 0.3 && w.jumpT < 0) w.act("jump");
  if (o.kind === "beam" && o.z < w.speed * 0.25 && !w.sliding) w.act("slide");
}

test("a player who does each move finishes the tutorial, then normal play starts", () => {
  const { w, tut } = newTut();
  const seen = new Set<string>();
  for (let t = 0; t < 60 && !tut.finished; t += FRAME) {
    seen.add(tut.stepId);
    goodPlayer(w);
    tick(w, tut);
  }
  expect(tut.finished).toBe(true);
  expect(w.alive).toBe(true);
  expect([...seen].filter((s) => s !== "done")).toEqual(TUTORIAL_STEPS);
  expect(w.autoSpawn).toBe(true);
  expect(w.forgiving).toBe(false);
});

test("a player who does nothing is never killed and keeps repeating the first step", () => {
  const { w, tut } = newTut();
  let retries = 0;
  let last = tut.phase;
  for (let t = 0; t < 30; t += FRAME) {
    tick(w, tut);
    if (tut.phase === "retry" && last !== "retry") retries++;
    last = tut.phase;
  }
  expect(w.alive).toBe(true);
  expect(tut.stepId).toBe("lane");
  expect(retries).toBeGreaterThanOrEqual(2);
});

test("speed is slow during the tutorial and returns to normal afterwards", () => {
  const { w, tut } = newTut();
  tick(w, tut);
  expect(w.speed).toBeLessThan(7);
  for (let t = 0; t < 60 && !tut.finished; t += FRAME) {
    goodPlayer(w);
    tick(w, tut);
  }
  for (let t = 0; t < 10; t += FRAME) w.update(FRAME);
  expect(w.speedScale).toBe(1);
});

test("prompt text matches the controls being used", () => {
  const { tut } = newTut();
  expect(tut.text("keyboard")).toContain("←");
  expect(tut.text("touch")).toContain("Swipe");
  expect(tut.text("head")).toContain("Tilt");
});
