import assert from "node:assert/strict";
import test from "node:test";
import { canRegisterWithPrivacyPolicy, canSubmitRegistration } from "../app/lib/registration-policy.ts";

test("registration accepts only a published privacy policy with readable content", () => {
  assert.equal(canRegisterWithPrivacyPolicy({ slug: "bao-mat", title: "Bảo mật", status: "PUBLISHED", content: "Nội dung đã công bố" }), true);
  assert.equal(canRegisterWithPrivacyPolicy({ slug: "bao-mat", title: "Bảo mật", status: "DRAFT", content: "Bản nháp" }), false);
  assert.equal(canRegisterWithPrivacyPolicy({ slug: "bao-mat", title: "Bảo mật", status: "PUBLISHED", content: "  " }), false);
  assert.equal(canRegisterWithPrivacyPolicy({ slug: "mua-hang", title: "Mua hàng", status: "PUBLISHED", content: "Nội dung" }), false);
  assert.equal(canRegisterWithPrivacyPolicy(null), false);
});

test("registration requires explicit consent and a published privacy policy", () => {
  const publishedPolicy = { slug: "bao-mat", title: "Bảo mật", status: "PUBLISHED", content: "Nội dung đã công bố" };
  assert.equal(canSubmitRegistration(true, publishedPolicy), true);
  assert.equal(canSubmitRegistration(false, publishedPolicy), false);
  assert.equal(canSubmitRegistration("on", publishedPolicy), false);
  assert.equal(canSubmitRegistration(true, { ...publishedPolicy, status: "DRAFT" }), false);
  assert.equal(canSubmitRegistration(true, null), false);
});
