import { BadGatewayException, BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { AdminPermissionService } from "../admin-auth/admin-permissions.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { conversionAutomationConfig, type PaidConversion } from "./chatgpt-conversion-rules.js";
import { agentInsightsError } from "./chatgpt-agent-insights-error.js";

const ADS_API = "https://api.ads.openai.com/v1/";
const CAPI_API = "https://bzr.openai.com/v1/events";
const safeId = "[A-Za-z0-9._~-]+";
const capiDataTypes: Record<string, string> = {
  app_installed: "customer_action", app_opened: "customer_action", appointment_scheduled: "customer_action",
  checkout_started: "contents", contents_viewed: "contents", items_added: "contents", order_created: "contents", page_viewed: "contents",
  lead_created: "customer_action", registration_completed: "customer_action", subscription_created: "plan_enrollment", trial_started: "plan_enrollment", custom: "custom",
};
const capiActionSources = new Set(["web", "mobile_app", "offline", "physical_store", "phone_call", "email", "other"]);
const capiStandardEvents = new Set(Object.keys(capiDataTypes).filter((eventName) => eventName !== "custom"));
const readRoutes = [
  /^ad_account$/,
  /^ad_account\/(?:insights|agent_insights|hotel_insights|hotel_insights\/timeseries|spend_limit_windows)$/,
  /^campaigns$/,
  new RegExp(`^campaigns/${safeId}$`), new RegExp(`^campaigns/${safeId}/insights$`),
  /^ad_groups$/,
  new RegExp(`^ad_groups/${safeId}$`), new RegExp(`^ad_groups/${safeId}/insights$`),
  /^ads$/,
  new RegExp(`^ads/${safeId}$`), new RegExp(`^ads/${safeId}/(?:insights|landing_page_crawl)$`),
  /^feeds$/, /^feeds\/uploads$/, new RegExp(`^feeds/${safeId}/(?:settings|sftp_access)$`),
  /^geo_lookup\/search$/,
  /^conversions\/(?:pixels|event_settings|events)$/,
  new RegExp(`^conversions/pixels/${safeId}$`),
  /^custom_audiences$/, new RegExp(`^custom_audiences/${safeId}$`), new RegExp(`^custom_audiences/${safeId}/operations$`),
  new RegExp(`^custom_audiences/${safeId}/operations/${safeId}$`),
  new RegExp(`^bulk_mutation_jobs/${safeId}(?:/operations)?$`),
  /^audit_logs$/,
];
const readPostRoutes = [
  /^conversions\/insights$/,
  new RegExp(`^feeds/${safeId}/(?:products|items)/query$`),
  new RegExp(`^ads/${safeId}/preview$`),
];
const writeRoutes = [
  /^ad_account\/brand$/, /^ad_account\/(?:activate|pause|daily_spend_limit|daily_spend_limit\/delete|spend_limit_windows)$/,
  new RegExp(`^ad_account/spend_limit_windows(?:/${safeId}(?:/delete)?)?$`),
  /^campaigns$/, new RegExp(`^campaigns/${safeId}(?:/(?:activate|pause|archive))?$`),
  /^ad_groups$/, new RegExp(`^ad_groups/${safeId}(?:/(?:activate|pause|archive))?$`),
  /^ads$/, new RegExp(`^ads/${safeId}(?:/(?:activate|pause|archive))?$`),
  /^feeds$/, new RegExp(`^feeds/${safeId}/(?:archive|settings|sftp_access|sftp_access/(?:activate|pause)|products)$`),
  /^conversions\/(?:api_keys|event_settings|pixels)$/,
  new RegExp(`^conversions/pixels/${safeId}$`),
  /^custom_audiences$/, /^custom_audiences\/merge$/,
  new RegExp(`^custom_audiences/${safeId}(?:/(?:archive|add|remove|replace))?$`),
  new RegExp(`^custom_audiences/${safeId}/operations/${safeId}/(?:cancel|resume)$`),
  /^bulk_mutation_jobs$/,
];

type AdsCommand = { method?: unknown; path?: unknown; query?: unknown; body?: unknown; idempotencyKey?: unknown };

@Injectable()
export class ChatgptAdsService {
  constructor(private readonly permissions: AdminPermissionService, private readonly prisma: PrismaService) {}

  async status() {
    const apiKeyConfigured = Boolean(process.env.OPENAI_ADS_API_KEY?.trim());
    const encryptionKeyConfigured = Boolean(this.encryptionKey(false));
    const response: Record<string, unknown> = {
      configured: apiKeyConfigured,
      state: apiKeyConfigured ? "checking" : "needs_configuration",
      dashboardUrl: "https://ads.openai.com/",
      apiKeyConfigured,
      credentialEncryptionConfigured: encryptionKeyConfigured,
      account: null,
      error: null,
      conversionAutomation: { configured: Boolean(conversionAutomationConfig()), enabled: process.env.OPENAI_ADS_AUTOMATION_ENABLED === "true" },
      capabilities: {
        reporting: apiKeyConfigured,
        campaigns: apiKeyConfigured,
        productFeeds: apiKeyConfigured,
        conversions: apiKeyConfigured,
        customAudiences: apiKeyConfigured,
        auditLogs: apiKeyConfigured,
      },
    };
    if (!apiKeyConfigured) return response;
    try {
      const account = await this.call("GET", "ad_account");
      response.state = "connected";
      response.account = this.publicAccount(account);
      const accountId = this.stringField(account, "id");
      response.capiKeyStored = accountId ? Boolean(await this.prisma.adminIntegrationSecret.findUnique({ where: { provider_credentialKey: { provider: "openai_ads_capi", credentialKey: accountId } }, select: { id: true } })) : false;
      if (conversionAutomationConfig()) {
        try {
          const [pending, stopped, sent, recent] = await Promise.all([
            this.prisma.chatgptConversionDelivery.count({ where: { sentAt: null, stoppedAt: null } }),
            this.prisma.chatgptConversionDelivery.count({ where: { stoppedAt: { not: null } } }),
            this.prisma.chatgptConversionDelivery.count({ where: { sentAt: { not: null } } }),
            this.prisma.chatgptConversionDelivery.findMany({ take: 20, orderBy: { nextAttemptAt: "desc" }, select: { orderId: true, attempts: true, nextAttemptAt: true, sentAt: true, stoppedAt: true, lastError: true } }),
          ]);
          response.conversionAutomation = { configured: Boolean(response.capiKeyStored), enabled: true, pending, stopped, sent, recent, ...(!response.capiKeyStored ? { error: "Chưa lưu khóa Conversions API cho tài khoản này." } : {}) };
        } catch { response.conversionAutomation = { configured: false, enabled: true, error: "Chưa đọc được lịch sử gửi chuyển đổi. Kiểm tra migration cơ sở dữ liệu." }; }
      }
    } catch (error) {
      response.state = "connection_error";
      response.error = this.errorMessage(error);
    }
    return response;
  }

  async read(command: AdsCommand, actor: AdminIdentity) {
    const { method, path, query, body } = this.parseCommand(command);
    const allowed = method === "GET" ? readRoutes.some((route) => route.test(path)) : method === "POST" && readPostRoutes.some((route) => route.test(path));
    if (!allowed) throw new BadRequestException("Thao tác xem dữ liệu không nằm trong danh sách ChatGPT Ads được hỗ trợ.");
    await this.permissions.assertPermissions(actor, ["marketing.read"]);
    if (/^custom_audiences(?:\/|$)|^feeds\/[^/]+\/sftp_access$/.test(path)) {
      await this.permissions.assertPermissions(actor, ["chatgptAds.sensitive.manage"]);
    }
    const result = await this.call(method, path, query, body);
    // The event stream can contain customer identifiers inside a JSON string.
    // Expose diagnostic metadata only to marketing readers.
    if (path === "conversions/events" && result && typeof result === "object") {
      const page = result as Record<string, unknown>;
      const allowed = ["action_source", "api_channel", "custom_event_name", "data_source_id", "event_timestamp_ms", "event_type", "received_at_ms", "test_session_id"];
      return { data: Array.isArray(page.data) ? page.data.map((event) => {
        if (!event || typeof event !== "object") return {};
        return Object.fromEntries(allowed.filter((key) => key in event).map((key) => [key, (event as Record<string, unknown>)[key]]));
      }) : [] };
    }
    return this.sanitizeProviderData(result);
  }

  async manage(command: AdsCommand, actor: AdminIdentity) {
    const { method, path, query, body } = this.parseCommand(command);
    if (!["POST", "PATCH"].includes(method) || !writeRoutes.some((route) => route.test(path)) || path === "conversions/api_keys") {
      throw new BadRequestException("Thao tác này không nằm trong danh sách thay đổi ChatGPT Ads được hỗ trợ.");
    }
    await this.permissions.assertPermissions(actor, [this.permissionFor(path, method)]);
    if (/^conversions\/pixels\/[^/]+$/.test(path)) {
      if (method !== "POST" || !body || typeof body !== "object" || Array.isArray(body)
        || Object.keys(body).length !== 1
        || typeof (body as Record<string, unknown>).automatic_advanced_matching_enabled !== "boolean") {
        throw new BadRequestException("Cài đặt nguồn cần lựa chọn bật hoặc tắt đối sánh nâng cao.");
      }
    }
    if (path === "bulk_mutation_jobs") this.validateBulkMutationBody(body);
    return this.sanitizeProviderData(await this.call(method, path, query, body, this.stringField(command, "idempotencyKey")));
  }

  async uploadCreative(file: AdsFile | undefined, imageUrl: string | undefined, actor: AdminIdentity) {
    await this.permissions.assertPermissions(actor, ["chatgptAds.manage"]);
    if (file) {
      this.assertImage(file);
      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname);
      return this.callMultipart("upload", form);
    }
    const normalized = typeof imageUrl === "string" ? imageUrl.trim() : "";
    if (!/^https:\/\//i.test(normalized) || normalized.length > 2048) throw new BadRequestException("Hãy nhập đường dẫn ảnh HTTPS công khai.");
    return this.call("POST", "upload", {}, { image_url: normalized });
  }

  async uploadAudience(file: AdsFile | undefined, actor: AdminIdentity) {
    await this.permissions.assertPermissions(actor, ["chatgptAds.sensitive.manage"]);
    if (!file) throw new BadRequestException("Hãy chọn tệp danh sách khách hàng.");
    if (file.size > 20 * 1024 * 1024) throw new BadRequestException("Tệp tối đa 20 MB khi tải từ GEME.");
    if (!/\.(csv|txt)$/i.test(file.originalname) || !["text/csv", "text/plain", "application/vnd.ms-excel", "application/octet-stream"].includes(file.mimetype)) throw new BadRequestException("Chỉ hỗ trợ tệp CSV hoặc TXT.");
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimetype === "application/octet-stream" ? "text/csv" : file.mimetype }), file.originalname);
    form.set("purpose", "custom_audience");
    return this.callMultipart("uploads", form);
  }

  async uploadAccountIcon(file: AdsFile | undefined, actor: AdminIdentity) {
    await this.permissions.assertPermissions(actor, ["chatgptAds.manage"]);
    if (!file) throw new BadRequestException("Hãy chọn ảnh biểu tượng thương hiệu.");
    this.assertImage(file);
    const form = new FormData();
    form.set("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimetype }), file.originalname);
    form.set("purpose", "account_favicon");
    return this.callMultipart("upload", form);
  }

  async createFeedSftpAccess(feedIdValue: unknown, input: unknown, actor: AdminIdentity) {
    await this.permissions.assertPermissions(actor, ["chatgptAds.sensitive.manage"]);
    const feedId = typeof feedIdValue === "string" ? feedIdValue.trim() : "";
    if (!new RegExp(`^${safeId}$`).test(feedId)) throw new BadRequestException("Mã nguồn sản phẩm không hợp lệ.");
    const payload = input && typeof input === "object" ? input as Record<string, unknown> : {};
    const authenticationMethod = payload.authentication_method === "ssh_key" ? "ssh_key" : payload.authentication_method === "password" ? "password" : "";
    if (!authenticationMethod) throw new BadRequestException("Chọn xác thực bằng mật khẩu hoặc khóa SSH.");
    const sshPublicKey = typeof payload.ssh_public_key === "string" ? payload.ssh_public_key.trim() : "";
    if (authenticationMethod === "ssh_key" && (!sshPublicKey.startsWith("ssh-") || sshPublicKey.length > 16_000)) throw new BadRequestException("Nhập khóa công khai SSH hợp lệ. Không gửi khóa riêng tư.");
    const result = await this.call("POST", `feeds/${encodeURIComponent(feedId)}/sftp_access`, {}, { authentication_method: authenticationMethod, ...(authenticationMethod === "ssh_key" ? { ssh_public_key: sshPublicKey } : {}) }) as Record<string, unknown>;
    // OpenAI returns a generated password once. Return it only to the authorized caller;
    // never persist it, include it in a log, or return it from a later GET.
    return {
      authenticationMethod,
      connectionUri: typeof result.connection_uri === "string" ? result.connection_uri : "",
      enabled: result.enabled === true,
      ...(typeof result.password === "string" ? { oneTimePassword: result.password } : {}),
    };
  }

  async catalogFeedSettings(feedId: string) {
    if (!new RegExp(`^${safeId}$`).test(feedId)) throw new BadRequestException("Mã nguồn sản phẩm không hợp lệ.");
    return this.call("GET", `feeds/${feedId}/settings`) as Promise<Record<string, unknown>>;
  }

  async catalogFeedUploadStatus(feedId: string) {
    if (!new RegExp(`^${safeId}$`).test(feedId)) throw new BadRequestException("Mã nguồn sản phẩm không hợp lệ.");
    const result = await this.call("GET", "feeds/uploads", { feed_id: feedId, limit: "1" }) as Record<string, any>;
    if (!Array.isArray(result.uploads)) return { state: "unavailable" as const };
    const upload = result.uploads.find((entry: any) => entry.feed_id === feedId);
    if (!upload) return { state: "not_found" as const };
    const count = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
    const date = (v: unknown) => typeof v === "string" && Number.isFinite(Date.parse(v)) ? v : null;
    const statuses = ["scanning", "received", "processing", "completed", "completed_with_errors", "skipped", "failed"];
    const diagnostics = Array.isArray(upload.diagnostics) ? upload.diagnostics.slice(0, 20).map((entry: any) => ({
      code: typeof entry?.code === "string" ? entry.code.slice(0, 100) : "unknown",
      field: typeof entry?.field === "string" ? entry.field.slice(0, 100) : null,
      rows: count(entry?.rows_affected),
    })) : [];
    return {
      state: "found" as const, status: statuses.includes(upload.status) ? upload.status as string : "unknown",
      accepted: count(upload.rows_accepted), rejected: count(upload.rows_rejected), eligible: count(upload.rows_ads_eligible),
      uploadedAt: date(upload.uploaded_at), completedAt: date(upload.completed_at), diagnostics,
    };
  }

  async queryCatalogPage(feedId: string, after?: string) {
    if (!new RegExp(`^${safeId}$`).test(feedId)) throw new BadRequestException("Mã nguồn sản phẩm không hợp lệ.");
    return await this.call("POST", `feeds/${feedId}/products/query`, {}, { limit: 500, ...(after ? { after } : {}) }) as Record<string, any>;
  }

  private async findCatalogFeed(feedId: string) {
    if (!new RegExp(`^${safeId}$`).test(feedId)) throw new BadRequestException("Mã nguồn sản phẩm không hợp lệ.");
    let feed: Record<string, unknown> | undefined;
    let after = "";
    const cursors = new Set<string>();
    do {
      const page = await this.call("GET", "feeds", { "include[]": ["item_count", "product_count"], limit: "500", ...(after ? { after } : {}) }) as Record<string, any>;
      feed = Array.isArray(page.data) ? page.data.find((row: any) => row.feed_id === feedId) : undefined;
      if (feed || page.has_more !== true) break;
      after = typeof page.last_id === "string" ? page.last_id : "";
      if (!after || cursors.has(after)) throw new ServiceUnavailableException("Không kiểm tra được danh sách nguồn OpenAI.");
      cursors.add(after);
    } while (cursors.size < 100);
    if (!feed) throw new BadRequestException("Không tìm thấy nguồn sản phẩm trong tài khoản OpenAI.");
    return feed;
  }

  async catalogFeedProgress(feedId: string) {
    const feed = await this.findCatalogFeed(feedId);
    const count = (v: unknown) => typeof v === "number" && Number.isFinite(v) ? v : null;
    return { state: "found" as const, items: count(feed.item_count), products: count(feed.product_count), ready: count(feed.ready_count) };
  }

  async inspectCatalogFeed(feedId: string) {
    const settings = await this.catalogFeedSettings(feedId);
    const feed = await this.findCatalogFeed(feedId);
    const itemIds: string[] = []; let after = ""; const cursors = new Set<string>();
    do {
      const page = await this.call("POST", `feeds/${feedId}/products/query`, {}, { filters: [], limit: 500, ...(after ? { after } : {}) }) as Record<string, any>;
      if (!Array.isArray(page.data)) throw new ServiceUnavailableException("Không đọc được sản phẩm của nguồn OpenAI.");
      for (const row of page.data) {
        const id = typeof row.item_id === "string" && row.item_id ? row.item_id : row.product_id;
        if (typeof id !== "string" || !id) throw new ServiceUnavailableException("Nguồn OpenAI có sản phẩm thiếu mã.");
        itemIds.push(id);
      }
      if (page.has_more !== true) break;
      after = typeof page.last_id === "string" ? page.last_id : "";
      if (!after || cursors.has(after) || cursors.size >= 100) throw new ServiceUnavailableException("Không đọc hết sản phẩm của nguồn OpenAI.");
      cursors.add(after);
    } while (true);
    const uploads = await this.call("GET", "feeds/uploads", { feed_id: feedId, limit: "1" }) as Record<string, any>;
    if (!Array.isArray(uploads.uploads)) throw new ServiceUnavailableException("Không kiểm tra được lịch sử tải nguồn OpenAI.");
    return { settings, feed, itemIds, hasUploads: uploads.uploads.length > 0 || uploads.has_more === true };
  }

  async createCapiKey(nameValue: unknown, actor: AdminIdentity) {
    await this.permissions.assertPermissions(actor, ["chatgptAds.sensitive.manage"]);
    const name = typeof nameValue === "string" ? nameValue.trim() : "";
    if (name.length < 3 || name.length > 100) throw new BadRequestException("Tên khóa phải từ 3 đến 100 ký tự.");
    // Validate local secret storage before creating a one-time key at OpenAI.
    this.encryptionKey();
    const account = await this.call("GET", "ad_account");
    const accountId = this.stringField(account, "id");
    if (!accountId) throw new BadGatewayException("ChatGPT Ads chưa trả mã tài khoản để lưu khóa chuyển đổi an toàn.");
    const existing = await this.prisma.adminIntegrationSecret.findUnique({ where: { provider_credentialKey: { provider: "openai_ads_capi", credentialKey: accountId } }, select: { id: true } });
    if (existing) throw new ConflictException("GEME đã có khóa Conversions API lưu an toàn. Để tạo khóa thay thế, hãy thu hồi khóa cũ trong Ads Manager trước.");
    const keyResponse = await this.call("POST", "conversions/api_keys", {}, { name }) as Record<string, unknown>;
    const apiKey = typeof keyResponse.api_key === "string" ? keyResponse.api_key : "";
    if (!apiKey) throw new BadGatewayException("OpenAI không trả khóa Conversions API hợp lệ.");
    const encryptedValue = this.encrypt(apiKey);
    await this.prisma.adminIntegrationSecret.create({ data: { provider: "openai_ads_capi", credentialKey: accountId, encryptedValue } });
    return { created: true, name: typeof keyResponse.name === "string" ? keyResponse.name : name, storedOnServer: true, credentialSuffix: apiKey.slice(-4) };
  }

  async sendCapiEvents(input: unknown, actor: AdminIdentity) {
    await this.permissions.assertPermissions(actor, ["chatgptAds.sensitive.manage"]);
    const payload = input && typeof input === "object" ? input as Record<string, unknown> : {};
    const pixelId = typeof payload.pixelId === "string" ? payload.pixelId.trim() : "";
    const validateOnly = payload.validateOnly !== false;
    const events = Array.isArray(payload.events) ? payload.events : [];
    if (!/^[A-Za-z0-9._~-]{1,200}$/.test(pixelId)) throw new BadRequestException("Mã Pixel không hợp lệ.");
    if (!events.length || events.length > 1000 || events.some((event) => {
      if (!event || typeof event !== "object" || Array.isArray(event)) return true;
      const row = event as Record<string, unknown>;
      const data = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? row.data as Record<string, unknown> : null;
      const eventType = typeof row.type === "string" ? row.type : "";
      const actionSource = typeof row.action_source === "string" ? row.action_source : "";
      const timestamp = Number(row.timestamp_ms);
      const expectedDataType = capiDataTypes[eventType];
      const customName = typeof row.custom_event_name === "string" ? row.custom_event_name : "";
      const amount = data?.amount;
      const amountHasCurrency = amount === undefined || amount === null || (Number.isSafeInteger(amount) && Number(amount) >= 0 && typeof data?.currency === "string" && /^[A-Z]{3}$/.test(data.currency));
      let validWebUrl = actionSource !== "web";
      if (actionSource === "web" && typeof row.source_url === "string") {
        try { const url = new URL(row.source_url); validWebUrl = url.protocol === "https:" && Boolean(url.hostname); } catch { validWebUrl = false; }
      }
      const validCustomName = eventType !== "custom" || (/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9])?$/.test(customName) && !capiStandardEvents.has(customName.toLowerCase()));
      return typeof row.id !== "string" || !row.id.trim() || row.id.length > 200 || !expectedDataType || !capiActionSources.has(actionSource)
        || !Number.isSafeInteger(timestamp) || timestamp < Date.now() - 7 * 24 * 60 * 60 * 1000 || timestamp > Date.now() + 10 * 60 * 1000
        || !validWebUrl || ((eventType === "app_installed" || eventType === "app_opened") && actionSource !== "mobile_app")
        || !validCustomName || !data || data.type !== expectedDataType || !amountHasCurrency;
    })) throw new BadRequestException("Sự kiện chưa đúng cấu trúc OpenAI: kiểm tra tên sự kiện, nguồn, URL HTTPS, ngày giờ trong 7 ngày gần nhất và giá trị/tiền tệ.");
    if (!validateOnly && payload.confirmSend !== true) throw new ForbiddenException("Cần xác nhận gửi sự kiện thật.");
    return this.deliverCapi(pixelId, events, validateOnly);
  }

  async sendPaidConversion(conversion: PaidConversion) {
    const config = conversionAutomationConfig();
    if (!config) throw new ServiceUnavailableException("Chưa bật tự động gửi chuyển đổi.");
    const event = {
      id: `geme_order_${conversion.orderId}`, type: "order_created", timestamp_ms: conversion.paidAt.getTime(),
      action_source: "web", source_url: config.sourceUrl,
      ...(conversion.oppref ? { oppref: conversion.oppref } : {}),
      data: { type: "contents", amount: conversion.amount, currency: "VND" },
    };
    return this.deliverCapi(config.pixelId, [event], false);
  }

  private async deliverCapi(pixelId: string, events: unknown[], validateOnly: boolean) {
    const account = await this.call("GET", "ad_account");
    const accountId = this.stringField(account, "id");
    if (!accountId) throw new ServiceUnavailableException("Chưa xác định được tài khoản ChatGPT Ads.");
    const stored = await this.prisma.adminIntegrationSecret.findUnique({ where: { provider_credentialKey: { provider: "openai_ads_capi", credentialKey: accountId } } });
    if (!stored) throw new ServiceUnavailableException("Chưa tạo và lưu an toàn khóa Conversions API cho tài khoản này.");
    const capiKey = this.decrypt(stored.encryptedValue);
    const response = await fetch(`${CAPI_API}?pid=${encodeURIComponent(pixelId)}`, {
      method: "POST", headers: { authorization: `Bearer ${capiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ validate_only: validateOnly, integration_source: "geme_admin", events }),
      signal: AbortSignal.timeout(25_000), cache: "no-store",
    }).catch(() => { throw new BadGatewayException("OpenAI Conversions API không phản hồi."); });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new BadGatewayException({ code: "CHATGPT_CAPI_PROVIDER_ERROR", providerStatus: response.status, message: this.providerMessage(result, response.status) });
    return { validateOnly, result };
  }

  private parseCommand(command: AdsCommand) {
    const method = typeof command?.method === "string" ? command.method.toUpperCase() : "";
    const path = typeof command?.path === "string" ? command.path.trim().replace(/^\/+|\/+$/g, "") : "";
    if (!/^(GET|POST|PATCH)$/.test(method) || !path || path.length > 500 || path.includes("..") || path.includes("?") || path.includes("#") || path.includes("%") || path.includes("\\")) {
      throw new BadRequestException("Yêu cầu ChatGPT Ads không hợp lệ.");
    }
    const query = this.queryParams(command.query);
    const idempotencyKey = typeof command?.idempotencyKey === "string" ? command.idempotencyKey.trim() : "";
    if (idempotencyKey && (idempotencyKey.length > 255 || !/^.*\S.*$/.test(idempotencyKey))) throw new BadRequestException("Mã chống gửi trùng không hợp lệ.");
    return { method, path, query, body: command.body, idempotencyKey };
  }

  private validateBulkMutationBody(value: unknown) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("Thông tin cập nhật hàng loạt không hợp lệ.");
    const body = value as Record<string, unknown>;
    const operations = body.operations;
    if (!Array.isArray(operations) || operations.length < 1 || operations.length > 1000) throw new BadRequestException("Cập nhật hàng loạt cần từ 1 đến 1.000 thao tác.");
    if (body.validate_only !== undefined && typeof body.validate_only !== "boolean") throw new BadRequestException("Chế độ kiểm tra dữ liệu chưa hợp lệ.");
    if (body.partial_failure !== undefined && typeof body.partial_failure !== "boolean") throw new BadRequestException("Tùy chọn tiếp tục khi một mục lỗi chưa hợp lệ.");
    const operationIds = new Set<string>();
    const createKeys = new Set<string>();
    const updateTargets = new Set<string>();
    const types = new Set(["campaign.create", "campaign.update", "ad_group.create", "ad_group.update", "ad.create", "ad.update"]);
    for (const raw of operations) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BadRequestException("Một mục cập nhật hàng loạt không đúng cấu trúc.");
      const operation = raw as Record<string, unknown>;
      const operationId = typeof operation.operation_id === "string" ? operation.operation_id.trim() : "";
      const type = typeof operation.type === "string" ? operation.type : "";
      const input = operation.input;
      if (!operationId || operationId.length > 255 || operationIds.has(operationId) || !types.has(type) || !input || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Mỗi thao tác cần mã riêng, loại thao tác được hỗ trợ và nội dung hợp lệ.");
      operationIds.add(operationId);
      if (type.endsWith(".create")) {
        const key = typeof operation.idempotency_key === "string" ? operation.idempotency_key.trim() : "";
        if (!key || key.length > 255 || createKeys.has(key)) throw new BadRequestException("Mỗi mục tạo mới cần một mã chống trùng riêng.");
        createKeys.add(key);
      } else {
        const target = typeof operation.target_resource_id === "string" ? operation.target_resource_id.trim() : "";
        const targetKey = `${type.split(".")[0]}:${target}`;
        if (!target || target.length > 255 || updateTargets.has(targetKey) || Object.keys(input as Record<string, unknown>).length === 0) throw new BadRequestException("Mỗi mục cập nhật cần một mã tài nguyên hiện có và ít nhất một thay đổi; không lặp cùng tài nguyên.");
        updateTargets.add(targetKey);
      }
    }
  }

  private queryParams(value: unknown) {
    if (value == null) return {} as Record<string, string | string[]>;
    if (typeof value !== "object" || Array.isArray(value)) throw new BadRequestException("Bộ lọc yêu cầu không hợp lệ.");
    const output: Record<string, string | string[]> = {};
    for (const [key, raw] of Object.entries(value)) {
      if (!/^[A-Za-z0-9_\[\].-]{1,80}$/.test(key)) throw new BadRequestException("Tên bộ lọc yêu cầu không hợp lệ.");
      const encode = (item: unknown) => typeof item === "string" ? item : typeof item === "number" || typeof item === "boolean" ? String(item) : JSON.stringify(item);
      if (Array.isArray(raw)) output[key] = raw.map(encode);
      else if (raw == null) continue;
      else output[key] = encode(raw);
    }
    return output;
  }

  private permissionFor(path: string, method: string) {
    if (method !== "GET" && path === "conversions/pixels") return "chatgptAds.sensitive.manage";
    if (method !== "GET" && /^conversions\/pixels\/[^/]+$/.test(path)) return "chatgptAds.sensitive.manage";
    if (/^(?:custom_audiences|uploads)(?:\/|$)/.test(path) || path === "conversions/api_keys" || /^feeds\/.+\/sftp_access(?:\/|$)/.test(path)) return "chatgptAds.sensitive.manage";
    if (/^ad_account\/(?:activate|pause|daily_spend_limit|daily_spend_limit\/delete|spend_limit_windows)(?:\/|$)/.test(path)) return method === "GET" ? "marketing.read" : "chatgptAds.billing.manage";
    return method === "GET" ? "marketing.read" : "chatgptAds.manage";
  }

  private async call(method: string, path: string, query: Record<string, string | string[]> = {}, body?: unknown, idempotencyKey = ""): Promise<unknown> {
    const apiKey = process.env.OPENAI_ADS_API_KEY?.trim();
    if (!apiKey) throw new ServiceUnavailableException({ code: "CHATGPT_ADS_NOT_CONFIGURED", message: "Máy chủ chưa có khóa kết nối ChatGPT Ads." });
    const url = new URL(path, ADS_API);
    for (const [key, raw] of Object.entries(query)) for (const value of Array.isArray(raw) ? raw : [raw]) url.searchParams.append(key, value);
    let response: Response;
    try {
      response = await fetch(url, { method, headers: { authorization: `Bearer ${apiKey}`, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }), ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(25_000), cache: "no-store" });
    } catch {
      throw new BadGatewayException({ code: "CHATGPT_ADS_UNAVAILABLE", message: "Không kết nối được ChatGPT Ads. Kiểm tra mạng máy chủ rồi thử lại." });
    }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      const providerMessage = this.providerMessage(result, response.status);
      throw new BadGatewayException({
        code: "CHATGPT_ADS_PROVIDER_ERROR", providerStatus: response.status, providerCode: this.providerCode(result),
        message: path === "ad_account/agent_insights" ? agentInsightsError(response.status, providerMessage) : providerMessage,
      });
    }
    return result;
  }

  private async callMultipart(path: "upload" | "uploads", form: FormData) {
    const apiKey = process.env.OPENAI_ADS_API_KEY?.trim();
    if (!apiKey) throw new ServiceUnavailableException({ code: "CHATGPT_ADS_NOT_CONFIGURED", message: "Máy chủ chưa có khóa kết nối ChatGPT Ads." });
    let response: Response;
    try { response = await fetch(new URL(path, ADS_API), { method: "POST", headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" }, body: form, signal: AbortSignal.timeout(60_000), cache: "no-store" }); }
    catch { throw new BadGatewayException({ code: "CHATGPT_ADS_UNAVAILABLE", message: "Không tải được tệp lên ChatGPT Ads. Kiểm tra mạng máy chủ rồi thử lại." }); }
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new BadGatewayException({ code: "CHATGPT_ADS_PROVIDER_ERROR", providerStatus: response.status, providerCode: this.providerCode(result), message: this.providerMessage(result, response.status) });
    return result;
  }

  private stringField(value: unknown, field: string) { return value && typeof value === "object" && typeof (value as Record<string, unknown>)[field] === "string" ? String((value as Record<string, unknown>)[field]) : ""; }
  private sanitizeProviderData(value: unknown): unknown {
    if (Array.isArray(value)) return value.map((item) => this.sanitizeProviderData(item));
    if (!value || typeof value !== "object") return value;
    const blocked = /(?:^|_)(?:api_?key|secret|password|token|email|phone|address|identifier|ip_address|user_id|customer_id)(?:$|_)/i;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, blocked.test(key) ? "[đã ẩn dữ liệu nhạy cảm]" : this.sanitizeProviderData(child)]));
  }
  private publicAccount(value: unknown) {
    if (!value || typeof value !== "object") return null;
    const row = value as Record<string, unknown>;
    return { id: row.id, name: row.name, accountName: row.account_name, brandName: row.brand_name, legalName: row.legal_name, url: row.url, status: row.status, timezone: row.timezone, currency: row.currency_code, review: row.review, accountIntegrityReview: row.account_integrity_review };
  }
  private providerCode(value: unknown) {
    if (!value || typeof value !== "object") return undefined;
    const body = value as Record<string, unknown>;
    const error = body.error && typeof body.error === "object" ? body.error as Record<string, unknown> : body;
    return typeof error.code === "string" ? error.code.slice(0, 100) : undefined;
  }
  private providerMessage(value: unknown, status: number) {
    if (value && typeof value === "object") {
      const body = value as Record<string, unknown>;
      const error = body.error && typeof body.error === "object" ? body.error as Record<string, unknown> : body;
      const message = typeof error.message === "string" ? error.message : typeof body.message === "string" ? body.message : "";
      if (message) return message.replace(/(?:sk|api)[-_][A-Za-z0-9_-]{20,}/gi, "[đã ẩn khóa]").slice(0, 700);
    }
    if (status === 401) return "Khóa ChatGPT Ads không hợp lệ hoặc đã hết hiệu lực.";
    if (status === 403) return "Tài khoản ChatGPT Ads chưa được cấp quyền cho thao tác này.";
    if (status === 404) return "OpenAI chưa bật chức năng này cho tài khoản hoặc không tìm thấy dữ liệu.";
    if (status === 429) return "OpenAI đang giới hạn lượt gọi. Chờ một chút rồi thử lại.";
    return `OpenAI Ads trả về lỗi ${status}.`;
  }
  private errorMessage(error: unknown) { return error instanceof Error ? error.message : "Không đọc được tài khoản ChatGPT Ads."; }
  private assertImage(file: AdsFile) {
    if (file.size > 20 * 1024 * 1024) throw new BadRequestException("Ảnh tối đa 20 MB khi tải từ GEME.");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.mimetype)) throw new BadRequestException("Ảnh cần ở định dạng PNG, JPG hoặc WebP.");
  }
  private encryptionKey(required = true) {
    const encoded = process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY?.trim() || "";
    const key = Buffer.from(encoded, "base64");
    if (key.length !== 32) {
      if (required) throw new ServiceUnavailableException({ code: "CHATGPT_ADS_SECRET_STORE_NOT_CONFIGURED", message: "Máy chủ chưa cấu hình khóa mã hóa để lưu an toàn khóa chuyển đổi." });
      return null;
    }
    return key;
  }
  private encrypt(value: string) {
    const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", this.encryptionKey()!, iv);
    const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
    return `v1.${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ciphertext.toString("base64url")}`;
  }
  private decrypt(value: string) {
    const [version, iv, tag, ciphertext] = value.split(".");
    if (version !== "v1" || !iv || !tag || !ciphertext) throw new ServiceUnavailableException("Khóa Conversions API đã lưu không đọc được.");
    const decipher = createDecipheriv("aes-256-gcm", this.encryptionKey()!, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  }
}

export type AdsFile = { buffer: Buffer; originalname: string; mimetype: string; size: number };
