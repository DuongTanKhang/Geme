import { createHash, createECDH, createPrivateKey, createPublicKey, randomBytes, sign, verify, type JsonWebKey } from "node:crypto";

const developmentKey = randomBytes(32);
const lifetimeMs = 8 * 60 * 60 * 1000;
export type OfflinePosGrant = { version: 1; adminId: string; deviceId: string; registeredAt: string; expiresAt: number; permission: "orders.write" };

// Derive a separate signing key from the existing server secret. Only the
// public key is returned to the browser, which can verify grants offline.
function keys() {
  const secret = process.env.ADMIN_AUTH_JWT_SECRET?.trim();
  if ((!secret || Buffer.byteLength(secret) < 32) && process.env.NODE_ENV === "production") {
    throw new Error("Admin signing key is not configured.");
  }
  const scalar = createHash("sha256").update("geme:offline-pos:v1:").update(secret || developmentKey).digest();
  const curve = createECDH("prime256v1");
  curve.setPrivateKey(scalar);
  const point = curve.getPublicKey(undefined, "uncompressed");
  const jwk: JsonWebKey = { kty: "EC", crv: "P-256", x: point.subarray(1, 33).toString("base64url"), y: point.subarray(33).toString("base64url"), d: scalar.toString("base64url") };
  const privateKey = createPrivateKey({ key: jwk, format: "jwk" });
  return { privateKey, publicKey: createPublicKey(privateKey) };
}

export function issueOfflinePosGrant(adminId: string, deviceId: string, registeredAt: string, now = Date.now()) {
  const grant: OfflinePosGrant = { version: 1, adminId, deviceId, registeredAt, expiresAt: now + lifetimeMs, permission: "orders.write" };
  const payload = Buffer.from(JSON.stringify(grant)).toString("base64url");
  const { privateKey, publicKey } = keys();
  const signature = sign("sha256", Buffer.from(payload), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return { ...grant, token: `${payload}.${signature}`, publicKey: publicKey.export({ format: "jwk" }) };
}

export function verifyOfflinePosGrant(token: unknown, adminId: string, now = Date.now()): OfflinePosGrant | null {
  if (typeof token !== "string" || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]+$/.test(parts[0]) || !/^[A-Za-z0-9_-]+$/.test(parts[1])) return null;
  try {
    const { publicKey } = keys();
    if (!verify("sha256", Buffer.from(parts[0]), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(parts[1], "base64url"))) return null;
    const grant = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as OfflinePosGrant;
    if (grant.version !== 1 || grant.permission !== "orders.write" || grant.adminId !== adminId ||
      typeof grant.deviceId !== "string" || typeof grant.registeredAt !== "string" ||
      !Number.isFinite(grant.expiresAt) || grant.expiresAt <= now) return null;
    return grant;
  } catch { return null; }
}
