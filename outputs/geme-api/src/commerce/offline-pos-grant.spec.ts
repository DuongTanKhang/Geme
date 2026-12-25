import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { issueOfflinePosGrant, verifyOfflinePosGrant } from "./offline-pos-grant.js";

test("offline POS grants bind identity, device, permission and expiry", async () => {
  const grant = issueOfflinePosGrant("admin-a", "device-a", "registration-a", 1000);
  assert.equal(verifyOfflinePosGrant(grant.token, "admin-a", 1001)?.deviceId, "device-a");
  assert.equal(verifyOfflinePosGrant(grant.token, "admin-b", 1001), null);
  assert.equal(verifyOfflinePosGrant(grant.token, "admin-a", grant.expiresAt), null);
  const [payload, signature] = grant.token.split(".");
  assert.equal(verifyOfflinePosGrant(`${payload.slice(0, -2)}AA.${signature}`, "admin-a", 1001), null);
  const key = await webcrypto.subtle.importKey("jwk", grant.publicKey as webcrypto.JsonWebKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  assert.equal(await webcrypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, Buffer.from(signature, "base64url"), Buffer.from(payload)), true);
});
