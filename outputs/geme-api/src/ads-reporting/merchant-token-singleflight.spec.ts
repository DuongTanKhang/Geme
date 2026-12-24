import test from "node:test";
import assert from "node:assert/strict";
import { MerchantApiService } from "./merchant-api.service.js";

test("concurrent GMC reads share one OAuth refresh", async () => {
  const keys = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GMC_REFRESH_TOKEN", "GMC_MERCHANT_ID"];
  const old = keys.map(key => process.env[key]);
  const originalFetch = globalThis.fetch;
  let calls = 0;
  try {
    keys.forEach(key => { process.env[key] = "test-value"; });
    process.env.GMC_MERCHANT_ID = "123456";
    globalThis.fetch = async () => {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 10));
      return Response.json({ access_token: "test-token", expires_in: 3600 });
    };
    const service = new MerchantApiService({} as never, {} as never);
    const tokens = await Promise.all(Array.from({ length: 20 }, () => (service as any).accessToken()));
    assert.equal(calls, 1);
    assert.ok(tokens.every(token => token === "test-token"));
  } finally {
    globalThis.fetch = originalFetch;
    keys.forEach((key, index) => { if (old[index] === undefined) delete process.env[key]; else process.env[key] = old[index]; });
  }
});
