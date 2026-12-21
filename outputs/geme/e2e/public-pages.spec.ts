import { expect, test } from "@playwright/test";

test("public routes render on desktop and mobile with isolated data", async ({ page, request }) => {
  test.setTimeout(120_000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) ? route.continue() : route.abort();
  });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const route of ["/", "/san-pham", "/da-quy", "/new-arrivals", "/blog", "/cam-nang-da-quy", "/blog/cam-nang-da-quy", "/ve-geme", "/lien-he", "/dang-nhap", "/dang-ky"]) {
      const response = await page.goto(route);
      expect(response?.status(), route).toBeLessThan(400);
      await expect(page.locator("body"), route).not.toContainText("Trang đang gặp sự cố");
    }
  }
  expect(errors).toEqual([]);
  expect((await request.get("/robots.txt")).ok()).toBeTruthy();
  expect((await request.get("/sitemap.xml")).ok()).toBeTruthy();
  expect((await request.get("/san-pham/khong-ton-tai-e2e")).status()).toBe(404);
});
