export type GoogleConnectionState = "unconfigured" | "unverified" | "connected" | "reauth_required" | "permission_denied" | "rate_limited" | "unavailable";

export type GoogleConnectionHealth = {
  state: GoogleConnectionState;
  lastVerifiedAt: string | null;
};

// Expose classified results only. Provider messages may contain account details.
export function classifyGoogleConnectionError(error: unknown): GoogleConnectionState {
  const e = error as { getResponse?: () => unknown } | undefined;
  const raw = typeof e?.getResponse === "function" ? e.getResponse() : {};
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const code = String(body.code || "");
  const status = Number(body.providerStatus || body.status || 0);
  if (/REAUTH_REQUIRED|INVALID_GRANT/i.test(code) || status === 401) return "reauth_required";
  if (status === 403) return "permission_denied";
  if (status === 429) return "rate_limited";
  return "unavailable";
}

export class GoogleConnectionVerifier {
  private cached: { expiresAt: number; value: GoogleConnectionHealth } | null = null;
  private pending: Promise<GoogleConnectionHealth> | null = null;
  private lastVerifiedAt: string | null = null;

  async verify(configured: boolean, probe: () => Promise<unknown>): Promise<GoogleConnectionHealth> {
    if (!configured) return { state: "unconfigured", lastVerifiedAt: this.lastVerifiedAt };
    if (this.cached && this.cached.expiresAt > Date.now()) return this.cached.value;
    if (this.pending) return this.pending;
    const load = (async () => {
      let state: GoogleConnectionState;
      try {
        await probe();
        state = "connected";
        this.lastVerifiedAt = new Date().toISOString();
      } catch (error) {
        state = classifyGoogleConnectionError(error);
      }
      const value = { state, lastVerifiedAt: this.lastVerifiedAt };
      this.cached = { value, expiresAt: Date.now() + (state === "connected" ? 60_000 : 15_000) };
      return value;
    })();
    this.pending = load;
    try { return await load; } finally { if (this.pending === load) this.pending = null; }
  }
}
