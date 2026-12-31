// Pilot rank ("Milestone Unlock" from Actionable Gamification): every run earns rank points, and each new rank
// unlocks something worth trying straight away, so "one more run" always has a reason.

export type Reward =
  | { kind: "gems"; amount: number }
  | { kind: "item"; id: string; name: string }
  | { kind: "feature"; id: "boosters"; name: string };

/** What each rank gives (rank 2 onwards). After the list, every rank gives gems. */
export const RANK_REWARDS: Record<number, Reward> = {
  2: { kind: "gems", amount: 75 },
  3: { kind: "item", id: "trail-pink", name: "Bubblegum trail" },
  4: { kind: "feature", id: "boosters", name: "Boosters" },
  5: { kind: "item", id: "ship-mint", name: "Mint Comet ship" },
  6: { kind: "gems", amount: 150 },
  7: { kind: "item", id: "trail-gold", name: "Stardust trail" },
  8: { kind: "item", id: "ship-sunset", name: "Sunset ship" },
  9: { kind: "gems", amount: 250 },
  10: { kind: "item", id: "ship-midnight", name: "Midnight ship" },
};

export function rewardFor(rank: number): Reward {
  return RANK_REWARDS[rank] ?? { kind: "gems", amount: 100 + 10 * Math.min(rank, 40) };
}

export function rewardText(r: Reward): string {
  return r.kind === "gems" ? `${r.amount} ◆` : r.name;
}

/** Rank points needed to go from `rank` to `rank + 1`. */
export function pointsToNext(rank: number): number {
  return 150 + 100 * (rank - 1);
}

/** Rank points for one run: about one per 10 points of score, plus a little for every clean wall. */
export function runPoints(score: number, gates: number): number {
  return Math.max(0, Math.floor(score / 10) + gates);
}

export interface RankState {
  rank: number; // starts at 1
  points: number; // towards the next rank
  unlocked: string[]; // feature ids unlocked by rank (e.g. "boosters")
}

export function loadRank(raw: string | null): RankState {
  try {
    const s = JSON.parse(raw ?? "") as RankState;
    if (typeof s.rank === "number" && s.rank >= 1 && typeof s.points === "number" && Array.isArray(s.unlocked)) return s;
  } catch {
    /* fresh */
  }
  return { rank: 1, points: 0, unlocked: [] };
}

/** Add a run's points. Returns the ranks reached (usually none, sometimes one) with their rewards. */
export function addPoints(s: RankState, pts: number): { rank: number; reward: Reward }[] {
  const ups: { rank: number; reward: Reward }[] = [];
  s.points += pts;
  while (s.points >= pointsToNext(s.rank)) {
    s.points -= pointsToNext(s.rank);
    s.rank++;
    const reward = rewardFor(s.rank);
    if (reward.kind === "feature" && !s.unlocked.includes(reward.id)) s.unlocked.push(reward.id);
    ups.push({ rank: s.rank, reward });
  }
  return ups;
}
