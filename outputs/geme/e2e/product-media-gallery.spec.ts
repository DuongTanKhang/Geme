import { expect, test, type Page } from "@playwright/test";

async function swipeLeft(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error("Gallery image is not visible");
  const session = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const start = box.x + box.width * .8, end = box.x + box.width * .2;
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: start, y }] });
  for (let i = 1; i <= 6; i++) {
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: start + (end - start) * i / 6, y }] });
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

test("gallery lightbox opens, navigates and restores focus and scroll", async ({ page }, info) => {
  await page.goto("/san-pham/gallery-e2e");
  const open = page.getByRole("button", { name: "Phóng to ảnh sản phẩm" });
  await open.scrollIntoViewIfNeeded();
  await expect(open.locator("img")).toHaveAttribute("alt", /Sản phẩm gallery/);
  const scroll = await page.evaluate(() => window.scrollY);
  await open.click();
  const dialog = page.getByRole("dialog", { name: /Xem ảnh/ });
  await expect(dialog).toBeVisible();
  await dialog.locator(".geme-lightbox-stage").evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
  await page.screenshot({ path: info.outputPath("lightbox-desktop.png") });
  const zoom = dialog.getByRole("button", { name: "Phóng ảnh 2 lần" });
  await expect(zoom).toBeVisible();
  await zoom.click();
  await expect(dialog.locator(".geme-lightbox-stage")).toHaveClass(/is-zoomed/);
  await page.keyboard.press("ArrowRight");
  await expect(dialog.locator(".geme-lightbox-stage")).not.toHaveClass(/is-zoomed/);
  await expect(dialog.locator(".geme-lightbox-count")).toHaveText("2/2");
  await page.keyboard.press("ArrowRight");
  await expect(dialog.locator(".geme-lightbox-count")).toHaveText("1/2");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(open).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
  await open.click();
  await dialog.getByRole("button", { name: "Đóng ảnh phóng to" }).click();
  await expect(dialog).toHaveCount(0);
  await open.click();
  await page.mouse.click(4, 4);
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: "B", exact: true }).click();
  await open.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Ảnh tiếp theo" })).toHaveCount(0);
  await expect(dialog.locator("img")).toHaveAttribute("src", /geme-404-ring/);
});

test("gallery fits responsive viewports and does not open missing images", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/san-pham/gallery-e2e");
    const open = page.getByRole("button", { name: "Phóng to ảnh sản phẩm" });
    await expect(open).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await open.click();
    const image = page.getByRole("dialog", { name: /Xem ảnh/ }).locator("img");
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBeTruthy();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: /Xem ảnh/ })).toHaveCount(0);
  }
  await page.goto("/san-pham/nhan-e2e");
  await expect(page.locator(".detail-main-image .detail-photo-empty")).toBeVisible();
  await expect(page.getByRole("button", { name: "Phóng to ảnh sản phẩm" })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test.describe("mobile gallery", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("swipe changes the image without opening the dialog", async ({ page }, info) => {
    await page.goto("/san-pham/gallery-e2e");
    const open = page.getByRole("button", { name: "Phóng to ảnh sản phẩm" });
    await open.scrollIntoViewIfNeeded();
    await swipeLeft(page, ".detail-photo-open");
    await expect(page.locator(".detail-image-count")).toHaveText("2/2");
    await expect(page.getByRole("dialog", { name: /Xem ảnh/ })).toHaveCount(0);
    await open.tap();
    const dialog = page.getByRole("dialog", { name: /Xem ảnh/ });
    await expect(dialog).toBeVisible();
    await dialog.locator(".geme-lightbox-stage").evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    await swipeLeft(page, ".geme-lightbox-image");
    await expect(dialog.locator(".geme-lightbox-count")).toHaveText("1/2");
    await page.screenshot({ path: info.outputPath("lightbox-mobile.png") });
    await dialog.getByRole("button", { name: "Đóng ảnh phóng to" }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".detail-image-count")).toHaveText("1/2");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
