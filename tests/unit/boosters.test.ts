import { test, expect } from "bun:test";
import { loadBoosters, payFor, priceToday } from "../../src/game/boosters";
import { newShopState } from "../../src/game/shop";

test("one free booster a day, then they cost gems", () => {
  const s = loadBoosters(null);
  const shop = newShopState();
  shop.gems = 50;
  expect(priceToday("turbo", s, "2027-01-01")).toBe(0);
  expect(payFor("turbo", s, shop, "2027-01-01")).toBe(true);
  expect(shop.gems).toBe(50);
  expect(priceToday("shield", s, "2027-01-01")).toBe(40);
  expect(payFor("turbo", s, shop, "2027-01-01")).toBe(false); // 60, can't afford
  expect(payFor("shield", s, shop, "2027-01-01")).toBe(true);
  expect(shop.gems).toBe(10);
  expect(priceToday("turbo", s, "2027-01-02")).toBe(0); // free again tomorrow
});
