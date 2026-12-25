import { expect, test } from "@playwright/test";

test.skip(process.env.RUN_LOOK_ADMIN_E2E !== "1", "Requires isolated Admin server");
const admin = "http://localhost:3412";

test("Admin protects drafts and searches inventory by category", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(admin + "/login", { timeout: 120_000 });
  await page.getByLabel("Tài khoản hoặc email").fill("admin@example.invalid");
  await page.getByLabel("Mật khẩu").fill("e2e-test-only-password");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await page.waitForURL(url => url.pathname === "/", { timeout: 60_000 });
  await page.goto(admin + "/?view=blogEditor");
  const title = page.getByLabel("Tiêu đề bài viết", { exact: true });
  await title.fill("Bản nháp thử nghiệm");
  page.once("dialog", dialog => void dialog.dismiss());
  await page.getByRole("button", { name: "Quay lại danh sách" }).click();
  await expect(title).toHaveValue("Bản nháp thử nghiệm");
  page.once("dialog", dialog => void dialog.accept());
  await page.getByRole("button", { name: "Quay lại danh sách" }).click();
  const products = await page.request.get(admin + "/api/admin/admin/products/page?search=E2E-DRAFT&page=1");
  expect(products.ok()).toBeTruthy();
  const result = await products.json();
  expect(result.items.length).toBe(1);
  const query = new URLSearchParams({ picker: "true", kind: "JEWELRY", categoryId: result.items[0].categoryId, search: "E2E-DRAFT" });
  const picker = await page.request.get(admin + "/api/admin/inventory/list?" + query);
  expect(picker.ok()).toBeTruthy();
  const rows = await picker.json();
  expect(rows.total).toBe(1);
  expect(rows.products[0].sku).toBe("E2E-DRAFT");
});
