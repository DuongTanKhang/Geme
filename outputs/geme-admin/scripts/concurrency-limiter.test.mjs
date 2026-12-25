import test from "node:test";
import assert from "node:assert/strict";
import { createConcurrencyLimiter } from "../lib/concurrency-limiter.ts";

test("uploads stay within the concurrency limit and preserve caller order", async () => {
  const run = createConcurrencyLimiter(3);
  let active = 0, peak = 0;
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) => run(async () => {
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setTimeout(resolve, (12 - i) % 4 + 1));
    active--;
    return i;
  })));
  assert.equal(peak, 3);
  assert.deepEqual(results, Array.from({ length: 12 }, (_, i) => i));
});

test("aborted queued uploads do not run and failures release their slot", async () => {
  const run = createConcurrencyLimiter(1);
  const controller = new AbortController();
  let called = false;
  const failed = run(async () => { await new Promise(r => setTimeout(r, 5)); throw new Error("failed"); });
  const aborted = run(async () => { called = true; }, controller.signal);
  controller.abort();
  await assert.rejects(failed, /failed/);
  await assert.rejects(aborted, { name: "AbortError" });
  assert.equal(called, false);
  assert.equal(await run(async () => 42), 42);
});
