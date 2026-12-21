import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";

const api = "http://127.0.0.1:4400/api/v1";
const active = "00000000-0000-4000-8000-000000000001";
const draft = "00000000-0000-4000-8000-000000000002";

test("catalog, cart, COD and publication respect the current product state", async ({ page, request }) => {
  // Block third-party requests in the browser. No analytics or live integrations.
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    return ["127.0.0.1", "localhost"].includes(url.hostname) ? route.continue() : route.abort();
  });
  await page.goto("/san-pham?search=E2E-ACTIVE");
  await expect(page.getByText("Nhẫn thử nghiệm").first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("Nhẫn thử nghiệm").first()).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/san-pham/nhan-e2e");
  await page.getByRole("button", { name: "BỎ VÀO GIỎ HÀNG" }).click();
  await page.getByRole("button", { name: /Giỏ hàng/ }).click();
  await expect(page.getByText("Nhẫn thử nghiệm").last()).toBeVisible();
  await page.getByRole("link", { name: "TIẾN HÀNH ĐẶT HÀNG" }).click();
  await expect(page).toHaveURL(/\/thanh-toan/);

  expect((await request.get(api + "/products/detail/nhan-e2e-draft")).status()).toBe(404);
  const orderBody = {
    customerName: "E2E Customer", phone: "0901234567", email: "customer@example.invalid",
    shippingAddress: "10 Nguyen Hue, Ho Chi Minh City", shippingLatitude: 10.77, shippingLongitude: 106.7,
    paymentMethod: "COD", items: [{ productId: active, quantity: 1 }],
  };
  const key = randomUUID();
  const place = () => request.post(api + "/orders", { data: orderBody, headers: { "Idempotency-Key": key } });
  const response = await place();
  expect(response.ok()).toBeTruthy();
  const order = await response.json();
  const repeat = await place();
  expect(repeat.ok()).toBeTruthy();
  expect((await repeat.json()).id).toBe(order.id);
  const login = await request.post(api + "/admin/auth/login", { data: { account: "admin@example.invalid", password: "e2e-test-only-password" } });
  expect(login.ok()).toBeTruthy();
  const headers = { Authorization: "Bearer " + (await login.json()).accessToken };
  for (const status of ["ACTIVE", "HIDDEN"]) {
    const update = await request.patch(api + "/products/" + draft + "/publication", { headers, data: { status, reason: "E2E publication test" } });
    expect(update.ok()).toBeTruthy();
  }
  expect((await request.get(api + "/products/detail/nhan-e2e-draft")).status()).toBe(404);
  const rejected = await request.post(api + "/orders", { data: { ...orderBody, items: [{ productId: draft, quantity: 1 }] }, headers: { "Idempotency-Key": randomUUID() } });
  expect(rejected.ok()).toBeFalsy();
  for (const status of ["PROCESSING", "SHIPPING", "DELIVERED"]) {
    const update = await request.patch(api + "/orders/" + order.id + "/status", { headers, data: { status, reason: "E2E order lifecycle" } });
    expect(update.ok()).toBeTruthy();
  }
  const returned = await request.post(api + "/orders/" + order.id + "/returns", {
    headers, data: {
      reason: "E2E return", idempotencyKey: randomUUID(),
      items: [{ orderItemId: order.items[0].id, quantity: 1 }],
    },
  });
  expect(returned.ok()).toBeTruthy();
});
