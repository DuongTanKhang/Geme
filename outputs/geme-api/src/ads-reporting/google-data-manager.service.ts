import { BadGatewayException, Injectable, ServiceUnavailableException } from "@nestjs/common";

@Injectable()
export class GoogleDataManagerService {
  private token = "";
  private expiresAt = 0;
  private pending?: Promise<string>;

  config() {
    const accountId = (process.env.GOOGLE_ADS_CUSTOMER_ID || "").replace(/-/g, "").trim();
    const loginId = (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID || "").replace(/-/g, "").trim();
    const missing = ["GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "GOOGLE_DATA_MANAGER_REFRESH_TOKEN"]
      .filter(k => !process.env[k]?.trim());
    if (!/^\d{10}$/.test(accountId)) missing.push("GOOGLE_ADS_CUSTOMER_ID");
    if (loginId && !/^\d{10}$/.test(loginId)) missing.push("GOOGLE_ADS_LOGIN_CUSTOMER_ID");
    return { accountId, loginId, missing, configured: !missing.length,
      // Customer Match has its own permission, consent checks and explicit sync confirmation.
      // Keep general Google Ads mutations and sensitive-data access independently gated.
      enabled: process.env.GOOGLE_CUSTOMER_MATCH_ENABLED?.trim().toLowerCase() === "true" };
  }

  private async accessToken(): Promise<string> {
    if (this.expiresAt > Date.now()) return this.token;
    if (this.pending) return this.pending;
    if (!this.config().configured) throw new ServiceUnavailableException("Chưa cấu hình OAuth Google Data Manager.");
    this.pending = (async () => {
      const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", signal: AbortSignal.timeout(15000),
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: process.env.GOOGLE_OAUTH_CLIENT_ID!, client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!,
          refresh_token: process.env.GOOGLE_DATA_MANAGER_REFRESH_TOKEN!, grant_type: "refresh_token" }) });
      const data = await response.json() as { access_token?: string; expires_in?: number };
      if (!response.ok || !data.access_token) throw new ServiceUnavailableException("OAuth Data Manager thất bại. Kiểm tra quyền datamanager và refresh token.");
      this.token = data.access_token;
      this.expiresAt = Date.now() + Math.max(0, (data.expires_in || 3600) - 60) * 1000;
      return this.token;
    })().finally(() => { this.pending = undefined; });
    return this.pending;
  }

  async call(path: string, method = "GET", body?: unknown): Promise<any> {
    const token = await this.accessToken();
    const { loginId } = this.config();
    const response = await fetch("https://datamanager.googleapis.com/v1/" + path, {
      method, signal: AbortSignal.timeout(25000),
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json",
        ...(loginId && path.startsWith("accountTypes/") ? { "login-account": `accountTypes/GOOGLE_ADS/accounts/${loginId}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      // Google error messages can contain submitted identifiers. Never expose or log them.
      if (response.status === 401) { this.expiresAt = 0; }
      throw new BadGatewayException({ message: response.status === 403 ? "Google từ chối quyền Data Manager. Kiểm tra quyền tài khoản, API và OAuth."
        : response.status === 400 ? "Google từ chối dữ liệu hoặc cấu hình đối tượng. Kiểm tra điều kiện Customer Match."
        : `Google Data Manager trả lỗi HTTP ${response.status}.`, upstreamStatus: response.status });
    }
    return response.json();
  }

  parent() { return `accountTypes/GOOGLE_ADS/accounts/${this.config().accountId}`; }
  destination(accountId: string, audienceId: string) {
    const { loginId } = this.config();
    return { operatingAccount: { accountType: "GOOGLE_ADS", accountId }, productDestinationId: audienceId,
      ...(loginId ? { loginAccount: { accountType: "GOOGLE_ADS", accountId: loginId } } : {}) };
  }
}
