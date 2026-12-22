import { expect, test } from "@playwright/test";

test("home marquees move continuously and respect interaction and reduced motion", async ({ page }) => {
  test.setTimeout(45_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  for (const label of ["Sản phẩm mới nhất", "GEME gợi ý"]) {
    const region = page.getByRole("region", { name: label });
    const track = region.locator("[data-product-rail]");
    await track.evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.mouse.move(0, 0);
    await expect.poll(() => track.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    const samples: number[] = [];
    for (let i = 0; i < 4; i++) {
      samples.push(await track.evaluate(element => element.scrollLeft));
      await page.waitForTimeout(1000);
    }
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i - 1] - samples[i]).toBeGreaterThan(8);
      expect(samples[i - 1] - samples[i]).toBeLessThan(30);
    }
    await track.hover({ position: { x: 30, y: 30 } });
    const stopped = await track.evaluate(element => element.scrollLeft);
    await page.waitForTimeout(500);
    expect(await track.evaluate(element => element.scrollLeft)).toBe(stopped);
    await page.mouse.move(0, 0);
    await expect.poll(() => track.evaluate(element => element.scrollLeft)).toBeLessThan(stopped);
    await expect(region.locator(".geme-rail-controls")).toHaveCount(0);
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  const tracks = page.locator("[data-product-rail]");
  const positions = await tracks.evaluateAll(elements => elements.map(element => element.scrollLeft));
  await page.waitForTimeout(700);
  expect(await tracks.evaluateAll(elements => elements.map(element => element.scrollLeft))).toEqual(positions);
});

test("home rail pages keep a stable snapshot and do not repeat products", async ({ request }) => {
  for (const kind of ["new", "suggested"]) {
    const first = await request.get(`/api/home-rail?kind=${kind}&page=1`);
    expect(first.ok()).toBeTruthy();
    const data = await first.json();
    expect(data.pageSize).toBe(12);
    expect(data.products.length).toBeLessThanOrEqual(12);
    const ids = new Set<string>(data.products.map((p: { id: string }) => p.id));
    let page = 1, more = data.hasMore;
    while (more) {
      const response = await request.get(`/api/home-rail?kind=${kind}&page=${++page}&snapshot=${data.snapshot}`);
      expect(response.ok()).toBeTruthy();
      const next = await response.json();
      expect(next.snapshot).toBe(data.snapshot);
      for (const product of next.products) {
        expect(ids.has(product.id)).toBeFalsy();
        ids.add(product.id);
      }
      more = next.hasMore;
    }
    expect(ids.size).toBe(data.total);
    if (kind === "suggested") expect(ids.size).toBeLessThanOrEqual(100);
  }
});
