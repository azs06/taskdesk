import assert from "node:assert/strict";
import { test } from "node:test";

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
};
const { pickedSound, pickSound, soundChoices, soundOnAt } = await import("./sound.ts");

test("the picked sound: a built-in or a shared id, else the chime", () => {
  assert.equal(pickedSound(), "chime");
  pickSound("marimba");
  assert.equal(pickedSound(), "marimba");
  pickSound("s-mxgam55gab12");
  assert.equal(pickedSound(), "s-mxgam55gab12");
  pickSound("nope");
  assert.equal(pickedSound(), "chime");
});

test("the built-ins come first, Chime the default", () => {
  assert.deepEqual(soundChoices().map((c) => c.id).slice(0, 2), ["chime", "pop"]);
});

test("the Needs you sound: off on a new device, kept on a device that used Taskdesk before, a saved choice wins", () => {
  const at = (m: Record<string, string>) => soundOnAt((k) => m[k] ?? null);
  assert.deepEqual(at({}), { on: false, keep: "1" });
  assert.deepEqual(at({ widgetSince: "1797400000000" }), { on: true, keep: "0" });
  assert.deepEqual(at({ tab: "needs" }), { on: true, keep: "0" });
  assert.deepEqual(at({ widgetSince: "1797400000000", needsYouSoundOff: "1" }), { on: false });
  assert.deepEqual(at({ needsYouSoundOff: "0" }), { on: true });
  assert.deepEqual(at({ needsYouSoundOff: "1" }), { on: false });
});
