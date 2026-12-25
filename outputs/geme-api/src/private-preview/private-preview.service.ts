import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomBytes } from "node:crypto";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { isPreviewFeature, previewFeatures, previewOwner, readVisibility, isVisibilityMode, visibilityKey, type PreviewFeature } from "./preview-features.js";

const SESSION_SECONDS = 8 * 60 * 60;
const HANDOFF_MS = 60_000;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
function tokenHash(token: unknown) {
  return typeof token === "string" && tokenPattern.test(token)
    ? createHash("sha256").update(token).digest("hex") : null;
}
const selectAdmin = { id: true, role: true, isActive: true, authVersion: true } as const;

@Injectable()
export class PrivatePreviewService {
  constructor(private readonly db: PrismaService) {}

  visibility(feature: PreviewFeature) { return readVisibility(this.db, feature); }

  async setVisibility(feature: PreviewFeature, value: unknown, actor: AdminIdentity) {
    if (!isVisibilityMode(value)) throw new BadRequestException("Chế độ hiển thị không hợp lệ.");
    const key = visibilityKey(feature);
    await this.db.$transaction(async tx => {
      const previous = await tx.siteSetting.findUnique({ where: { key } });
      await tx.siteSetting.upsert({ where: { key }, create: { key, value }, update: { value } });
      if (previous?.value !== value) {
        await tx.storefrontPreviewGrant.deleteMany({ where: { feature } });
        await tx.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId,
          action: "STOREFRONT_VISIBILITY_UPDATED", entityType: "SITE_SETTING", entityId: key,
          ...(previous ? { before: previous.value as never } : {}), after: value } });
      }
    });
    return { mode: value };
  }

  async issue(identity: AdminIdentity, feature: unknown) {
    if (!isPreviewFeature(feature) || await this.visibility(feature) !== "private" || !previewOwner(identity.id, identity.role)) throw new ForbiddenException();
    const admin = await this.db.adminUser.findUnique({ where: { id: identity.id }, select: selectAdmin });
    if (!admin?.isActive || !previewOwner(admin.id, admin.role)) throw new ForbiddenException();
    const code = randomBytes(32).toString("base64url");
    await this.db.$transaction(async tx => {
      await tx.storefrontPreviewGrant.deleteMany({ where: { OR: [{ expiresAt: { lte: new Date() } }, { adminId: admin.id, kind: "handoff" }] } });
      await tx.storefrontPreviewGrant.create({ data: { tokenHash: tokenHash(code)!, adminId: admin.id, authVersion: admin.authVersion,
        kind: "handoff", feature, expiresAt: new Date(Date.now() + HANDOFF_MS) } });
    });
    return { code, expiresIn: HANDOFF_MS / 1000 };
  }

  async exchange(code: unknown) {
    const hashed = tokenHash(code);
    if (!hashed) throw new NotFoundException();
    const now = new Date();
    return this.db.$transaction(async tx => {
      const grant = await tx.storefrontPreviewGrant.findUnique({ where: { tokenHash: hashed }, include: { admin: { select: selectAdmin } } });
      if (!grant || grant.kind !== "handoff" || grant.expiresAt <= now || !isPreviewFeature(grant.feature) ||
          await this.visibility(grant.feature) !== "private" || !grant.admin.isActive || grant.authVersion !== grant.admin.authVersion ||
          !previewOwner(grant.admin.id, grant.admin.role)) throw new NotFoundException();
      const consumed = await tx.storefrontPreviewGrant.deleteMany({ where: { tokenHash: hashed, kind: "handoff", expiresAt: { gt: now } } });
      if (consumed.count !== 1) throw new NotFoundException();
      // One authorized browser session per owner/feature. Other browsers are revoked.
      await tx.storefrontPreviewGrant.deleteMany({ where: { adminId: grant.adminId, feature: grant.feature, kind: "session" } });
      const session = randomBytes(32).toString("base64url");
      await tx.storefrontPreviewGrant.create({ data: { tokenHash: tokenHash(session)!, adminId: grant.adminId,
        authVersion: grant.authVersion, feature: grant.feature, kind: "session",
        expiresAt: new Date(now.getTime() + SESSION_SECONDS * 1000) } });
      return { session, feature: grant.feature, path: previewFeatures[grant.feature], expiresIn: SESSION_SECONDS };
    });
  }

  async hasAccess(feature: PreviewFeature, session: unknown) {
    const mode = await this.visibility(feature);
    if (mode === "public") return true;
    if (mode === "hidden") return false;
    const hashed = tokenHash(session);
    if (!hashed) return false;
    const grant = await this.db.storefrontPreviewGrant.findUnique({ where: { tokenHash: hashed }, include: { admin: { select: selectAdmin } } });
    return Boolean(grant && grant.kind === "session" && grant.feature === feature && grant.expiresAt > new Date() &&
      grant.admin.isActive && grant.authVersion === grant.admin.authVersion && previewOwner(grant.admin.id, grant.admin.role));
  }

  async requireAccess(feature: PreviewFeature, session: unknown) {
    if (!await this.hasAccess(feature, session)) throw new NotFoundException();
  }

  async revokeSession(session: unknown) {
    const hashed = tokenHash(session);
    if (hashed) await this.db.storefrontPreviewGrant.deleteMany({ where: { tokenHash: hashed, kind: "session" } });
    return { revoked: true };
  }

  async revokeOwner(identity: AdminIdentity) {
    await this.db.storefrontPreviewGrant.deleteMany({ where: { adminId: identity.id } });
    return { revoked: true };
  }
}
