export type AdminConnection = "connected" | "offline" | "session-expired";

// Check GEME independently of the feature that failed. An advertising provider
// can return 502/503 while the GEME API and the admin session remain healthy.
export async function probeAdminConnection(
  apiBase: string,
  fetcher: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): Promise<AdminConnection> {
  try {
    const response = await fetcher(`${apiBase}/admin/auth/me`, {
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 401 || response.status === 403) return "session-expired";
    return response.ok ? "connected" : "offline";
  } catch {
    return "offline";
  }
}
