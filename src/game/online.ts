// Rules shared by the game and the online leaderboard server (functions/api/*). No drawing, no network.

export interface RunReport {
  name: string;
  score: number;
  distance: number; // metres
  coins: number;
  gates: number; // clean passes
  nearMisses: number;
  time: number; // seconds played
  drones?: number; // treasure drones caught
  daily?: string; // "YYYY-MM-DD" when it was the daily challenge
}

// From src/game/world.ts. Kept here so the server needs nothing else.
const MAX_SPEED = 24; // m/s
const COIN_POINTS = 10;
const MAX_GATE_POINTS = 100; // 10 x the top multiplier (x5), x2 for a golden wall
const DRONE_POINTS = 100;
const NEAR_MISS_POINTS = 50;
const MAX_RUN_SECONDS = 2 * 60 * 60;

/** Why a run can't be true, or null if it could be. Generous: it only rejects the impossible. */
export function impossibleRun(r: RunReport): string | null {
  const nums = [r.score, r.distance, r.coins, r.gates, r.nearMisses, r.time];
  if (nums.some((n) => typeof n !== "number" || !Number.isFinite(n) || n < 0)) return "bad numbers";
  if (r.time > MAX_RUN_SECONDS) return "too long";
  if (r.distance > MAX_SPEED * 1.05 * r.time + 5) return "faster than the ship can fly";
  if (r.coins > r.distance / 1.2 + 5) return "more gems than the track has";
  if (r.gates > r.distance / 8 + 2) return "more walls than the track has";
  if (r.nearMisses > r.gates + 2) return "more near misses than walls";
  const drones = r.drones ?? 0;
  if (typeof drones !== "number" || !Number.isFinite(drones) || drones < 0 || drones > r.distance / 400 + 1) return "too many drones";
  const max = Math.floor(r.distance) + r.coins * COIN_POINTS + r.gates * MAX_GATE_POINTS + r.nearMisses * NEAR_MISS_POINTS + drones * DRONE_POINTS;
  if (r.score > max) return "score too high for this run";
  if (r.score < Math.floor(r.distance)) return "score too low for this run";
  return null;
}

// ---- Nicknames: 2-16 letters, numbers, spaces, - or _. No rude words.

// Short list of common English and Hindi/Indian rude words and slurs, matched after undoing look-alike
// characters (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, @→a, $→s) and squashing repeats.
const RUDE = [
  "fuck", "fuk", "shit", "bitch", "cunt", "dick", "cock", "pussy", "asshole", "bastard", "slut", "whore", "fag",
  "nigg", "nigr", "retard", "rape", "penis", "vagina", "sex", "porn", "nazi", "hitler", "wank", "twat", "boob",
  "chutiya", "chutia", "madarchod", "mc", "bc", "bhenchod", "behenchod", "bsdk", "bhosdi", "gandu", "lund", "lauda",
  "loda", "randi", "harami", "kutta", "kamina", "chod", "gaand", "gand", "jhaat", "tatti",
];
// Short words only count as whole words ("mc" in "mcqueen" is fine); longer ones count anywhere.
const SHORT = 3;

function squash(s: string): string {
  const map: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };
  return s
    .toLowerCase()
    .replace(/[0134579@$!]/g, (c) => map[c] ?? c)
    .replace(/(.)\1+/g, "$1");
}

// Never part of an innocent word, so these count anywhere ("dumbfuck"). Others only count at the start of a word,
// so towns and words like "Scunthorpe" or "grape" are fine.
const ANYWHERE = ["fuck", "shit", "nigg", "chutiya", "madarchod", "bhenchod", "behenchod", "bhosdi"];

export function isRude(name: string): boolean {
  const words = squash(name).split(/[^a-z]+/).filter(Boolean);
  // Spaced-out letters ("f u c k") are joined back into a word.
  const letters = words.filter((w) => w.length === 1).join("");
  const all = letters.length > 1 ? [...words, letters] : words;
  return RUDE.some((w) => {
    const sw = squash(w);
    if (sw.length <= SHORT) return all.includes(sw);
    if (ANYWHERE.includes(w)) return all.some((x) => x.includes(sw));
    return all.some((x) => x.startsWith(sw));
  });
}

/** A cleaned-up nickname, or null with the reason in `why`. */
export function checkName(raw: string): { name: string } | { why: string } {
  const name = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
  if (name.length < 2) return { why: "At least 2 characters, please." };
  if (name.length > 16) return { why: "16 characters at most, please." };
  if (!/^[\p{L}\p{M}\p{N} _-]+$/u.test(name)) return { why: "Letters, numbers, spaces, - and _ only." };
  if (isRude(name)) return { why: "Please pick a friendlier name." };
  return { name };
}

// ---- Days and weeks (UTC, so everyone in the world shares the same daily course and week).

export function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

/** Monday of the week, as "YYYY-MM-DD". */
export function weekKey(d = new Date()): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = (t.getUTCDay() + 6) % 7; // Monday = 0
  t.setUTCDate(t.getUTCDate() - dow);
  return dayKey(t);
}

/** The same course for everyone on a given day. */
export function dailySeed(day: string): number {
  let h = 2166136261;
  for (const c of `nodrunner-daily-${day}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
