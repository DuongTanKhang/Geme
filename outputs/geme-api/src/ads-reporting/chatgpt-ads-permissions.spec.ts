import test from "node:test";
import assert from "node:assert/strict";
import { ForbiddenException } from "@nestjs/common";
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
