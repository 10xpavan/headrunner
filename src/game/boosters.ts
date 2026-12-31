// Pre-run boosters ("Meaningful Choice" + "Boosters" from Actionable Gamification): before a run you may pick one
// helper. One is free each day; otherwise it costs gems. Unlocked at pilot rank 4. Not used in the daily challenge,
// so that stays fair for everyone.

import type { ShopState } from "./shop";

export type BoosterId = "turbo" | "shield" | "magnet";

export const BOOSTERS: { id: BoosterId; icon: string; name: string; price: number; desc: string }[] = [
  { id: "turbo", icon: "🚀", name: "Turbo start", price: 60, desc: "6 seconds of fast, wall-proof flying" },
  { id: "shield", icon: "🛡️", name: "Shield", price: 40, desc: "Start with a shield" },
  { id: "magnet", icon: "🧲", name: "Mega magnet", price: 40, desc: "Pull in gems for 25 seconds" },
];

export const TURBO_TIME = 6;
export const TURBO_SPEED = 1.6; // times normal speed
export const MEGA_MAGNET_TIME = 25;

export interface BoosterState {
  freeDay: string; // UTC day the free booster was last used
}

export function loadBoosters(raw: string | null): BoosterState {
  try {
    const s = JSON.parse(raw ?? "") as BoosterState;
    if (typeof s.freeDay === "string") return s;
  } catch {
    /* fresh */
  }
  return { freeDay: "" };
}

export function priceToday(id: BoosterId, s: BoosterState, day: string): number {
  return s.freeDay === day ? BOOSTERS.find((b) => b.id === id)!.price : 0;
}

/** Pay for a booster (free once a day). False if you can't afford it. */
export function payFor(id: BoosterId, s: BoosterState, shop: ShopState, day: string): boolean {
  const price = priceToday(id, s, day);
  if (price === 0) {
    s.freeDay = day;
    return true;
  }
  if (shop.gems < price) return false;
  shop.gems -= price;
  return true;
}
