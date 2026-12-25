import { BadGatewayException, BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { AdminPermissionService } from "../admin-auth/admin-permissions.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { GoogleConnectionVerifier } from "./google-connection-health.js";

type DiscoveryParameter = { type?: string; required?: boolean; description?: string; location?: string; enum?: string[] };
type DiscoveryMethod = { id: string; description?: string; httpMethod: string; path: string; parameters?: Record<string, DiscoveryParameter>; request?: { $ref?: string }; response?: { $ref?: string } };
type DiscoveryNode = { methods?: Record<string, DiscoveryMethod>; resources?: Record<string, DiscoveryNode> };
type DiscoverySchema = { id?: string; type?: string; description?: string; properties?: Record<string, { type?: string; description?: string; required?: boolean; enum?: string[]; items?: unknown; $ref?: string }> };
type DiscoveryDocument = { version: string; resources: Record<string, DiscoveryNode>; schemas?: Record<string, DiscoverySchema> };
type CatalogMethod = { id: string; service: string; operation: string; description: string; httpMethod: string; path: string; parameters: Record<string, DiscoveryParameter>; requestSchema: string; responseSchema: string; requestTemplate: string; mutating: boolean; validateOnly: boolean; restriction: "sensitive" | "billing" | null };

const GOOGLE_API = "https://googleads.googleapis.com";
const DISCOVERY = "https://googleads.googleapis.com/$discovery/rest";
const MAX_BODY_BYTES = 1_000_000;
const hasValue = (key: string) => Boolean(process.env[key]?.trim());
const digits = (value: string) => value.replace(/\D/g, "");
const validCustomerId = (value: string) => /^\d{10}$/.test(value) || /^\d{3}-\d{3}-\d{4}$/.test(value);
const isObject = (value: unknown): value is Record<string, any> => Boolean(value && typeof value === "object" && !Array.isArray(value));

@Injectable()
export class GoogleAdsApiService {
  async uploadVideo(input: unknown, actor: AdminIdentity) {
    if (process.env.GOOGLE_ADS_MUTATIONS_ENABLED?.trim().toLowerCase() !== "true")
      throw new ServiceUnavailableException("Thao tác gửi lên Google Ads đang tắt.");
    const data = isObject(input) ? input : {};
    const customerId = this.customerId(data.customerId);
    const title = typeof data.title === "string" ? data.title.trim() : "";
    const description = typeof data.description === "string" ? data.description.trim() : "";
    if (data.confirm !== "TẢI VIDEO LÊN GOOGLE" || !title || title.length > 100 || description.length > 5000 || /[<>]/.test(title + description))
      throw new BadRequestException("Kiểm tra tiêu đề, mô tả và xác nhận tải video lên Google.");
    const encoded = typeof data.videoBase64 === "string" ? data.videoBase64 : "";
    if (!encoded || encoded.length > 10 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      throw new BadRequestException("Chọn video MP4 hoặc WebM tối đa 7,5 MB.");
    const bytes = Buffer.from(encoded, "base64");
    const mp4 = bytes.toString("ascii", 4, 8) === "ftyp";
    const webm = bytes.subarray(0, 4).toString("hex") === "1a45dfa3";
    if (bytes.length > 7.5 * 1024 * 1024 || bytes.length < 16 || (!mp4 && !webm) || bytes.toString("base64") !== encoded)
      throw new BadRequestException("Tệp phải là video MP4 hoặc WebM hợp lệ, tối đa 7,5 MB.");
    const token = await this.accessToken();
    const headers = this.headers(token);
    await this.audit(actor, "GOOGLE_ADS_VIDEO_UPLOAD_REQUESTED", customerId, { title, bytes: bytes.length }, true);
    let start: Response;
    try {
      start = await fetch(`${GOOGLE_API}/resumable/upload/${this.version()}/customers/${customerId}/youTubeVideoUploads:create`, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
        headers: { ...headers, "x-goog-upload-protocol": "resumable", "x-goog-upload-command": "start",
          "x-goog-upload-header-content-length": String(bytes.length), "x-goog-upload-header-content-type": "application/octet-stream" },
        body: JSON.stringify({ customerId, youTubeVideoUpload: { videoTitle: title, videoDescription: description, videoPrivacy: "UNLISTED" } }),
      });
    } catch { throw new BadGatewayException("Không khởi tạo được phiên tải video lên Google."); }
    if (!start.ok) throw new BadGatewayException(`Google từ chối khởi tạo tải video (HTTP ${start.status}). Kiểm tra quyền Google Ads.`);
    const uploadUrl = start.headers.get("x-goog-upload-url");
    let parsed: URL;
    try { parsed = new URL(uploadUrl || ""); } catch { throw new BadGatewayException("Google chưa trả địa chỉ tải video hợp lệ."); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || !/(^|\.)googleapis\.com$|(^|\.)googleusercontent\.com$/.test(parsed.hostname))
      throw new BadGatewayException("Địa chỉ tải video của Google không nằm trong miền được phép.");
    let result: Response;
    try {
      result = await fetch(parsed, { method: "PUT", redirect: "error", signal: AbortSignal.timeout(90000),
        headers: { ...headers, "content-type": "application/octet-stream", "x-goog-upload-offset": "0", "x-goog-upload-command": "upload, finalize" }, body: bytes });
    } catch { throw new BadGatewayException("Chưa xác định Google đã nhận video hay chưa. Kiểm tra danh sách tải lên trước khi thử lại."); }
    if (!result.ok) throw new BadGatewayException(`Tải video thất bại (HTTP ${result.status}). Kiểm tra danh sách trước khi thử lại.`);
    const payload = await result.json() as { resourceName?: string };
    if (!payload.resourceName || !new RegExp(`^customers/${customerId}/youTubeVideoUploads/\\d+$`).test(payload.resourceName))
      throw new BadGatewayException("Google chưa trả mã tải video. Kiểm tra danh sách trước khi thử lại.");
    await this.audit(actor, "GOOGLE_ADS_VIDEO_UPLOAD_SENT", customerId, { resourceName: payload.resourceName });
    return { resourceName: payload.resourceName };
  }
  private discoveryCache: { expiresAt: number; document: DiscoveryDocument; methods: CatalogMethod[] } | null = null;
  private accessTokenCache: { token: string; expiresAt: number } | null = null;
  private tokenLoad: Promise<string> | null = null;
  private readonly connectionVerifier = new GoogleConnectionVerifier();

  constructor(private readonly prisma: PrismaService, private readonly permissions: AdminPermissionService) {}

  status() {
    const missing = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"].filter((key) => !hasValue(key));
    if (!hasValue("GOOGLE_ADS_CUSTOMER_ID")) missing.push("GOOGLE_ADS_CUSTOMER_ID");
    else if (!validCustomerId(process.env.GOOGLE_ADS_CUSTOMER_ID!.trim())) missing.push("GOOGLE_ADS_CUSTOMER_ID (10 chữ số)");
    if (hasValue("GOOGLE_ADS_LOGIN_CUSTOMER_ID") && !validCustomerId(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID!.trim())) missing.push("GOOGLE_ADS_LOGIN_CUSTOMER_ID (10 chữ số)");
    if (hasValue("GOOGLE_ADS_ALLOWED_CUSTOMER_IDS")) {
      const invalid = process.env.GOOGLE_ADS_ALLOWED_CUSTOMER_IDS!.split(",").some((value) => !validCustomerId(value.trim()));
      if (invalid) missing.push("GOOGLE_ADS_ALLOWED_CUSTOMER_IDS (mỗi ID phải gồm 10 chữ số, phân cách bằng dấu phẩy)");
    }
    const version = this.version();
    return {
      configured: missing.length === 0,
      connected: false,
      missing,
      customerId: hasValue("GOOGLE_ADS_CUSTOMER_ID") ? digits(process.env.GOOGLE_ADS_CUSTOMER_ID!) : null,
      loginCustomerId: hasValue("GOOGLE_ADS_LOGIN_CUSTOMER_ID") ? digits(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID!) : null,
      apiVersion: version,
      mutationsEnabled: process.env.GOOGLE_ADS_MUTATIONS_ENABLED?.trim().toLowerCase() === "true",
      sensitiveDataEnabled: process.env.GOOGLE_ADS_SENSITIVE_DATA_ENABLED?.trim().toLowerCase() === "true",
      billingOperationsEnabled: process.env.GOOGLE_ADS_BILLING_OPERATIONS_ENABLED?.trim().toLowerCase() === "true",
      mode: "read_and_manage_when_enabled",
    };
  }

  async connectionStatus() {
    const status = this.status();
    const connection = await this.connectionVerifier.verify(status.configured, () => this.query({
      customerId: status.customerId, query: "SELECT customer.id FROM customer LIMIT 1",
    }));
    return { ...status, connected: connection.state === "connected", connection };
  }

  async accounts() {
    const token = await this.accessToken();
    const result = await this.googleJson(`${GOOGLE_API}/${this.version()}/customers:listAccessibleCustomers`, { headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } });
    const allowed = this.allowedCustomerIds();
    return { accounts: (Array.isArray(result.resourceNames) ? result.resourceNames : []).map((resourceName: string) => ({ id: digits(resourceName), resourceName })).filter((account: { id: string }) => /^\d{10}$/.test(account.id) && allowed.includes(account.id)) };
  }

  async catalog(searchValue?: string) {
    const { methods } = await this.discovery();
    const search = (searchValue || "").trim().toLocaleLowerCase("vi");
    const filtered = search ? methods.filter((method) => `${method.id} ${method.service} ${method.operation} ${method.description}`.toLocaleLowerCase("vi").includes(search)) : methods;
    return { apiVersion: this.version(), count: methods.length, methods: filtered, services: [...new Set(methods.map((method) => method.service))].sort() };
  }

  async query(input: unknown, actor?: AdminIdentity) {
    const data = isObject(input) ? input : {};
    const query = typeof data.query === "string" ? data.query.trim() : "";
    if (!query || query.length > 12_000 || !/^SELECT\b/i.test(query) || /;|\b(?:MUTATE|INSERT|UPDATE|DELETE|REMOVE|CREATE)\b/i.test(query)) throw new BadRequestException("Chỉ chấp nhận một truy vấn GAQL dạng SELECT, tối đa 12.000 ký tự.");
    if (/\b(?:customer_user_access|customer_user_access_invitation)\b/i.test(query)) {
      if (!actor) throw new ForbiddenException("Cần quyền quản trị tài khoản Google Ads.");
      await this.permissions.assertPermissions(actor, ["googleAds.account.manage"]);
    }
    if (/\b(?:billing_setup|account_budget|invoice|billing_setup_status)\b/i.test(query)) {
      if (!actor) throw new ForbiddenException("Cần quyền thanh toán Google Ads.");
      await this.permissions.assertPermissions(actor, ["googleAds.billing.manage"]);
    }
    const customerId = this.customerId(data.customerId);
    const token = await this.accessToken();
    const pageToken = typeof data.pageToken === "string" && data.pageToken.length <= 4096 ? data.pageToken : "";
    return this.googleJson(`${GOOGLE_API}/${this.version()}/customers/${customerId}/googleAds:search`, { method: "POST", headers: this.headers(token), body: JSON.stringify({ query, ...(pageToken ? { pageToken } : {}) }) });
  }

  async preview(input: unknown, actor: AdminIdentity) {
    const request = this.normalizeMethodRequest(input);
    if (/customeruseraccess/i.test(request.methodId)) await this.permissions.assertPermissions(actor, ["googleAds.account.manage"]);
    const method = (await this.discovery()).methods.find((item) => item.id === request.methodId);
    if (!method) throw new BadRequestException("Phương thức Google Ads API không có trong danh mục phiên bản hiện tại.");
    const restrictions = this.requestRestrictions(method, request.body);
    for (const restriction of restrictions) {
      if (!this.restrictionEnabled(restriction)) return { kind: "local_preview", method: method.id, message: this.restrictionMessage(restriction) };
      await this.assertRestrictedPermission(actor, restriction);
    }
    if (!method.mutating) return { kind: "read", method: method.id, result: await this.call(method, request, false) };
    if (!method.validateOnly) return { kind: "local_preview", method: method.id, message: "API này không có validateOnly. GEME chỉ hiển thị trước nội dung, chưa gửi yêu cầu lên Google." };
    const result = await this.call(method, request, true);
    await this.audit(actor, "GOOGLE_ADS_MUTATION_PREVIEWED", method.id, request.body);
    return { kind: "validated_preview", method: method.id, result };
  }

  async execute(input: unknown, actor: AdminIdentity) {
    const request = this.normalizeMethodRequest(input);
    if (/customeruseraccess/i.test(request.methodId)) await this.permissions.assertPermissions(actor, ["googleAds.account.manage"]);
    const method = (await this.discovery()).methods.find((item) => item.id === request.methodId);
    if (!method) throw new BadRequestException("Phương thức Google Ads API không có trong danh mục phiên bản hiện tại.");
    if (!method.mutating) throw new BadRequestException("Phương thức này chỉ đọc dữ liệu; hãy dùng chức năng xem trước.");
    for (const restriction of this.requestRestrictions(method, request.body)) {
      if (!this.restrictionEnabled(restriction)) throw new ServiceUnavailableException(this.restrictionMessage(restriction));
      await this.assertRestrictedPermission(actor, restriction);
    }
    if (process.env.GOOGLE_ADS_MUTATIONS_ENABLED?.trim().toLowerCase() !== "true") throw new ServiceUnavailableException("Gửi thay đổi thật đang tắt trong cấu hình API local.");
    const expected = `XÁC NHẬN ${method.id}`;
    if (request.confirmation !== expected) throw new BadRequestException(`Để gửi, nhập chính xác: ${expected}`);
    await this.audit(actor, "GOOGLE_ADS_MUTATION_SUBMITTED", method.id, request.body, true);
    const result = await this.call(method, request, false);
    await this.audit(actor, "GOOGLE_ADS_MUTATION_SUCCEEDED", method.id, request.body);
    return { kind: "executed", method: method.id, result };
  }

  private normalizeMethodRequest(value: unknown) {
    const data = isObject(value) ? value : {};
    const methodId = typeof data.methodId === "string" ? data.methodId.trim().replace(/^googleads\./i, "") : "";
    if (!/^[A-Za-z0-9_.]+$/.test(methodId)) throw new BadRequestException("Mã phương thức API không hợp lệ.");
    const pathParams = isObject(data.pathParams) ? data.pathParams : {};
    const queryParams = isObject(data.queryParams) ? data.queryParams : {};
    const body = isObject(data.body) ? data.body : {};
    const bodyBytes = Buffer.byteLength(JSON.stringify(body), "utf8");
    if (bodyBytes > MAX_BODY_BYTES) throw new BadRequestException("Nội dung API vượt quá 1 MB.");
    const confirmation = typeof data.confirmation === "string" ? data.confirmation : "";
    const selectedCustomerId = data.customerId ?? pathParams.customerId;
    if (selectedCustomerId != null && selectedCustomerId !== "") this.customerId(selectedCustomerId);
    this.assertAllowedCustomerResources(pathParams);
    this.assertAllowedCustomerResources(queryParams);
    this.assertAllowedCustomerResources(body);
    return { methodId, pathParams, queryParams, body, confirmation };
  }

  private async call(method: CatalogMethod, input: ReturnType<GoogleAdsApiService["normalizeMethodRequest"]>, validateOnly: boolean) {
    const token = await this.accessToken();
    let path = method.path.replace(/^v\d+\//, "");
    path = path.replace(/\{(\+)?([A-Za-z][A-Za-z0-9_]*)\}/g, (_match, reserved: string | undefined, key: string) => {
      let value = key.toLowerCase() === "customerid" ? this.customerId(input.pathParams.customerId) : input.pathParams[key];
      if (typeof value !== "string" || !value.trim() || value.length > 500) throw new BadRequestException(`Thiếu hoặc sai tham số đường dẫn ${key}.`);
      value = value.trim();
      if (key.toLowerCase() === "resourcename") {
        const resourceMatch = value.match(/^customers\/(\d{10})\//);
        const targetCustomer = this.customerId(resourceMatch?.[1] || input.pathParams.customerId);
        if (!value.startsWith(`customers/${targetCustomer}/`)) throw new BadRequestException("Tài nguyên phải thuộc tài khoản Google Ads được GEME cho phép.");
      }
      return reserved ? value.split("/").map(encodeURIComponent).join("/") : encodeURIComponent(value);
    });
    const allowedParams = method.parameters || {};
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(input.queryParams)) {
      if (!allowedParams[key] || allowedParams[key].location !== "query") throw new BadRequestException(`Tham số ${key} không được API này hỗ trợ.`);
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") throw new BadRequestException(`Giá trị ${key} không hợp lệ.`);
      params.set(key, String(value));
    }
    const body = { ...input.body };
    if (validateOnly) body.validateOnly = true;
    const query = params.size ? `?${params}` : "";
    return this.googleJson(`${GOOGLE_API}/${this.version()}/${path}${query}`, {
      method: method.httpMethod,
      headers: this.headers(token),
      ...(method.httpMethod === "GET" ? {} : { body: JSON.stringify(body) }),
    });
  }

  private async audit(actor: AdminIdentity, action: string, method: string, body: Record<string, unknown>, failClosed = false) {
    try {
      await this.prisma.auditLog.create({ data: {
        adminId: actor.id,
        correlationId: actor.correlationId,
        action,
        entityType: "GOOGLE_ADS_API",
        entityId: method.slice(0, 120),
        after: { method, payloadKeys: Object.keys(body).slice(0, 40) } as any,
      } });
    } catch {
      if (failClosed) throw new ServiceUnavailableException("Không ghi được nhật ký thao tác; GEME chưa gửi yêu cầu thay đổi lên Google Ads.");
    }
  }

  private customerId(value?: unknown) {
    const raw = typeof value === "string" ? value.trim() : "";
    const configured = raw || (process.env.GOOGLE_ADS_CUSTOMER_ID || "").trim();
    if (!validCustomerId(configured)) throw new BadRequestException("Customer ID phải gồm 10 chữ số.");
    const selected = digits(configured);
    const allowed = this.allowedCustomerIds();
    if (!/^\d{10}$/.test(selected) || !allowed.includes(selected)) throw new ForbiddenException("Tài khoản Ads này chưa nằm trong danh sách GEME cho phép kết nối.");
    return selected;
  }

  private allowedCustomerIds() {
    return [...new Set([process.env.GOOGLE_ADS_CUSTOMER_ID || "", ...(process.env.GOOGLE_ADS_ALLOWED_CUSTOMER_IDS || "").split(",")].map((value) => value.trim()).filter(validCustomerId).map(digits))];
  }

  private assertAllowedCustomerResources(value: unknown) {
    if (typeof value === "string") {
      const pattern = /(?:^|\/)customers\/(\d{10})(?=\/|$)/g;
      for (const match of value.matchAll(pattern)) this.customerId(match[1]);
      return;
    }
    if (Array.isArray(value)) { for (const item of value) this.assertAllowedCustomerResources(item); return; }
    if (isObject(value)) for (const item of Object.values(value)) this.assertAllowedCustomerResources(item);
  }

  private restriction(method: CatalogMethod): "sensitive" | "billing" | null {
    const name = `${method.service}.${method.operation}`.toLowerCase();
    if (/userdata|userlist|customermatch|offlineuserdata|useridentifier/.test(name)) return "sensitive";
    if (/billing|payment|invoice/.test(name)) return "billing";
    return null;
  }

  private requestRestrictions(method: CatalogMethod, body: Record<string, unknown>) {
    const restrictions = new Set<"sensitive" | "billing">();
    const direct = this.restriction(method);
    if (direct) restrictions.add(direct);
    const inspect = (value: unknown) => {
      if (Array.isArray(value)) { for (const item of value) inspect(item); return; }
      if (!isObject(value)) return;
      for (const [key, child] of Object.entries(value)) {
        if (/userdata|userlist|customermatch|useridentifier/i.test(key)) restrictions.add("sensitive");
        if (/billing|payment|invoice|accountbudget/i.test(key)) restrictions.add("billing");
        inspect(child);
      }
    };
    inspect(body);
    return [...restrictions];
  }

  private restrictionEnabled(restriction: "sensitive" | "billing") {
    const key = restriction === "sensitive" ? "GOOGLE_ADS_SENSITIVE_DATA_ENABLED" : "GOOGLE_ADS_BILLING_OPERATIONS_ENABLED";
    return process.env[key]?.trim().toLowerCase() === "true";
  }

  private restrictionMessage(restriction: "sensitive" | "billing") {
    return restriction === "sensitive"
      ? "Nhóm API liên quan dữ liệu đối tượng/khách hàng đang bị khóa. Chỉ bật sau khi GEME hoàn tất rà soát quyền riêng tư và cấp quyền riêng."
      : "Nhóm API thanh toán và hóa đơn đang bị khóa. Chỉ bật sau khi GEME rà soát tài chính và cấp quyền riêng.";
  }

  private async assertRestrictedPermission(actor: AdminIdentity, restriction: "sensitive" | "billing") {
    await this.permissions.assertPermissions(actor, [restriction === "sensitive" ? "googleAds.sensitive.manage" : "googleAds.billing.manage"]);
  }

  private version() {
    const version = (process.env.GOOGLE_ADS_API_VERSION || "v26").trim().toLowerCase();
    if (!/^v\d+$/.test(version)) throw new ServiceUnavailableException("GOOGLE_ADS_API_VERSION phải là phiên bản chính thức dạng v26.");
    return version;
  }

  private headers(token: string) {
    const headers: Record<string, string> = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    const loginCustomerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID?.trim();
    if (loginCustomerId) {
      if (!validCustomerId(loginCustomerId)) throw new ServiceUnavailableException("GOOGLE_ADS_LOGIN_CUSTOMER_ID phải gồm 10 chữ số.");
      headers["login-customer-id"] = digits(loginCustomerId);
    }
    return headers;
  }

  private async accessToken() {
    if (this.accessTokenCache && this.accessTokenCache.expiresAt > Date.now() + 30_000) return this.accessTokenCache.token;
    if (this.tokenLoad) return this.tokenLoad;
    const pending = this.refreshAccessToken();
    this.tokenLoad = pending;
    try { return await pending; } finally { if (this.tokenLoad === pending) this.tokenLoad = null; }
  }

  private async refreshAccessToken() {
    for (const key of ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_ADS_REFRESH_TOKEN"]) if (!hasValue(key)) throw new ServiceUnavailableException(`Thiếu cấu hình ${key} trong môi trường riêng của API.`);
    const form = new URLSearchParams({ client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!.trim(), client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!.trim(), refresh_token: process.env.GOOGLE_ADS_REFRESH_TOKEN!.trim(), grant_type: "refresh_token" });
    const result = await this.googleJson("https://oauth2.googleapis.com/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form.toString() });
    if (typeof result.access_token !== "string" || !result.access_token) throw new BadGatewayException("Google OAuth không trả access token hợp lệ.");
    const expiresIn = typeof result.expires_in === "number" && Number.isFinite(result.expires_in) ? Math.max(60, Math.min(result.expires_in, 86_400)) : 3600;
    this.accessTokenCache = { token: result.access_token, expiresAt: Date.now() + Math.max(30, expiresIn - 60) * 1000 };
    return result.access_token as string;
  }

  private async googleJson(url: string, init: RequestInit): Promise<any> {
    let response: Response;
    try { response = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000), cache: "no-store" }); }
    catch { throw new BadGatewayException("Không kết nối được dịch vụ Google Ads. Thử lại sau."); }
    let data: any;
    try { data = await response.json(); } catch { data = null; }
    if (!response.ok) {
      if (url === "https://oauth2.googleapis.com/token" && data?.error === "invalid_grant") {
        throw new BadGatewayException({ code: "GOOGLE_ADS_REAUTH_REQUIRED", status: 401 });
      }
      const fieldLabels: Record<string, string> = { contains_eu_political_advertising: "Khai báo quảng cáo EU", campaign_budget: "Ngân sách", merchant_id: "Tài khoản Merchant Center", feed_label: "Nhãn nguồn hàng", final_urls: "Trang đích", cpc_bid_micros: "Giá thầu", name: "Tên", status: "Trạng thái" };
      const problems = Array.isArray(data?.error?.details) ? data.error.details.flatMap((detail: any) => Array.isArray(detail?.errors) ? detail.errors : []).slice(0, 5) : [];
      const details = problems.map((problem: any) => {
        const fields = Array.isArray(problem?.location?.fieldPathElements) ? problem.location.fieldPathElements.map((part: any) => fieldLabels[part.fieldName] || "").filter(Boolean) : [];
        const minimum = problem?.details?.budgetPerDayMinimumErrorDetails;
        if (minimum?.minimumBudgetAmountMicros) {
          const amount = Number(minimum.minimumBudgetAmountMicros) / 1_000_000;
          return `Ngân sách tối thiểu Google yêu cầu: ${new Intl.NumberFormat("vi-VN").format(amount)} ${minimum.currencyCode || ""}/ngày.`;
        }
        if (problem?.errorCode?.campaignError === "CONVERSION_TRACKING_NOT_ENABLED") return "Tài khoản chưa bật theo dõi chuyển đổi. Hãy thiết lập chuyển đổi hoặc chọn mục tiêu lưu lượng truy cập nếu loại chiến dịch hỗ trợ.";
        if (problem?.errorCode?.mediaUploadError === "ASPECT_RATIO_NOT_ALLOWED") return "Tỷ lệ ảnh không phù hợp với vị trí đã chọn. Kiểm tra ảnh ngang, ảnh vuông và logo.";
        return typeof problem?.message === "string" ? `${fields.at(-1) ? fields.at(-1) + " · " : ""}${problem.message}` : "";
      }).filter(Boolean).join("; ");
      const rawReason = details || (typeof data?.error?.message === "string" ? data.error.message : `HTTP ${response.status}`);
      const reason = /not allowed for use with explorer access|DEVELOPER_TOKEN_NOT_APPROVED/i.test(rawReason)
        ? "Developer token Google Ads đang ở mức Explorer. Hãy đăng ký Basic hoặc Standard access trong Google Ads API Center để dùng chức năng này."
        : rawReason.slice(0, 900);
      throw new BadGatewayException({ code: "GOOGLE_ADS_API_ERROR", status: response.status, message: reason });
    }
    return data;
  }

  private async discovery() {
    const version = this.version();
    if (this.discoveryCache?.document.version === version && this.discoveryCache.expiresAt > Date.now()) return this.discoveryCache;
    let document: DiscoveryDocument;
    try {
      const response = await fetch(`${DISCOVERY}?version=${encodeURIComponent(version)}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
      if (!response.ok) throw new Error("discovery unavailable");
      document = await response.json() as DiscoveryDocument;
    } catch {
      throw new ServiceUnavailableException("Không tải được danh mục API Google Ads. Thử lại sau.");
    }
    const methods: CatalogMethod[] = [];
    const visit = (node: DiscoveryNode, service: string) => {
      for (const [operation, raw] of Object.entries(node.methods || {})) {
        const id = (raw.id || `${service}.${operation}`).replace(/^googleads\./i, "");
        const requestSchema = raw.request?.$ref || "";
        const requestShape = document.schemas?.[requestSchema];
        const requestProperties = requestShape?.properties || {};
        const validateOnly = Boolean(requestProperties.validateOnly);
        const methodName = `${service}.${operation}`;
        const mutating = this.isMutating(operation, raw.httpMethod);
        methods.push({
          id: methodName,
          service,
          operation,
          description: raw.description || methodName,
          httpMethod: raw.httpMethod,
          path: raw.path,
          parameters: raw.parameters || {},
          requestSchema,
          responseSchema: raw.response?.$ref || "",
          requestTemplate: this.template(requestSchema, document.schemas || {}, 0),
          mutating,
          validateOnly,
          restriction: this.restriction({ service, operation } as CatalogMethod),
        });
      }
      for (const [resource, child] of Object.entries(node.resources || {})) visit(child, service ? `${service}.${resource}` : resource);
    };
    for (const [resource, root] of Object.entries(document.resources || {})) visit(root, resource);
    methods.sort((a, b) => a.service.localeCompare(b.service) || a.operation.localeCompare(b.operation));
    this.discoveryCache = { expiresAt: Date.now() + 6 * 60 * 60_000, document, methods };
    return this.discoveryCache;
  }

  private isMutating(operation: string, httpMethod: string) {
    if (httpMethod === "GET") return false;
    const name = operation.toLowerCase();
    if (name === "generateinsightsfinderreport") return true;
    if (/^(search|searchstream|list|describe|get|suggest|generate|check|forecast|estimate|recommend|inspect|validate|preview|calculate|fetch)/.test(name)) return false;
    return true;
  }

  private template(ref: string, schemas: Record<string, DiscoverySchema>, depth: number): string {
    if (!ref) return "{}";
    const schema = schemas[ref];
    if (!schema || depth > 2) return "{}";
    const example: Record<string, unknown> = {};
    for (const [key, property] of Object.entries(schema.properties || {})) {
      if (key === "validateOnly" || key === "partialFailure") continue;
      if (property.enum?.length) example[key] = property.enum[0];
      else if (property.type === "string") example[key] = "";
      else if (property.type === "boolean") example[key] = false;
      else if (property.type === "array") example[key] = [];
      else if (property.type === "object" || property.$ref) example[key] = {};
      else if (property.type === "number" || property.type === "integer") example[key] = 0;
    }
    if (!Object.keys(example).length && schema.type === "object") return "{}";
    return JSON.stringify(example, null, 2);
  }
}
