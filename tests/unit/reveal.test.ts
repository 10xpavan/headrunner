import { test, expect } from "bun:test";
import { loadReveal, shown, isNew, markSeen, newlyShown } from "../../src/game/reveal";
import { newMissionState, missionText } from "../../src/game/missions";

test("first visit shows only Play; features appear after runs, marked NEW until seen", () => {
  const s = loadReveal(null, 0);
  expect(shown(s, "hangar")).toBe(false);
  expect(shown(s, "board")).toBe(false);
  s.runs = 1;
  expect(shown(s, "hangar") && shown(s, "missions")).toBe(true);
  expect(shown(s, "daily")).toBe(false);
  expect(isNew(s, "hangar")).toBe(true);
  markSeen(s, "hangar");
  expect(isNew(s, "hangar")).toBe(false);
  expect(newlyShown(1, 2).sort()).toEqual(["board", "daily", "songs"]);
});

test("players from before see everything with no NEW tags", () => {
  const s = loadReveal(null, 1234);
  expect(shown(s, "board") && !isNew(s, "board")).toBe(true);
});

test("Beginner's Luck: the first mission is an easy one", () => {
  const m = newMissionState(() => 0.5);
  expect(missionText(m.active[0]!)).toMatch(/5 gaps/);
  expect(new Set(m.active.map((x) => `${x.stat}:${x.scope}`)).size).toBe(3);
});
