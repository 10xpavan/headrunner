// The hangar: gems you collect buy new ship colours and engine trails. No real money, ever.
// Pure logic on a plain saved object, so it can be unit tested.

export type ItemType = "ship" | "trail";

export interface Item {
  id: string;
  type: ItemType;
  name: string;
  price: number;
  /** Ship: [hull, wings, glass, engine glow]. Trail: [colour] or "rainbow". */
  colors: number[] | "rainbow";
}

export const ITEMS: Item[] = [
  { id: "ship-classic", type: "ship", name: "Starling", price: 0, colors: [0xf4f4ff, 0xff3fa4, 0x5fe8ff, 0x6ff7ff] },
  { id: "ship-mint", type: "ship", name: "Mint Comet", price: 150, colors: [0xeafff6, 0x2bd99a, 0xffe27a, 0x7dffcf] },
  { id: "ship-sunset", type: "ship", name: "Sunset", price: 300, colors: [0xfff1e0, 0xff7a3d, 0xff4fd8, 0xffb347] },
  { id: "ship-midnight", type: "ship", name: "Midnight", price: 500, colors: [0x2a2650, 0x7c4dff, 0x6ff7ff, 0xa36bff] },
  { id: "ship-gold", type: "ship", name: "Golden Ace", price: 900, colors: [0xfff3c4, 0xffc21f, 0xff6a00, 0xffe066] },
  { id: "trail-cyan", type: "trail", name: "Ion Blue", price: 0, colors: [0x6ff7ff] },
  { id: "trail-pink", type: "trail", name: "Bubblegum", price: 100, colors: [0xff4fd8] },
  { id: "trail-gold", type: "trail", name: "Stardust", price: 250, colors: [0xffd23f] },
  { id: "trail-green", type: "trail", name: "Plasma", price: 400, colors: [0x2bff9a] },
  { id: "trail-rainbow", type: "trail", name: "Rainbow", price: 800, colors: "rainbow" },
];

export const DAILY_BONUS = 100;

export interface ShopState {
  gems: number;
  owned: string[];
  ship: string;
  trail: string;
  lastBonusDay: string; // YYYY-MM-DD of the last daily bonus
}

export function newShopState(): ShopState {
  return { gems: 0, owned: ["ship-classic", "trail-cyan"], ship: "ship-classic", trail: "trail-cyan", lastBonusDay: "" };
}

export function loadShop(json: string | null): ShopState {
  try {
    const s = { ...newShopState(), ...(JSON.parse(json ?? "") as Partial<ShopState>) };
    if (typeof s.gems !== "number" || !Array.isArray(s.owned)) return newShopState();
    s.gems = Math.max(0, Math.floor(s.gems));
    for (const id of ["ship-classic", "trail-cyan"]) if (!s.owned.includes(id)) s.owned.push(id);
    if (!s.owned.includes(s.ship)) s.ship = "ship-classic";
    if (!s.owned.includes(s.trail)) s.trail = "trail-cyan";
    return s;
  } catch {
    return newShopState();
  }
}

export function item(id: string): Item {
  return ITEMS.find((i) => i.id === id) ?? ITEMS[0]!;
}

export type BuyResult = "bought" | "equipped" | "too-expensive" | "unknown";

/** Buy (if needed) and equip. Owned items just get equipped. */
export function buyOrEquip(s: ShopState, id: string): BuyResult {
  const it = ITEMS.find((i) => i.id === id);
  if (!it) return "unknown";
  let result: BuyResult = "equipped";
  if (!s.owned.includes(id)) {
    if (s.gems < it.price) return "too-expensive";
    s.gems -= it.price;
    s.owned.push(id);
    result = "bought";
  }
  if (it.type === "ship") s.ship = id;
  else s.trail = id;
  return result;
}

/** Local date as YYYY-MM-DD. */
export function today(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Gives the daily bonus once per calendar day. Returns the gems given (0 if already claimed today). */
export function claimDailyBonus(s: ShopState, day = today()): number {
  if (s.lastBonusDay === day) return 0;
  s.lastBonusDay = day;
  s.gems += DAILY_BONUS;
  return DAILY_BONUS;
}
