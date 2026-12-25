import test from "node:test";
import assert from "node:assert/strict";
import { BadGatewayException, ServiceUnavailableException } from "@nestjs/common";
import { classifyGoogleConnectionError, GoogleConnectionVerifier } from "./google-connection-health.js";

test("Google health distinguishes reauthorization, permissions and quota without exposing provider details", () => {
  assert.equal(classifyGoogleConnectionError(new ServiceUnavailableException({ code: "GMC_REAUTH_REQUIRED" })), "reauth_required");
  assert.equal(classifyGoogleConnectionError(new BadGatewayException({ providerStatus: 403, message: "private" })), "permission_denied");
  assert.equal(classifyGoogleConnectionError(new BadGatewayException({ status: 429 })), "rate_limited");
  assert.equal(classifyGoogleConnectionError(new Error("private")), "unavailable");
});

test("Google health probes only configured connections and shares concurrent reads", async () => {
  const verifier = new GoogleConnectionVerifier();
  let calls = 0;
  const probe = async () => { calls++; await Promise.resolve(); };
  assert.equal((await verifier.verify(false, probe)).state, "unconfigured");
  assert.equal(calls, 0);
  const [a, b] = await Promise.all([verifier.verify(true, probe), verifier.verify(true, probe)]);
  assert.equal(calls, 1);
  assert.equal(a.state, "connected");
  assert.ok(a.lastVerifiedAt);
  assert.deepEqual(a, b);
  await verifier.verify(true, probe);
  assert.equal(calls, 1);
});
