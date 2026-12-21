import { createHash } from "node:crypto";

export function customerMatchEmailHash(value: string | null | undefined): string | null {
  const email = (value || "").trim().toLowerCase();
  if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const [local, domain] = email.split("@");
  const normalized = domain === "gmail.com" || domain === "googlemail.com"
    ? `${local.split("+")[0].replace(/\./g, "")}@${domain}` : email;
  return createHash("sha256").update(normalized).digest("hex");
}

export function customerMatchConsent(customer: { authSubjectId: string | null; email: string | null; status: string; googleAdsConsentAt: Date | null; googleAdsConsentRevokedAt: Date | null }) {
  if (!customer.authSubjectId || customer.status !== "ACTIVE" || !customer.googleAdsConsentAt || customer.googleAdsConsentRevokedAt) return null;
  return customerMatchEmailHash(customer.email);
}

export function customerMatchMember(hash: string) {
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("Invalid SHA-256 identifier");
  return { compositeData: { userData: { userIdentifiers: [{ emailAddress: hash }] } } };
}
