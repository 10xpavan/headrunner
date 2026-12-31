import { test, expect } from "bun:test";
import { World, type Action } from "../../src/game/world";
import { impossibleRun, checkName, isRude, dailySeed, dayKey, weekKey, type RunReport } from "../../src/game/online";

const FRAME = 1 / 60;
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
function report(w: World): RunReport {
  return { name: "Bot", score: w.score, distance: w.distance, coins: w.coins, gates: w.gatesCleared, nearMisses: w.nearMisses, time: w.time, drones: w.drones };
}

test("real runs (robot, 10 tracks, up to 5 minutes) are never rejected", () => {
  for (let seed = 1; seed <= 10; seed++) {
    const w = new World({ seed });
    for (let t = 0; t < 300 && w.alive; t += FRAME) {
      bot(w);
      w.update(FRAME);
      w.events.length = 0;
      if (Math.round(t / FRAME) % 600 === 0) expect(impossibleRun(report(w))).toBeNull();
    }
    expect(impossibleRun(report(w))).toBeNull();
  }
});

test("impossible runs are rejected", () => {
  const ok: RunReport = { name: "A", score: 1500, distance: 1200, coins: 20, gates: 60, nearMisses: 3, time: 90 };
  expect(impossibleRun(ok)).toBeNull();
  expect(impossibleRun({ ...ok, score: 999999 })).not.toBeNull();
  expect(impossibleRun({ ...ok, distance: 50000 })).not.toBeNull(); // faster than possible
  expect(impossibleRun({ ...ok, coins: 5000 })).not.toBeNull();
  expect(impossibleRun({ ...ok, score: -1 })).not.toBeNull();
  expect(impossibleRun({ ...ok, time: Number.NaN })).not.toBeNull();
  expect(impossibleRun({ ...ok, score: 100 })).not.toBeNull(); // lower than the distance alone
});

test("nicknames: friendly ones pass, rude or odd ones don't", () => {
  for (const n of ["Asha R", "neo_runner", "Zoë", "राहुल", "McQueen", "Grass hopper", "Scunthorpe fan"]) {
    const r = checkName(n);
    expect("name" in r ? r.name : r.why).toBe(n);
  }
  for (const n of ["f u c k", "Sh1t", "a", "x".repeat(17), "<script>", "chutiya99", "MC", "b!tch"]) expect("why" in checkName(n)).toBe(true);
  expect(isRude("assassin")).toBe(false);
});

test("daily course is the same for everyone on a day and changes each day", () => {
  expect(dailySeed("2027-01-01")).toBe(dailySeed("2027-01-01"));
  expect(dailySeed("2027-01-01")).not.toBe(dailySeed("2027-01-02"));
  expect(dayKey(new Date("2027-01-01T23:59:00Z"))).toBe("2027-01-01");
  expect(weekKey(new Date("2027-01-03T12:00:00Z"))).toBe("2026-12-28"); // Sunday → that week's Monday
  expect(weekKey(new Date("2027-01-04T00:00:00Z"))).toBe("2027-01-04"); // Monday
});
