// "Evolved UI" (Actionable Gamification): a first-time player sees only Play. Other features appear as they play,
// each marked NEW! until it has been seen, so the start screen never overwhelms and each run unlocks something.

export type Feature = "missions" | "hangar" | "daily" | "board" | "songs" | "rank";

/** Finished runs needed before each feature shows. */
export const REVEAL_AFTER: Record<Feature, number> = {
  missions: 1,
  hangar: 1,
  rank: 1,
  daily: 2,
  board: 2,
  songs: 2,
};

export interface RevealState {
  runs: number; // finished runs, all time
  seen: Feature[]; // features the player has already noticed (no NEW! tag)
}

const KEY = "nodrunner.reveal";

export function loadReveal(raw: string | null, legacyBest: number): RevealState {
  try {
    const s = JSON.parse(raw ?? "") as RevealState;
    if (typeof s.runs === "number" && Array.isArray(s.seen)) return s;
  } catch {
    /* fresh */
  }
  // Players from before this existed already know everything: show it all, no NEW! tags.
  if (legacyBest > 0) return { runs: 10, seen: Object.keys(REVEAL_AFTER) as Feature[] };
  return { runs: 0, seen: [] };
}

export const revealKey = KEY;

export function shown(s: RevealState, f: Feature): boolean {
  return s.runs >= REVEAL_AFTER[f];
}

export function isNew(s: RevealState, f: Feature): boolean {
  return shown(s, f) && !s.seen.includes(f);
}

export function markSeen(s: RevealState, f: Feature): boolean {
  if (!shown(s, f) || s.seen.includes(f)) return false;
  s.seen.push(f);
  return true;
}

/** Features that just appeared because of the run that ended (for a "NEW: …" message). */
export function newlyShown(runsBefore: number, runsAfter: number): Feature[] {
  return (Object.keys(REVEAL_AFTER) as Feature[]).filter((f) => REVEAL_AFTER[f] > runsBefore && REVEAL_AFTER[f] <= runsAfter);
}
