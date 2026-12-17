import { BadRequestException, ConflictException, Injectable, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { Redis } from "ioredis";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { redisConnectionOptions } from "../queue/redis-connection.js";
import { ChatgptAdsService } from "./chatgpt-ads.service.js";
import { catalogRowsCsv, ChatgptCatalogService } from "./chatgpt-catalog.service.js";
import { catalogFeedId, catalogSyncProvider, isFilteredCatalog, openCatalogData, sealCatalogData } from "./chatgpt-catalog.js";
import { catalogSftpOperation, CatalogSftpError, parseCatalogSftpUri, type CatalogSftpAccess } from "./chatgpt-catalog-sftp.js";

type SyncConfig = {
  access: CatalogSftpAccess; enabled: boolean; fingerprint?: string;
  lastCheckAt?: string; lastSuccessAt?: string; lastDigest?: string; lastOffers?: number; error?: string;
  mode?: "replacement" | "availability"; knownRows?: string[][];
};
// Keep previously submitted items in the source as unavailable when they are removed
// from the selection. OpenAI only deletes omitted items in full replacement mode.
export function availabilityCatalogRows(previous: string[][], current: string[][]) {
  const known = new Map(previous.map((row) => [row[0], row]));
  const selected = new Set<string>();
  for (const row of current) {
    if (row.length !== 16 || !row[0] || selected.has(row[0])) throw new CatalogSftpError("Dữ liệu mã sản phẩm không hợp lệ.");
    selected.add(row[0]); known.set(row[0], row);
  }
  if (known.size > 20_000) throw new CatalogSftpError("Nguồn vượt giới hạn lưu lịch sử 20.000 mã. Hãy tạo nguồn riêng mới.");
  const knownRows = [...known.values()];
  const rows = knownRows.map((row) => {
    if (selected.has(row[0])) return row;
    const unavailable = [...row]; unavailable[7] = "out_of_stock"; unavailable[15] = "false"; return unavailable;
  });
  return { knownRows, rows };
}

function assertAvailabilityFeed(
  inspection: Awaited<ReturnType<ChatgptAdsService["inspectCatalogFeed"]>>, knownRows: string[][] | undefined,
) {
  const { settings, feed, itemIds, hasUploads } = inspection;
  if (settings.is_full_refresh !== false || feed.hosted_url_configured !== false || feed.is_shopify_managed === true || feed.sftp_configured !== true) {
    throw new CatalogSftpError("Nguồn phải dùng SFTP riêng, không bật thay toàn bộ danh mục hoặc liên kết nguồn khác.");
  }
  const known = new Set((knownRows || []).map((row) => row[0]));
  if (itemIds.some((id) => !known.has(id)) || (!knownRows?.length && hasUploads)) {
    throw new CatalogSftpError("Nguồn đã có dữ liệu hoặc lịch sử tải ngoài GEME. Hãy dùng nguồn SFTP mới dành riêng cho GEME.");
  }
}
const intervalMs = 15 * 60_000;
const refreshMs = 24 * 60 * 60_000;
const lockMs = 10 * 60_000;
const releaseLock = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('del',KEYS[1]) else return 0 end";
const renewLock = "if redis.call('get',KEYS[1])==ARGV[1] then return redis.call('pexpire',KEYS[1],ARGV[2]) else return 0 end";
export function catalogSyncDue(config: SyncConfig, now: number, selectionUpdatedAt?: number) {
  if (!config.enabled) return false;
  const checked = Date.parse(config.lastCheckAt || "") || 0;
  if (selectionUpdatedAt && selectionUpdatedAt > checked) return true;
  return now - checked >= (config.error ? 2 * 60_000 : intervalMs);
}

@Injectable()
export class ChatgptCatalogSyncService implements OnModuleInit, OnModuleDestroy {
  private readonly redis = process.env.REDIS_URL?.trim()
    ? new Redis({ ...redisConnectionOptions(), lazyConnect: true, connectTimeout: 5000, commandTimeout: 5000 }) : null;
  private readonly localLocks = new Set<string>();
  protected sftp = catalogSftpOperation;
  private timer?: NodeJS.Timeout;
  private ticking = false;
  constructor(private readonly prisma: PrismaService, private readonly catalog: ChatgptCatalogService, private readonly ads: ChatgptAdsService) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.tick(); }, 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); this.redis?.disconnect(); }
  private key(id: string) { return { provider_credentialKey: { provider: catalogSyncProvider, credentialKey: catalogFeedId(id) } }; }
  private async load(id: string) {
    const row = await this.prisma.adminIntegrationSecret.findUnique({ where: this.key(id) });
    return row ? openCatalogData<SyncConfig>(row.encryptedValue) : null;
  }
  private async store(id: string, config: SyncConfig) {
    const encryptedValue = sealCatalogData(config);
    await this.prisma.adminIntegrationSecret.upsert({ where: this.key(id), create: { provider: catalogSyncProvider, credentialKey: id, encryptedValue }, update: { encryptedValue } });
  }
  private view(config: SyncConfig | null) {
    if (!config) return { configured: false, enabled: false };
    let host = "";
    try { host = parseCatalogSftpUri(config.access.uri).host; } catch { /* Never expose connection details. */ }
    return { configured: true, enabled: config.enabled, mode: config.mode || "replacement", host, fingerprint: config.fingerprint || "",
      lastCheckAt: config.lastCheckAt || null, lastSuccessAt: config.lastSuccessAt || null,
      lastOffers: config.lastOffers ?? null, error: config.error || "" };
  }
  async status(id: string) {
    const config = await this.load(id);
    if (!config) return this.view(null);
    const [openaiUpload, openaiFeed] = await Promise.all([
      this.ads.catalogFeedUploadStatus(id).catch(() => ({ state: "unavailable" as const })),
      this.ads.catalogFeedProgress(id).catch(() => ({ state: "unavailable" as const })),
    ]);
    return { ...this.view(config), openaiUpload, openaiFeed };
  }
  async saveSelection(id: string, input: unknown) {
    // Serialize changes with uploads so an older selection cannot be sent after a save.
    return this.locked(id, () => this.catalog.save(id, input));
  }
  private async locked<T>(id: string, action: (assertLock: () => void) => Promise<T>): Promise<T> {
    const key = `geme:chatgpt-catalog-sync:${catalogFeedId(id)}`;
    if (!this.redis) {
      if (process.env.NODE_ENV === "production") throw new ServiceUnavailableException("Chưa cấu hình Redis cho đồng bộ an toàn.");
      if (this.localLocks.has(key)) throw new ConflictException("Nguồn đang được xử lý.");
      this.localLocks.add(key);
      try { return await action(() => {}); } finally { this.localLocks.delete(key); }
    }
    const token = randomUUID();
    let acquired: string | null;
    try { acquired = await this.redis.set(key, token, "PX", lockMs, "NX"); }
    catch { throw new ServiceUnavailableException("Không khóa được nguồn đồng bộ. Hãy thử lại."); }
    if (!acquired) throw new ConflictException("Nguồn đang được xử lý.");
    let lost = false;
    const heartbeat = setInterval(() => {
      void this.redis!.eval(renewLock, 1, key, token, lockMs).then((n) => { if (Number(n) !== 1) lost = true; }).catch(() => { lost = true; });
    }, 30_000);
    heartbeat.unref?.();
    try { return await action(() => { if (lost) throw new ConflictException("Đã mất khóa đồng bộ. Vui lòng thử lại."); }); }
    finally { clearInterval(heartbeat); await this.redis.eval(releaseLock, 1, key, token).catch(() => undefined); }
  }
  private async selection(id: string, allowEmpty = false) {
    const { selection } = await this.catalog.configuration(id);
    if (!isFilteredCatalog(selection) && !(allowEmpty && selection.mode === "selected")) throw new BadRequestException("Hãy lưu phạm vi theo loại, danh mục hoặc sản phẩm cụ thể trước khi bật đồng bộ.");
    return selection;
  }
  async setup(id: string, confirm: boolean, actor: AdminIdentity) {
    if (!confirm) throw new BadRequestException("Cần xác nhận thiết lập kết nối SFTP.");
    return this.locked(id, async () => {
      await this.selection(id);
      let config = await this.load(id);
      if (!config) {
        const result = await this.ads.createFeedSftpAccess(id, { authentication_method: "password" }, actor);
        if (!result.enabled || !result.connectionUri || !result.oneTimePassword) throw new ServiceUnavailableException("OpenAI chưa trả thông tin SFTP đầy đủ.");
        parseCatalogSftpUri(result.connectionUri);
        config = { access: { uri: result.connectionUri, password: result.oneTimePassword }, enabled: false };
        await this.store(id, config);
      }
      if (!config.fingerprint) {
        try { config.fingerprint = await this.sftp(config.access, "probe"); config.error = ""; }
        catch (e) { config.error = e instanceof CatalogSftpError ? e.message : "Không kiểm tra được máy chủ SFTP."; }
        await this.store(id, config);
      }
      return this.view(config);
    });
  }
  async enable(id: string, fingerprint: string, confirm: boolean, actor: AdminIdentity, mode: "replacement" | "availability" = "replacement") {
    if (!confirm) throw new BadRequestException("Cần xác nhận nguồn này dành riêng cho GEME và thay toàn bộ danh mục.");
    const result = await this.locked(id, async () => {
      await this.selection(id);
      const config = await this.load(id);
      if (!config?.fingerprint || fingerprint !== config.fingerprint) throw new BadRequestException("Dấu vân tay SFTP chưa được xác nhận.");
      await this.sftp({ ...config.access, fingerprint }, "verify");
      if (mode === "availability") {
        try { assertAvailabilityFeed(await this.ads.inspectCatalogFeed(id), config.knownRows); }
        catch (e) {
          if (e instanceof CatalogSftpError) throw new BadRequestException(e.message);
          throw e;
        }
      } else {
        if (config.knownRows?.length) throw new BadRequestException("Nguồn đã dùng chế độ khả dụng. Hãy tiếp tục chế độ này hoặc dùng nguồn mới.");
        let settings: Record<string, unknown>;
        try {
          settings = await this.ads.manage({ method: "PATCH", path: `feeds/${id}/settings`, body: { is_full_refresh: true } }, actor) as Record<string, unknown>;
        } catch (e) {
          const response = e && typeof e === "object" && "getResponse" in e ? (e as any).getResponse() : null;
          if (response?.providerStatus === 403) throw new BadRequestException("OpenAI chưa cho phép thay toàn bộ danh mục. Hãy chọn chế độ đánh dấu không khả dụng hoặc liên hệ OpenAI.");
          throw e;
        }
        if (settings.is_full_refresh !== true) throw new ServiceUnavailableException("OpenAI chưa bật thay thế toàn bộ danh mục cho nguồn này.");
      }
      config.mode = mode;
      config.access.fingerprint = fingerprint; config.enabled = true; config.error = ""; config.lastCheckAt = undefined;
      await this.store(id, config);
      return this.view(config);
    });
    void this.sync(id).catch(() => undefined);
    return result;
  }
  async disable(id: string) {
    return this.locked(id, async () => {
      const config = await this.load(id);
      if (!config) return this.view(null);
      config.enabled = false; await this.store(id, config); return this.view(config);
    });
  }
  async recheck(id: string) {
    return this.locked(id, async () => {
      const config = await this.load(id);
      if (!config || config.enabled) throw new BadRequestException("Hãy dừng đồng bộ trước khi kiểm tra lại máy chủ.");
      const fingerprint = await this.sftp(config.access, "probe");
      config.fingerprint = fingerprint; delete config.access.fingerprint; config.error = "";
      await this.store(id, config); return this.view(config);
    });
  }
  async sync(id: string) {
    return this.locked(id, async (assertLock) => {
      const config = await this.load(id);
      if (!config?.enabled) throw new BadRequestException("Nguồn chưa bật tự đồng bộ.");
      config.lastCheckAt = new Date().toISOString(); config.error = "";
      try {
        const selection = await this.selection(id, config.mode === "availability" && Boolean(config.knownRows?.length));
        const exported = await this.catalog.export(selection);
        if (!exported.offers && !(config.mode === "availability" && config.knownRows?.length)) throw new CatalogSftpError("Không gửi nguồn rỗng để tránh xóa toàn bộ sản phẩm trên OpenAI.");
        let csv = exported.csv;
        let knownRows: string[][] | undefined;
        if (config.mode === "availability") {
          const merged = availabilityCatalogRows(config.knownRows || [], exported.rows);
          knownRows = merged.knownRows; csv = catalogRowsCsv(merged.rows);
        }
        const digest = createHash("sha256").update(csv).digest("hex");
        const lastSuccess = Date.parse(config.lastSuccessAt || "") || 0;
        // Re-send daily even when unchanged to keep the full feed current.
        if (digest !== config.lastDigest || Date.now() - lastSuccess >= refreshMs) {
          assertLock();
          if (config.mode === "availability") {
            assertAvailabilityFeed(await this.ads.inspectCatalogFeed(id), config.knownRows);
          } else {
            const settings = await this.ads.catalogFeedSettings(id);
            if (settings.is_full_refresh !== true) throw new CatalogSftpError("Nguồn OpenAI đã tắt chế độ thay toàn bộ danh mục. Hãy kiểm tra cài đặt trước khi gửi.");
          }
          const latest = await this.selection(id, config.mode === "availability" && Boolean(config.knownRows?.length));
          if (JSON.stringify(latest) !== JSON.stringify(selection)) throw new CatalogSftpError("Phạm vi vừa thay đổi. GEME sẽ thử lại với lựa chọn mới.");
          // Persist the union before upload so retries can mark even partially
          // submitted items unavailable after a selection change.
          if (knownRows) { config.knownRows = knownRows; await this.store(id, config); }
          await this.sftp(config.access, "upload", csv);
          config.lastDigest = digest; config.lastSuccessAt = new Date().toISOString(); config.lastOffers = exported.offers;
        }
      } catch (e) {
        config.error = e instanceof CatalogSftpError || e instanceof BadRequestException ? e.message : "Không đồng bộ được nguồn. Kiểm tra kết nối và phạm vi sản phẩm.";
        await this.store(id, config);
        throw new ServiceUnavailableException(config.error);
      }
      await this.store(id, config);
      return this.view(config);
    });
  }
  requestSync(id: string) { void this.load(id).then((config) => config?.enabled ? this.sync(id) : undefined).catch(() => undefined); }
  private async tick() {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const rows = await this.prisma.adminIntegrationSecret.findMany({ where: { provider: catalogSyncProvider } });
      for (const row of rows) {
        let config: SyncConfig;
        try { config = openCatalogData<SyncConfig>(row.encryptedValue); } catch { continue; }
        if (!config.enabled) continue;
        const selection = await this.prisma.adminIntegrationSecret.findUnique({ where: {
          provider_credentialKey: { provider: "openai_ads_catalog", credentialKey: row.credentialKey },
        }, select: { updatedAt: true } });
        if (catalogSyncDue(config, Date.now(), selection?.updatedAt.getTime())) {
          await this.sync(row.credentialKey).catch(() => undefined);
        }
      }
    } catch { /* A later tick retries after transient database/Redis failures. */ }
    finally { this.ticking = false; }
  }
}
