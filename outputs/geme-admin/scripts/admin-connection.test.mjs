import assert from "node:assert/strict";
import test from "node:test";
import { probeAdminConnection } from "../lib/admin-connection.ts";

test("checks the GEME session endpoint independently of an advertising request", async () => {
  const result = await probeAdminConnection("/api/admin", async (url, options) => {
    assert.equal(url, "/api/admin/admin/auth/me");
    assert.equal(options.credentials, "same-origin");
    return new Response("{}", { status: 200 });
  });
  assert.equal(result, "connected");
});

test("expired sessions are not treated as offline POS devices", async () => {
  for (const status of [401, 403]) {
    assert.equal(await probeAdminConnection("/api/admin", async () => new Response(null, { status })), "session-expired");
  }
});

test("only a failed GEME connection check reports offline", async () => {
  assert.equal(await probeAdminConnection("/api/admin", async () => new Response(null, { status: 503 })), "offline");
  assert.equal(await probeAdminConnection("/api/admin", async () => { throw new Error("network unavailable"); }), "offline");
});
