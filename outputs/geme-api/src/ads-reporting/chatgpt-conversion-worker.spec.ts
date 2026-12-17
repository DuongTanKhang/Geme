import test from "node:test";
import assert from "node:assert/strict";
import { ChatgptConversionWorker } from "./chatgpt-conversion-worker.service.js";

test("worker retries with the same order identity and never resends a delivered event", async () => {
  const keys = ["OPENAI_ADS_AUTOMATION_ENABLED", "OPENAI_ADS_CONVERSION_PIXEL_ID", "OPENAI_ADS_CONVERSION_SOURCE_URL", "OPENAI_ADS_AUTOMATION_START_AT"] as const;
  const saved = keys.map((key) => process.env[key]);
  Object.assign(process.env, { OPENAI_ADS_AUTOMATION_ENABLED: "true", OPENAI_ADS_CONVERSION_PIXEL_ID: "pixel",
    OPENAI_ADS_CONVERSION_SOURCE_URL: "https://geme.vn/", OPENAI_ADS_AUTOMATION_START_AT: "2020-01-01T00:00:00Z" });
  const now = new Date();
  const order = { id: "order-1", status: "PROCESSING", salesChannel: "WEBSITE", placedAt: now, totalAmount: 1000,
    marketingSession: { openaiAdsConsentAt: now, openaiOppref: null }, payments: [{ status: "PAID", amount: 1000, paidAt: now }] };
  let delivery: any = null;
  const prisma = {
    $queryRaw: async () => delivery ? [] : [{ id: order.id }],
    order: { findUnique: async () => order },
    chatgptConversionDelivery: {
      createMany: async () => { delivery ||= { orderId: order.id, attempts: 0, nextAttemptAt: now }; },
      findMany: async () => delivery && !delivery.sentAt && !delivery.stoppedAt && delivery.nextAttemptAt <= new Date() ? [delivery] : [],
      updateMany: async ({ data }: any) => { delivery.leaseUntil = data.leaseUntil; delivery.attempts++; return { count: 1 }; },
      update: async ({ data }: any) => { Object.assign(delivery, data); },
    },
  };
  const sent: string[] = [];
  const ads = { sendPaidConversion: async (event: { orderId: string }) => {
    sent.push(event.orderId);
    if (sent.length === 1) throw new Error("temporary");
  } };
  try {
    const worker = new ChatgptConversionWorker(prisma as never, ads as never);
    await worker.tick();
    assert.equal(delivery.lastError, "delivery_failed");
    assert.ok(delivery.nextAttemptAt > now);
    delivery.nextAttemptAt = new Date(0);
    await worker.tick();
    assert.ok(delivery.sentAt);
    await worker.tick();
    assert.deepEqual(sent, ["order-1", "order-1"]);
  } finally {
    keys.forEach((key, i) => { if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i]; });
  }
});
