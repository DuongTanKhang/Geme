import { BadRequestException, HttpException, Injectable, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { GoogleDataManagerService } from "./google-data-manager.service.js";
import { customerMatchConsent, customerMatchMember } from "./google-customer-match.rules.js";

const customerFields = { id: true, authSubjectId: true, email: true, status: true, googleAdsConsentAt: true, googleAdsConsentRevokedAt: true } as const;
const BATCH = 500;
const validId = (id: unknown) => typeof id === "string" && /^\d{1,30}$/.test(id);

@Injectable()
export class GoogleCustomerMatchService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  private scanCursor?: string;
  constructor(private readonly prisma: PrismaService, private readonly dm: GoogleDataManagerService) {}

  onModuleInit() {
    if (!this.dm.config().configured) return;
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  private requireWrites() {
    const config = this.dm.config();
    if (!config.configured || !config.enabled) throw new ServiceUnavailableException("Customer Match chưa được bật hoặc thiếu OAuth Data Manager.");
    return config;
  }
  private async audience(id: unknown) {
    if (!validId(id)) throw new BadRequestException("Mã danh sách đối tượng không hợp lệ.");
    const list = await this.dm.call(`${this.dm.parent()}/userLists/${id}`);
    if (!list.ingestedUserListInfo?.uploadKeyTypes?.includes("CONTACT_ID") || list.readOnly || list.membershipStatus === "CLOSED")
      throw new BadRequestException("Danh sách phải là Customer Match thông tin liên hệ đang mở và cho phép cập nhật.");
    return list;
  }
  async status() {
    const c = this.dm.config();
    const [consented, states] = await Promise.all([
      this.prisma.customer.count({ where: { authSubjectId: { not: null }, email: { not: null }, status: "ACTIVE", googleAdsConsentAt: { not: null }, googleAdsConsentRevokedAt: null } }),
      this.prisma.googleCustomerMatchMember.groupBy({ by: ["state"], where: { accountId: c.accountId }, _count: true }),
    ]);
    return { configured: c.configured, enabled: c.enabled, missing: c.missing, accountId: c.accountId || null, consented,
      states: Object.fromEntries(states.map(s => [s.state, s._count])) };
  }
  async lists() {
    const c = this.dm.config();
    if (!c.configured) throw new ServiceUnavailableException("Chưa cấu hình Google Data Manager.");
    const lists: any[] = []; let token = ""; const seen = new Set<string>();
    do {
      const data = await this.dm.call(`${this.dm.parent()}/userLists?pageSize=100${token ? "&pageToken=" + encodeURIComponent(token) : ""}`);
      lists.push(...(data.userLists || []).filter((l: any) => l.ingestedUserListInfo?.uploadKeyTypes?.includes("CONTACT_ID"))
        .map((l: any) => ({ id: l.id, name: l.displayName, status: l.membershipStatus, sizeInfo: l.sizeInfo, readOnly: l.readOnly })));
      token = data.nextPageToken || "";
      if (token && seen.has(token)) throw new ServiceUnavailableException("Google trả con trỏ danh sách bị lặp.");
      if (token) seen.add(token);
    } while (token && seen.size < 100);
    return { lists, truncated: Boolean(token) };
  }
  async create(input: Record<string, unknown>, actor: AdminIdentity) {
    this.requireWrites();
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 100 || input.confirm !== "TẠO DANH SÁCH") throw new BadRequestException("Nhập tên và xác nhận tạo danh sách.");
    const days = Number(input.days || 30);
    if (!Number.isInteger(days) || days < 1 || days > 540) throw new BadRequestException("Thời hạn phải từ 1 đến 540 ngày.");
    const list = await this.dm.call(`${this.dm.parent()}/userLists`, "POST", { displayName: name,
      description: "GEME – khách đã đồng ý nhận quảng cáo cá nhân hóa", membershipDuration: `${days * 86400}s`,
      ingestedUserListInfo: { uploadKeyTypes: ["CONTACT_ID"], contactIdInfo: { dataSourceType: "DATA_SOURCE_TYPE_FIRST_PARTY" } } });
    await this.audit(actor, "google_customer_match.create", String(list.id), { name });
    return { id: list.id, name: list.displayName };
  }
  private audit(actor: AdminIdentity, action: string, id: string, after: object) {
    return this.prisma.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action,
      entityType: "google_customer_match", entityId: id, after } });
  }
  async enqueue(input: Record<string, unknown>, actor: AdminIdentity) {
    const config = this.requireWrites();
    if (input.confirm !== "ĐỒNG BỘ CUSTOMER MATCH" || input.termsAccepted !== true)
      throw new BadRequestException("Cần xác nhận điều khoản Customer Match và đồng bộ.");
    await this.audience(input.audienceId);
    const audienceId = String(input.audienceId);
    await this.audit(actor, "google_customer_match.enqueue", audienceId, { termsAccepted: true });
    let cursor: string | undefined; let queued = 0; let eligible = 0;
    for (;;) {
      const customers = await this.prisma.customer.findMany({ where: { authSubjectId: { not: null }, email: { not: null },
        status: "ACTIVE", googleAdsConsentAt: { not: null }, googleAdsConsentRevokedAt: null },
        select: customerFields, orderBy: { id: "asc" }, take: BATCH, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      if (!customers.length) break;
      const members = customers.flatMap(c => {
        const emailHash = customerMatchConsent(c);
        return emailHash ? [{ customerId: c.id, accountId: config.accountId, audienceId, emailHash, state: "ADD_QUEUED" }] : [];
      });
      eligible += members.length;
      if (members.length) queued += (await this.prisma.googleCustomerMatchMember.createMany({ data: members, skipDuplicates: true })).count;
      cursor = customers[customers.length - 1].id;
      if (customers.length < BATCH) break;
    }
    void this.tick();
    return { eligible, queued };
  }
  async retry(input: Record<string, unknown>, actor: AdminIdentity) {
    const config = this.dm.config();
    if (!config.configured) throw new ServiceUnavailableException("Chưa cấu hình Google Data Manager.");
    if (input.confirm !== "THỬ LẠI") throw new BadRequestException("Cần xác nhận thử lại.");
    const accountId = config.accountId;
    const result = await this.prisma.googleCustomerMatchMember.findMany({ where: { accountId,
      state: { in: ["ADD_FAILED", "ADD_PARTIAL", "REMOVE_FAILED", "ADD_UNKNOWN", "REMOVE_UNKNOWN"] }, updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } },
      select: { id: true, state: true }, take: 5000 });
    let queued = 0;
    for (const state of ["ADD_FAILED", "ADD_PARTIAL", "ADD_UNKNOWN", "REMOVE_FAILED", "REMOVE_UNKNOWN"]) {
      if (state === "ADD_FAILED" && !config.enabled) continue;
      const ids = result.filter(r => r.state === state).map(r => r.id);
      // An unknown upload may already exist at Google. Remove it first, even if consent changed.
      const next = state === "ADD_UNKNOWN" || state === "ADD_PARTIAL" || state.startsWith("REMOVE") ? "REMOVE_QUEUED" : "ADD_QUEUED";
      if (ids.length) queued += (await this.prisma.googleCustomerMatchMember.updateMany({ where: { id: { in: ids }, state },
        data: { state: next, requestId: null, claimId: null, message: null } })).count;
    }
    await this.audit(actor, "google_customer_match.retry", accountId, { count: queued });
    void this.tick();
    return { queued };
  }
  async tick() {
    const config = this.dm.config();
    if (!config.configured || this.running) return;
    this.running = true;
    try {
      // An interrupted outbound request may have reached Google. Require an explicit retry.
      await this.prisma.googleCustomerMatchMember.updateMany({ where: { accountId: config.accountId,
        state: { in: ["ADD_SUBMITTING", "REMOVE_SUBMITTING"] }, updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } }, data: { message: "Chưa xác định Google đã nhận hay chưa." } });
      for (const kind of ["ADD", "REMOVE"]) {
        await this.prisma.googleCustomerMatchMember.updateMany({ where: { accountId: config.accountId, state: kind + "_SUBMITTING",
          updatedAt: { lt: new Date(Date.now() - 15 * 60_000) } }, data: { state: kind + "_UNKNOWN" } });
      }
      const processing = await this.prisma.googleCustomerMatchMember.findMany({ where: { accountId: config.accountId, state: { in: ["ADD_PROCESSING", "REMOVE_PROCESSING"] }, requestId: { not: null } },
        select: { requestId: true, state: true }, distinct: ["requestId"], orderBy: { updatedAt: "asc" }, take: 20 });
      for (const p of processing) {
        if (!p.requestId) continue;
        try {
          const result = await this.dm.call("requestStatus:retrieve?requestId=" + encodeURIComponent(p.requestId));
          const statuses = (result.requestStatusPerDestination || []).map((s: any) => s.requestStatus);
          if (!statuses.length || statuses.some((s: string) => s === "PROCESSING" || s === "REQUEST_STATUS_UNKNOWN")) {
            await this.prisma.googleCustomerMatchMember.updateMany({ where: { accountId: config.accountId, requestId: p.requestId, state: p.state }, data: { updatedAt: new Date() } });
            continue;
          }
          const add = p.state === "ADD_PROCESSING";
          const success = statuses.every((s: string) => s === "SUCCESS");
          const partial = statuses.includes("PARTIAL_SUCCESS");
          const state = success ? (add ? "ACTIVE" : "REMOVED") : partial ? (add ? "ADD_PARTIAL" : "REMOVE_FAILED") : (add ? "ADD_FAILED" : "REMOVE_FAILED");
          await this.prisma.googleCustomerMatchMember.updateMany({ where: { accountId: config.accountId, requestId: p.requestId, state: p.state },
            data: { state, message: partial ? "Google xử lý một phần; cần kiểm tra kết quả." : success ? null : "Google từ chối xử lý yêu cầu." } });
        } catch {
          await this.prisma.googleCustomerMatchMember.updateMany({ where: { accountId: config.accountId, requestId: p.requestId, state: p.state },
            data: { updatedAt: new Date(), message: "Chưa đọc được trạng thái từ Google. Hệ thống sẽ thử lại." } });
        }
      }
      // Recheck consent and current email, including deleted accounts, before removal.
      const scan = await this.prisma.googleCustomerMatchMember.findMany({ where: { accountId: config.accountId, ...(this.scanCursor ? { id: { gt: this.scanCursor } } : {}), state: { in: ["ACTIVE", "ADD_PARTIAL", "ADD_QUEUED", "ADD_FAILED", "ADD_UNKNOWN"] } },
        select: { id: true, customerId: true, emailHash: true, state: true }, orderBy: { id: "asc" }, take: BATCH });
      const customers = await this.prisma.customer.findMany({ where: { id: { in: scan.map(m => m.customerId) } }, select: customerFields });
      const hashes = new Map(customers.map(c => [c.id, customerMatchConsent(c)]));
      for (const m of scan) {
        if (hashes.get(m.customerId) === m.emailHash) continue;
        if (m.state === "ADD_QUEUED" || m.state === "ADD_FAILED") {
          await this.prisma.googleCustomerMatchMember.deleteMany({ where: { id: m.id, state: m.state } });
        } else if (m.state === "ACTIVE" || m.state === "ADD_PARTIAL" || m.state === "ADD_UNKNOWN") {
          await this.prisma.googleCustomerMatchMember.updateMany({ where: { id: m.id, state: m.state }, data: { state: "REMOVE_QUEUED", requestId: null, claimId: null } });
        }
      }
      this.scanCursor = scan.length === BATCH ? scan[scan.length - 1].id : undefined;
      // Removal continues when new uploads are disabled, so withdrawal can be honored.
      await this.submit("REMOVE", config.accountId);
      if (config.enabled) await this.submit("ADD", config.accountId);
      await this.prisma.googleCustomerMatchMember.deleteMany({ where: { accountId: config.accountId, state: "REMOVED" } });
    } catch { /* Keep durable queue state; a later tick retries. */ }
    finally { this.running = false; }
  }
  private async submit(kind: "ADD" | "REMOVE", accountId: string) {
    const candidates = await this.prisma.googleCustomerMatchMember.findMany({ where: { accountId, state: kind + "_QUEUED" },
      select: { id: true, audienceId: true }, orderBy: { createdAt: "asc" }, take: BATCH });
    if (!candidates.length) return;
    const audienceId = candidates[0].audienceId;
    const claimId = randomUUID();
    await this.prisma.googleCustomerMatchMember.updateMany({ where: { id: { in: candidates.filter(c => c.audienceId === audienceId).map(c => c.id) }, state: kind + "_QUEUED" },
      data: { state: kind + "_SUBMITTING", claimId } });
    let rows = await this.prisma.googleCustomerMatchMember.findMany({ where: { claimId, state: kind + "_SUBMITTING" } });
    if (kind === "ADD" && rows.length) {
      const customers = await this.prisma.customer.findMany({ where: { id: { in: rows.map(r => r.customerId) } }, select: customerFields });
      const hashes = new Map(customers.map(c => [c.id, customerMatchConsent(c)]));
      const invalid = rows.filter(r => hashes.get(r.customerId) !== r.emailHash).map(r => r.id);
      if (invalid.length) await this.prisma.googleCustomerMatchMember.deleteMany({ where: { id: { in: invalid }, claimId } });
      rows = rows.filter(r => !invalid.includes(r.id));
    }
    if (!rows.length) return;
    try {
      const response = await this.dm.call(`audienceMembers:${kind === "ADD" ? "ingest" : "remove"}`, "POST", {
        destinations: [this.dm.destination(accountId, audienceId)], audienceMembers: rows.map(r => customerMatchMember(r.emailHash)), encoding: "HEX",
        ...(kind === "ADD" ? { consent: { adUserData: "CONSENT_GRANTED", adPersonalization: "CONSENT_GRANTED" },
          termsOfService: { customerMatchTermsOfServiceStatus: "ACCEPTED" } } : {}),
      });
      if (!response.requestId) throw new Error("Missing request ID");
      await this.prisma.googleCustomerMatchMember.updateMany({ where: { claimId }, data: { state: kind + "_PROCESSING",
        requestId: String(response.requestId).slice(0, 200), message: response.fieldWarnings?.length ? "Google có cảnh báo trường dữ liệu." : null } });
    } catch (error) {
      const status = error instanceof HttpException ? (error.getResponse() as any)?.upstreamStatus : null;
      const known = [400, 401, 403, 404].includes(status);
      await this.prisma.googleCustomerMatchMember.updateMany({ where: { claimId }, data: { state: kind + (known ? "_FAILED" : "_UNKNOWN"),
        message: known ? `Google từ chối yêu cầu (HTTP ${status}).` : "Chưa xác định Google đã nhận yêu cầu hay chưa." } });
    }
  }
}
