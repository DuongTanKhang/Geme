import { expect, test } from "@playwright/test";

test("published editorial blocks, detail and sitemap use isolated collection fixtures", async ({ page, request }) => {
  await page.route("**/collection-e2e-video.mp4", route => route.abort());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const response = await page.goto("/collections");
    expect(response?.status()).toBe(200);
    await expect(page.locator("[data-collection-block]")).toHaveCount(14);
    await expect(page.getByRole("heading", { name: "Collections", exact: true })).toBeVisible();
    await expect(page.locator(".collection-tile").first()).toHaveAttribute("href", "/collections/bo-suu-tap-e2e");
    await expect(page.locator(".collection-hotspot")).toHaveCount(1);
    await expect(page.locator(".collection-video")).toHaveAttribute("preload", "none");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await page.goto("/collections/bo-suu-tap-e2e?sort=price-asc&kind=JEWELRY");
    await expect(page.getByRole("heading", { name: "Bộ sưu tập thử nghiệm" })).toBeVisible();
    await expect(page.locator(".collection-filter select[name=sort]")).toHaveValue("price-asc");
    await expect(page.locator(".collection-page .product-card").first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  expect((await request.get("/collections/bo-suu-tap-an-e2e")).status()).toBe(404);
  expect((await request.get("/collections/khong-ton-tai-e2e")).status()).toBe(404);
  const index = await (await request.get("/sitemap.xml")).text();
  expect(index).toContain("/sitemap-collections.xml");
  const sitemap = await (await request.get("/sitemap-collections.xml")).text();
  expect(sitemap).toContain("/collections/bo-suu-tap-e2e");
  expect(sitemap).not.toContain("/collections/bo-suu-tap-an-e2e");
});
