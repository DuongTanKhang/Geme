import test from "node:test";
import assert from "node:assert/strict";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { ChatgptAdsService } from "./chatgpt-ads.service.js";

test("sensitive reads require both marketing and sensitive permissions before contacting OpenAI", async () => {
  const calls: string[][] = [];
  const permissions = { assertPermissions: async (_actor: unknown, required: string[]) => {
    calls.push(required);
    if (required.includes("chatgptAds.sensitive.manage")) throw new ForbiddenException();
  } };
  const service = new ChatgptAdsService(permissions as never, {} as never);
  for (const path of ["custom_audiences", "custom_audiences/a/operations", "feeds/f/sftp_access"]) {
    calls.length = 0;
    await assert.rejects(service.read({ method: "GET", path }, {} as never), ForbiddenException);
    assert.deepEqual(calls, [["marketing.read"], ["chatgptAds.sensitive.manage"]]);
  }
});

test("conversion source changes require sensitive permission and a boolean setting", async () => {
  const calls: string[][] = [];
  const permissions = { assertPermissions: async (_actor: unknown, required: string[]) => { calls.push(required); } };
  const service = new ChatgptAdsService(permissions as never, {} as never);
  await assert.rejects(service.manage({ method: "POST", path: "conversions/pixels/pixel_1",
    body: { name: "Invalid" } }, {} as never), BadRequestException);
  assert.deepEqual(calls, [["chatgptAds.sensitive.manage"]]);
});

test("conversion event diagnostics never expose raw customer event payloads", async () => {
  const permissions = { assertPermissions: async () => undefined };
  const service = new ChatgptAdsService(permissions as never, {} as never);
  Object.assign(service, { call: async () => ({ data: [{ event_type: "order_created", event_data_json: '{"email":"private@example.com"}' }] }) });
  const result = await service.read({ method: "GET", path: "conversions/events", query: { pid: "pixel_1" } }, {} as never);
  assert.deepEqual(result, { data: [{ event_type: "order_created" }] });
});
