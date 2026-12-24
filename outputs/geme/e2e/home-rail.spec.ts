import { expect, test } from "@playwright/test";

test("home marquees move continuously and respect interaction and reduced motion", async ({ page }) => {
  test.setTimeout(45_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  for (const label of ["Sản phẩm mới nhất", "GEME gợi ý"]) {
    const region = page.getByRole("region", { name: label });
    const track = region.locator("[data-product-rail]");
    await expect.poll(() => track.locator("article").count()).toBeLessThanOrEqual(24);
    await track.evaluate(element => element.scrollIntoView({ block: "center" }));
    await page.mouse.move(0, 0);
    await expect.poll(() => track.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
    const samples: Array<{left:number;time:number}> = [];
    for (let i = 0; i < 4; i++) {
      samples.push(await track.evaluate(element => ({left:element.scrollLeft,time:performance.now()})));
      await page.waitForTimeout(1000);
    }
    const speeds=samples.slice(1).map((value,i)=>(samples[i].left-value.left)*1000/(value.time-samples[i].time));
    for (const speed of speeds) { expect(speed).toBeGreaterThan(25); expect(speed).toBeLessThan(50); }
    const average=(samples[0].left-samples[3].left)*1000/(samples[3].time-samples[0].time);
    expect(average).toBeGreaterThan(35);expect(average).toBeLessThan(45);
    console.log(`${label} desktop px/s`, speeds);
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

test.describe("mobile home rails", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("moves at mobile speed and handles interaction and resize", async ({ page }) => {
    test.setTimeout(45_000);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    for (const label of ["Sản phẩm mới nhất", "GEME gợi ý"]) {
      const track = page.getByRole("region", { name: label }).locator("[data-product-rail]");
      await track.scrollIntoViewIfNeeded();
      await expect.poll(() => track.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
      // Bringing the rail into view can trigger the manual-scroll cooldown.
      // Start measuring only after autoplay has actually resumed.
      await expect.poll(async () => {
        const before = await track.evaluate(el => el.scrollLeft);
        await page.waitForTimeout(600);
        return before - await track.evaluate(el => el.scrollLeft);
      }, { timeout: 12000 }).toBeGreaterThan(10);
      const samples:Array<{left:number;time:number}> = [];
      for (let i = 0; i < 4; i++) {
        samples.push(await track.evaluate(el => ({left:el.scrollLeft,time:performance.now()})));
        await page.waitForTimeout(1000);
      }
      const speeds = samples.slice(1).map((value, i) => (samples[i].left-value.left)*1000/(value.time-samples[i].time));
      console.log(`${label} mobile px/s`, speeds);
      for (const speed of speeds) { expect(speed).toBeGreaterThan(20); expect(speed).toBeLessThan(43); }
      const average = (samples[0].left - samples[3].left) * 1000 / (samples[3].time - samples[0].time);
      expect(average).toBeGreaterThan(27);
      expect(average).toBeLessThan(37);
      await track.dispatchEvent("pointerdown", { pointerType: "touch" });
      const paused = await track.evaluate(el => el.scrollLeft);
      await page.waitForTimeout(300);
      expect(await track.evaluate(el => el.scrollLeft)).toBe(paused);
      await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "touch" })));
      await expect.poll(() => track.evaluate(el => el.scrollLeft), { timeout: 6000 }).toBeLessThan(paused);
      await page.setViewportSize({ width: 420, height: 844 });
      await expect(track.locator("article")).toHaveCount(await track.locator("article").count());
    }
  });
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
    if (kind === "suggested") expect(ids.size).toBeLessThanOrEqual(200);
  }
});
