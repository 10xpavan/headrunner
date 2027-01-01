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
