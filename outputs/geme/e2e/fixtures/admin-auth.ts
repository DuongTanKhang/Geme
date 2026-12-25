import { expect, type APIRequestContext } from "@playwright/test";

// Reuse the isolated test session across tests in this worker. The API's normal
// login rate limit remains enabled for the entire E2E run.
let session: Promise<Record<string, string>> | undefined;

export function isolatedAdminHeaders(request: APIRequestContext) {
  if (!session) {
    session = (async () => {
      const login = await request.post("http://127.0.0.1:4400/api/v1/admin/auth/login", {
        data: { account: "admin@example.invalid", password: "e2e-test-only-password" },
      });
      expect(login.ok(), `Admin test login returned HTTP ${login.status()}`).toBeTruthy();
      const body = await login.json() as { accessToken?: unknown };
      expect(typeof body.accessToken).toBe("string");
      return { Authorization: `Bearer ${body.accessToken}` };
    })().catch(error => { session = undefined; throw error; });
  }
  return session;
}
