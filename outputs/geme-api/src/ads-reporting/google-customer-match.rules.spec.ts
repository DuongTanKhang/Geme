import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { customerMatchConsent, customerMatchEmailHash, customerMatchMember } from "./google-customer-match.rules.js";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
test("Google contact formatting normalizes Gmail only", () => {
  assert.equal(customerMatchEmailHash(" Cloudy.SanFrancisco+shopping@GMAIL.com "), hash("cloudysanfrancisco@gmail.com"));
  assert.equal(customerMatchEmailHash(" User.Name+NYC@Example.com "), hash("user.name+nyc@example.com"));
  assert.equal(customerMatchEmailHash("not an email"), null);
  assert.throws(() => customerMatchMember("raw@example.com"));
  assert.equal(customerMatchMember(hash("a@example.com")).compositeData.userData.userIdentifiers[0].emailAddress, hash("a@example.com"));
});
test("only active verified accounts with current consent are eligible", () => {
  const customer = { authSubjectId: "verified", email: "a@example.com", status: "ACTIVE", googleAdsConsentAt: new Date(), googleAdsConsentRevokedAt: null };
  assert.equal(customerMatchConsent(customer), hash("a@example.com"));
  assert.equal(customerMatchConsent({ ...customer, googleAdsConsentRevokedAt: new Date() }), null);
  assert.equal(customerMatchConsent({ ...customer, googleAdsConsentAt: null }), null);
  assert.equal(customerMatchConsent({ ...customer, authSubjectId: null }), null);
  assert.equal(customerMatchConsent({ ...customer, status: "BLOCKED" }), null);
});
