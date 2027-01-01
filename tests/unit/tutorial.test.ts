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
  // (The tutorial stops walls in front until the move is made, when speed is 0.)
  if (o.kind === "barrier" && o.z < Math.max(w.speed * 0.3, 2.3) && w.jumpT < 0) w.act("jump");
  if (o.kind === "beam" && o.z < Math.max(w.speed * 0.25, 2.3) && !w.sliding) w.act("slide");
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

test("a player who does nothing is never killed: the wall waits just in front until they move", () => {
  const { w, tut } = newTut();
  for (let t = 0; t < 30; t += FRAME) tick(w, tut);
  expect(w.alive).toBe(true);
  expect(tut.stepId).toBe("lane");
  expect(tut.waiting).toBe(true);
  expect(w.speed).toBe(0);
  const wall = w.objs.find((o) => o.kind === "wall" && !o.gone)!;
  expect(wall.z).toBeGreaterThan(0);
  expect(wall.z).toBeLessThanOrEqual(4);
  // Making the move lets it go on, and the step is passed.
  w.act(tut.openLane > w.lane ? "right" : "left");
  for (let t = 0; t < 3; t += FRAME) tick(w, tut);
  expect(tut.stepId).toBe("jump");
});

test("a waiting jump or slide, made at the wall, clears it (the wall doesn't stop again mid-move)", () => {
  for (const move of ["jump", "slide"] as const) {
    const { w, tut } = newTut();
    let guard = 0;
    while (tut.stepId !== move && guard++ < 6000) {
      if (tut.waiting && tut.stepId === "lane") w.act(tut.openLane > w.lane ? "right" : "left");
      tick(w, tut);
    }
    if (move === "slide") {
      while (!(tut.waiting && tut.stepId === "slide") && guard++ < 12000) {
        if (tut.waiting && tut.stepId === "jump") w.act("jump");
        tick(w, tut);
      }
    } else while (!tut.waiting && guard++ < 12000) tick(w, tut);
    expect(tut.waiting).toBe(true);
    w.act(move);
    let hit = false;
    for (let t = 0; t < 2.5; t += FRAME) {
      w.update(FRAME);
      if (w.events.some((e) => e.type === "hit")) hit = true;
      tut.update(FRAME);
      w.events.length = 0;
    }
    expect(hit).toBe(false);
    expect(tut.stepId).not.toBe(move);
  }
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

test("the coach card says which way, with the controls being used", () => {
  const { w, tut } = newTut();
  const dir = tut.openLane > w.lane ? "right" : "left";
  expect(tut.coach("keyboard").title).toBe(`MOVE ${dir.toUpperCase()}`);
  expect(tut.coach("keyboard").how).toContain(dir === "right" ? "→" : "←");
  expect(tut.coach("touch").how).toBe(`Swipe ${dir}`);
  expect(tut.coach("head").how).toBe(`Tilt your head ${dir}`);
  expect(tut.coach("touch")).toMatchObject({ step: 1, total: 3 });
});

test("head players are taught head moves, with a face acting them out", () => {
  const { w, tut } = newTut();
  const c = tut.coach("head");
  expect(c.icon).toBe("🙂");
  expect(c.move).toBe(tut.openLane > w.lane ? "right" : "left");
  expect(c.how).toMatch(/^Tilt your head (left|right)$/);
});
