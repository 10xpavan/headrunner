import { test, expect } from "bun:test";
import { loadRank, addPoints, pointsToNext, runPoints, rewardFor } from "../../src/game/rank";

test("rank points add up and each rank gives its reward", () => {
  const s = loadRank(null);
  expect(s.rank).toBe(1);
  expect(addPoints(s, 100)).toEqual([]);
  const ups = addPoints(s, 60); // 160 ≥ 150
  expect(ups.map((u) => u.rank)).toEqual([2]);
  expect(ups[0]!.reward).toEqual({ kind: "gems", amount: 75 });
  expect(s.points).toBe(10);
});

test("a big run can climb more than one rank; boosters unlock at rank 4", () => {
  const s = loadRank(null);
  const ups = addPoints(s, pointsToNext(1) + pointsToNext(2) + pointsToNext(3));
  expect(ups.map((u) => u.rank)).toEqual([2, 3, 4]);
  expect(s.unlocked).toEqual(["boosters"]);
});

test("the first rank comes after a couple of normal runs, and later ranks still reward", () => {
  expect(runPoints(800, 25)).toBe(105); // a typical early run
  expect(pointsToNext(1)).toBeLessThan(2 * runPoints(800, 25));
  expect(rewardFor(25)).toEqual({ kind: "gems", amount: 350 });
});

test("damaged saves start fresh", () => {
  expect(loadRank("{oops").rank).toBe(1);
});
