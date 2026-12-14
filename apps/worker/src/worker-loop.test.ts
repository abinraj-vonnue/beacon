import assert from "node:assert/strict";
import test from "node:test";
import type { ClaimedMonitor } from "./monitor-claim.js";
import { processBatch } from "./worker-loop.js";

const monitor: ClaimedMonitor = {
  id: "monitor-1",
  name: "Example",
  url: "https://example.com",
  interval_seconds: 60,
  timeout_ms: 60_000,
  expected_status_code: 200,
  next_check_at: new Date("2026-01-01T00:00:00Z"),
};

test("skips check processing when no monitors are due", async () => {
  await processBatch({
    claimDueMonitors: async () => [],
    executeHttpCheck: async () => assert.fail("Unexpected HTTP check"),
    processCheckResult: async () => assert.fail("Unexpected result persistence"),
    rescheduleAfterFailure: async () => assert.fail("Unexpected retry"),
    logger: { info() {}, error() {} },
  });
});

test("processes one leased monitor and reschedules it after persistence fails", async () => {
  const events: string[] = [];
  let claimedBatchSize = 0;
  let leaseSeconds = 0;

  await processBatch({
    claimDueMonitors: async (batchSize, requestedLeaseSeconds) => {
      claimedBatchSize = batchSize;
      leaseSeconds = requestedLeaseSeconds;
      return [monitor];
    },
    executeHttpCheck: async () => {
      events.push("check");
      return {
        ok: false,
        statusCode: null,
        latencyMs: 60_000,
        error: "timeout",
      };
    },
    processCheckResult: async () => {
      events.push("persist");
      throw new Error("database unavailable");
    },
    rescheduleAfterFailure: async (monitorId) => {
      events.push(`retry:${monitorId}`);
    },
    logger: { info() {}, error() {} },
  });

  assert.equal(claimedBatchSize, 1);
  assert.ok(leaseSeconds * 1_000 > monitor.timeout_ms);
  assert.deepEqual(events, [
    "check",
    "persist",
    "retry:monitor-1",
  ]);
});

test("does not retry when a failed HTTP check is successfully persisted", async () => {
  const events: string[] = [];

  await processBatch({
    claimDueMonitors: async () => {
      return [monitor];
    },
    executeHttpCheck: async () => ({
      ok: false,
      statusCode: 503,
      latencyMs: 12,
      error: "Expected HTTP 200, received 503",
    }),
    processCheckResult: async () => {
      events.push("persist");
    },
    rescheduleAfterFailure: async () => {
      events.push("retry");
    },
    logger: { info() {}, error() {} },
  });

  assert.deepEqual(events, ["persist"]);
});

test("persists the successful HTTP check with its monitor", async () => {
  const result = { ok: true, statusCode: 200, latencyMs: 12, error: null };
  const persisted: unknown[] = [];

  await processBatch({
    claimDueMonitors: async () => [monitor],
    executeHttpCheck: async (claimedMonitor) => {
      assert.strictEqual(claimedMonitor, monitor);
      return result;
    },
    processCheckResult: async (input) => {
      persisted.push(input);
    },
    rescheduleAfterFailure: async () => assert.fail("Unexpected retry"),
    logger: { info() {}, error() {} },
  });

  assert.deepEqual(persisted, [{ monitor, result }]);
});

test("reschedules a monitor when the HTTP check itself throws", async () => {
  const events: string[] = [];
  const errors: unknown[] = [];

  await processBatch({
    claimDueMonitors: async () => [monitor],
    executeHttpCheck: async () => {
      events.push("check");
      throw new Error("request transport failed");
    },
    processCheckResult: async () => {
      events.push("persist");
    },
    rescheduleAfterFailure: async (monitorId) => {
      events.push(`retry:${monitorId}`);
    },
    logger: {
      info() {},
      error(message, details) {
        errors.push({ message, details });
      },
    },
  });

  assert.deepEqual(events, ["check", "retry:monitor-1"]);
  assert.equal(errors.length, 1);
  assert.deepEqual(errors[0], {
    message: "Failed to process monitor check",
    details: {
      monitorId: "monitor-1",
      message: "request transport failed",
    },
  });
});


test("continues processing when retry scheduling itself fails", async () => {
  const events: string[] = [];
  const errors: unknown[] = [];

  await processBatch({
    claimDueMonitors: async () => [monitor, { ...monitor, id: "monitor-2" }],
    executeHttpCheck: async (claimedMonitor) => {
      events.push(`check:${claimedMonitor.id}`);
      if (claimedMonitor.id === monitor.id) {
        throw new Error("request transport failed");
      }
      return {
        ok: true,
        statusCode: 200,
        latencyMs: 8,
        error: null,
      };
    },
    processCheckResult: async ({ monitor: claimedMonitor }) => {
      events.push(`persist:${claimedMonitor.id}`);
    },
    rescheduleAfterFailure: async () => {
      events.push("retry");
      throw new Error("database unavailable");
    },
    logger: {
      info() {},
      error(message, details) {
        errors.push({ message, details });
      },
    },
  });

  assert.deepEqual(events, [
    "check:monitor-1",
    "retry",
    "check:monitor-2",
    "persist:monitor-2",
  ]);
  assert.deepEqual(errors, [
    {
      message: "Failed to process monitor check",
      details: {
        monitorId: "monitor-1",
        message: "request transport failed",
      },
    },
    {
      message: "Failed to reschedule monitor after processing error",
      details: {
        monitorId: "monitor-1",
        message: "database unavailable",
      },
    },
  ]);
});
