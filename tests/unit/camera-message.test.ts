import { test, expect } from "bun:test";
import { explainCameraError } from "../../src/head/tracker";

test("camera messages are friendly, name the game's button, and offer another way to play", () => {
  const denied = { name: "NotAllowedError" };
  const phone = explainCameraError(denied, "Play with your head", true);
  expect(phone).toMatch(/camera is off/i);
  expect(phone).toMatch(/Permissions|Site settings/);
  expect(phone).toMatch(/Play with your head/);
  expect(phone).toMatch(/swipes/);
  expect(explainCameraError(denied, "Play with your head", false)).toMatch(/arrow keys/);
  for (const name of ["NotFoundError", "NotReadableError", "Whatever"])
    expect(explainCameraError({ name }, "Play with your head", true)).not.toMatch(/claude/i);
});

import { inAppBrowser, inAppMessage } from "../../src/head/tracker";

test("app browsers that can't use the camera are recognised; normal browsers aren't", () => {
  const chromeAndroid = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36";
  const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
  const insta = "Mozilla/5.0 (Linux; Android 13; SM-A515F Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 Instagram 312.0.0.0";
  const fbIos = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/440.0]";
  const webview = "Mozilla/5.0 (Linux; Android 12; Pixel 5; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36";
  expect(inAppBrowser(chromeAndroid)).toBe(false);
  expect(inAppBrowser(safari)).toBe(false);
  expect(inAppBrowser(insta)).toBe(true);
  expect(inAppBrowser(fbIos)).toBe(true);
  expect(inAppBrowser(webview)).toBe(true);
  expect(inAppMessage(true)).toMatch(/Open in browser/);
  expect(inAppMessage(true)).toMatch(/swipes/);
});
