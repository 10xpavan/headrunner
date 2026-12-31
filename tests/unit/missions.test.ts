import { test, expect } from "bun:test";
import { MissionTracker, newMissionState, loadMissions, emptyRun, missionText, type MissionState } from "../../src/game/missions";
import { loadShop, buyOrEquip, claimDailyBonus, newShopState, ITEMS } from "../../src/game/shop";
import { Rng } from "../../src/game/rng";

const rnd = () => {
  const r = new Rng(5);
  return () => r.next();
};

test("there are always three different missions", () => {
  const s = newMissionState(rnd());
  expect(s.active.length).toBe(3);
  expect(new Set(s.active.map((m) => `${m.stat}:${m.scope}`)).size).toBe(3);
  for (const m of s.active) expect(missionText(m).length).toBeGreaterThan(5);
});

test("a single-run mission completes, pays, and is replaced by a harder one", () => {
  const s: MissionState = {
    level: 0,
    nextId: 4,
    active: [
      { id: 1, stat: "gates", scope: "run", target: 15, progress: 0, reward: 25 },
      { id: 2, stat: "gems", scope: "total", target: 40, progress: 0, reward: 25 },
      { id: 3, stat: "nearMiss", scope: "run", target: 2, progress: 0, reward: 25 },
    ],
  };
  const t = new MissionTracker(s, rnd());
  t.startRun();
  const run = emptyRun();
  run.gates = 14;
  expect(t.update(run)).toEqual([]);
  run.gates = 15;
  const done = t.update(run);
  expect(done.map((m) => m.stat)).toEqual(["gates"]);
  expect(s.level).toBe(1);
  expect(s.active.length).toBe(3);
  expect(s.active.some((m) => m.id === 1)).toBe(false);
  expect(new Set(s.active.map((m) => m.id)).size).toBe(3);
});

test("single-run progress resets each run; total progress adds up across runs", () => {
  const s: MissionState = {
    level: 0,
    nextId: 4,
    active: [
      { id: 1, stat: "gates", scope: "run", target: 50, progress: 0, reward: 25 },
      { id: 2, stat: "gems", scope: "total", target: 40, progress: 0, reward: 25 },
      { id: 3, stat: "runs", scope: "total", target: 3, progress: 0, reward: 25 },
    ],
  };
  const t = new MissionTracker(s, rnd());
  for (let i = 0; i < 2; i++) {
    t.startRun();
    const run = emptyRun();
    run.gates = 20;
    run.gems = 15;
    t.update(run);
    t.endRun(run);
  }
  expect(s.active.find((m) => m.id === 1)!.progress).toBe(20); // still shown after the run
  expect(s.active.find((m) => m.id === 2)!.progress).toBe(30);
  expect(s.active.find((m) => m.id === 3)!.progress).toBe(2);
  // Third run: 10 more gems finishes the total, and the third run finishes "play 3 runs".
  t.startRun();
  expect(s.active.find((m) => m.id === 1)!.progress).toBe(0); // single-run progress starts again
  const run = emptyRun();
  run.gems = 10;
  const done = [...t.update(run), ...t.endRun(run)].map((m) => m.stat).sort();
  expect(done).toEqual(["gems", "runs"]);
});

test("damaged saved missions start fresh", () => {
  expect(loadMissions("not json", rnd()).active.length).toBe(3);
  expect(loadMissions('{"active":[]}', rnd()).active.length).toBe(3);
});

test("the hangar: buy with gems, equip, and refuse when too expensive", () => {
  const s = newShopState();
  expect(buyOrEquip(s, "ship-mint")).toBe("too-expensive");
  s.gems = 200;
  expect(buyOrEquip(s, "ship-mint")).toBe("bought");
  expect(s.gems).toBe(50);
  expect(s.ship).toBe("ship-mint");
  expect(buyOrEquip(s, "ship-classic")).toBe("equipped");
  expect(s.gems).toBe(50);
  expect(buyOrEquip(s, "nope")).toBe("unknown");
  expect(ITEMS.filter((i) => i.price === 0).length).toBe(2);
});

test("saved hangar data is cleaned up if damaged", () => {
  expect(loadShop("garbage").gems).toBe(0);
  const s = loadShop('{"gems":-5,"owned":[],"ship":"ship-gold"}');
  expect(s.gems).toBe(0);
  expect(s.ship).toBe("ship-classic");
  expect(s.owned).toContain("trail-cyan");
});

test("the daily bonus is given once per day", () => {
  const s = newShopState();
  expect(claimDailyBonus(s, "2026-12-31")).toBe(100);
  expect(claimDailyBonus(s, "2026-12-31")).toBe(0);
  expect(claimDailyBonus(s, "2027-01-01")).toBe(100);
  expect(s.gems).toBe(200);
});
