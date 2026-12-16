import assert from "node:assert/strict";
import { test } from "node:test";
import { approvalWays, approvalKey } from "./approvalways.ts";

test("desktop app on a Mac that can approve: Touch ID, no phone", () => {
  assert.deepEqual(approvalWays(true, true, "mac"), { computer: "Approve with Touch ID", phone: false });
});

test("desktop app on Windows that can approve: Windows Hello, no phone", () => {
  assert.deepEqual(approvalWays(true, true, "windows"), { computer: "Approve with Windows Hello", phone: false });
});

test("no way on the computer: only the phone", () => {
  assert.deepEqual(approvalWays(false, true, "mac"), { computer: null, phone: true });
  assert.deepEqual(approvalWays(false, false, "mac"), { computer: null, phone: true });
});

test("a browser: the computer's approve and the phone both stay", () => {
  assert.deepEqual(approvalWays(true, false, "mac"), { computer: "Approve", phone: true });
});

test("Later only matches this request, including after a refresh", () => {
  const request = { id: "a", taskId: "task", reason: "first", createdAt: 1 };
  const later = new Set([approvalKey(request)]);
  assert.ok(later.has(approvalKey({ ...request })));
  for (const change of [{ id: "b" }, { createdAt: 2 }, { reason: "changed" }, { taskId: "other" }]) {
    assert.ok(!later.has(approvalKey({ ...request, ...change })));
  }
});
