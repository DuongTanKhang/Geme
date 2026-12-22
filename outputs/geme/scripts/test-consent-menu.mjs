import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

// Isolated browser regression suite. All external requests are mocked or blocked.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(resolve(root, "package.json"))("@playwright/test");
const screenshots = process.env.CONSENT_TEST_SCREENSHOTS;
const mode = process.env.CONSENT_TEST_MODE || "both";
if (screenshots) mkdirSync(screenshots, { recursive: true });
const categories = [
  { id: "j", name: "Trang sức", slug: "trang-suc", kind: "JEWELRY", level: 1 },
  { id: "g", name: "Đá quý", slug: "da-quy", kind: "GEMSTONE", level: 1 },
  ...["Nhẫn", "Vòng Tay", "Charm"].map((name, i) => ({ id: "j" + i, name, slug: "j" + i, kind: "JEWELRY", parentId: "j", level: 2, sortOrder: i })),
  { id: "jc", name: "Vòng Kiềng", slug: "vong-kieng", kind: "JEWELRY", parentId: "j1", level: 3 },
  { id: "g1", name: "Ruby", slug: "ruby", kind: "GEMSTONE", parentId: "g", level: 2 },
  { id: "gc", name: "Ruby tròn", slug: "ruby-tron", kind: "GEMSTONE", parentId: "g1", level: 3 },
].map(item => ({ ...item, usage: "PRODUCT_CATEGORY", status: "ACTIVE" }));
const api = http.createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS" });
  res.end(JSON.stringify(req.url.includes("categories/public") ? categories : req.url.includes("settings") ? {} : []));
});
await new Promise(r => api.listen(35484, "127.0.0.1", r));
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3131"], {
  cwd: root, env: { ...process.env, NEXT_DIST_DIR: ".next-consent-review", GEME_SITE_URL: "https://geme.vn",
    GEME_API_BASE_URL: "http://127.0.0.1:35484/api/v1", NEXT_PUBLIC_API_BASE_URL: "http://127.0.0.1:35484/api/v1",
    NEXT_PUBLIC_GA4_MEASUREMENT_ID: ["openai", "none"].includes(mode) ? "" : "G-TEST123", NEXT_PUBLIC_CHATGPT_ADS_CONSENT_ENABLED: ["ga", "none"].includes(mode) ? "false" : "true",
    NEXT_PUBLIC_OPENAI_ADS_PIXEL_ID: "test-pixel", NEXT_TELEMETRY_DISABLED: "1" }, stdio: "pipe",
});
let logs = ""; child.stdout.on("data", d => logs += d); child.stderr.on("data", d => logs += d);
let browser;
const networkSummary = [];
async function contextFor(saved = {}, delayPixel = 0) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(values => {
    if (!sessionStorage.getItem("test-initialized")) {
      for (const [key, value] of Object.entries(values)) localStorage.setItem(key, value);
      sessionStorage.setItem("test-initialized", "1");
    }
  }, saved);
  const requests = [];
  context.on("close", () => {
    const counts = {};
    for (const request of requests) counts[request.path] = (counts[request.path] || 0) + 1;
    networkSummary.push({ counts, requestsWithAdConsent: requests.filter(r => r.body?.chatgptAdsConsent === "granted").length,
      requestsWithClickReference: requests.filter(r => Boolean(r.body?.oppref)).length });
  });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") {
      if (url.pathname.includes("/marketing/")) requests.push({ path: url.pathname, body: request.postDataJSON() });
      return route.continue();
    }
    if (url.hostname === "www.googletagmanager.com" && url.pathname.includes("/gtag/js")) {
      requests.push({ path: "ga-sdk" });
      return route.fulfill({ contentType: "application/javascript", body: "window.__testGaLoaded=true;" });
    }
    if (url.hostname === "bzrcdn.openai.com" && url.pathname.includes("oaiq")) {
      requests.push({ path: "openai-sdk" });
      if (delayPixel) await new Promise(r => setTimeout(r, delayPixel));
      try { return await route.fulfill({ contentType: "application/javascript", body:
        "window.__testPixelCalls=[];var q=window.oaiq&&window.oaiq.q||[];window.__testPixelCalls.push(...q);window.oaiq=function(){window.__testPixelCalls.push(Array.from(arguments))};" }); } catch { return; }
    }
    return route.abort();
  });
  return { context, requests, page: await context.newPage() };
}
try {
  for (let i = 0; i < 120; i++) {
    try { await fetch("http://127.0.0.1:3131/san-pham"); break; }
    catch { await new Promise(r => setTimeout(r, 300)); }
  }
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || "msedge", headless: true });
  const base = "http://127.0.0.1:3131";
  const gaKey = "geme-ga4-consent-v1", adsKey = "geme-chatgpt-ads-consent-v2";
  if (mode === "none") {
    const { context, page, requests } = await contextFor();
    await page.goto(base + "/san-pham"); await page.waitForTimeout(400);
    assert.equal(await page.locator(".geme-cookie-banner").count(), 0);
    assert.equal(await page.getByRole("button", { name: "Cài đặt cookie" }).count(), 0);
    assert.equal(requests.length, 0);
    await context.close(); console.log("no integrations passed");
  } else if (mode !== "both") {
    const { context, page, requests } = await contextFor();
    await page.goto(base + "/san-pham");
    await page.getByRole("button", { name: "Đồng ý", exact: true }).click();
    await page.waitForTimeout(600);
    assert.equal(await page.locator(".geme-cookie-banner").count(), 0);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), mode === "ga" ? adsKey : gaKey), null);
    assert.ok(requests.some(r => r.path === (mode === "ga" ? "ga-sdk" : "openai-sdk")));
    assert.ok(!requests.some(r => r.path === (mode === "ga" ? "openai-sdk" : "ga-sdk")));
    await context.close(); console.log("single integration", mode, "passed");
  } else {
  for (const width of [320, 390, 430, 768, 1024]) {
    const { context, page } = await contextFor({ [gaKey]: "denied", [adsKey]: "denied" });
    await page.setViewportSize({ width, height: 844 });
    await page.goto(base + "/san-pham");
    if (width < 1024) {
      await page.getByRole("button", { name: "Mở menu" }).click();
      await page.getByRole("button", { name: "SHOP" }).click();
      const grid = page.locator(".mobile-shop-menu .shop-mega-grid");
      await grid.waitFor();
      const styles = await grid.evaluate(el => ({
        min: getComputedStyle(el).minHeight, align: getComputedStyle(el).alignItems,
        overflow: getComputedStyle(el.querySelector(".shop-mega-links")).overflowY,
        max: getComputedStyle(el.querySelector(".shop-mega-links")).maxHeight,
        height: el.getBoundingClientRect().height,
      }));
      assert.equal(styles.min, "0px"); assert.equal(styles.align, "start");
      assert.equal(styles.overflow, "visible"); assert.equal(styles.max, "none");
      const section = grid.locator(".shop-mega-section").first();
      const toggle = section.getByRole("button", { name: "Danh mục con của Vòng Tay" });
      await toggle.click(); await section.getByRole("link", { name: "Vòng Kiềng" }).waitFor();
      assert.equal(await toggle.getAttribute("aria-expanded"), "true");
      await toggle.click(); assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      const ruby = grid.getByRole("button", { name: "Danh mục con của Ruby" });
      await ruby.click(); await grid.getByRole("link", { name: "Ruby tròn" }).waitFor(); await ruby.click();
      assert.equal(await section.getByRole("link", { name: "Vòng Tay", exact: true }).getAttribute("href"), "/san-pham?danh-muc=j1");
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      if (width === 390 && screenshots) await page.screenshot({ path: resolve(screenshots, "menu-after-390.png") });
      await page.getByRole("button", { name: "Đóng menu" }).click();
    } else {
      assert.equal(await page.locator(".mobile-nav-layer").count(), 0);
      assert.equal(await page.locator(".shop-mega-grid").first().evaluate(el => getComputedStyle(el).minHeight), "420px");
    }
    await context.close(); console.log("menu", width, "passed");
  }
  {
    const { context, page, requests } = await contextFor();
    await page.goto(base + "/san-pham");
    await page.getByRole("heading", { name: "Cookie và quyền riêng tư" }).waitFor();
    assert.equal(await page.locator(".geme-cookie-banner input").count(), 0);
    assert.equal(requests.length, 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("geme-marketing-visitor-v1")), null);
    await page.getByRole("button", { name: "Chỉ dùng cookie cần thiết" }).click();
    await page.reload(); await page.waitForTimeout(400);
    assert.equal(await page.locator(".geme-cookie-banner").count(), 0);
    assert.deepEqual(await page.evaluate(([a,b]) => [localStorage.getItem(a), localStorage.getItem(b)], [gaKey,adsKey]), ["denied","denied"]);
    assert.equal(requests.length, 0);
    await page.getByRole("button", { name: "Cài đặt cookie" }).first().click();
    await page.getByLabel("Phân tích lượt truy cập · Google Analytics").check();
    await page.getByRole("button", { name: "Lưu tùy chọn" }).click();
    await page.waitForTimeout(800);
    assert.ok(requests.some(r => r.path === "ga-sdk"));
    assert.ok(!requests.some(r => r.path === "openai-sdk"));
    assert.ok(!requests.some(r => r.body?.oppref || r.body?.chatgptAdsConsent));
    await context.close(); console.log("deny, reload, analytics-only passed");
  }
  {
    const { context, page, requests } = await contextFor({ [gaKey]: "denied" });
    await page.goto(base + "/san-pham?oppref=test-click");
    await page.getByRole("heading", { name: "Cookie và quyền riêng tư" }).waitFor();
    await page.getByRole("button", { name: "Tùy chỉnh và xem chi tiết" }).click();
    assert.equal(await page.getByLabel("Phân tích lượt truy cập · Google Analytics").isChecked(), false);
    await page.getByLabel("Đo hiệu quả quảng cáo · OpenAI").check();
    await page.getByRole("button", { name: "Lưu tùy chọn" }).click();
    await page.waitForTimeout(800);
    assert.ok(requests.some(r => r.path === "openai-sdk"));
    assert.ok(!requests.some(r => r.path === "ga-sdk"));
    assert.ok(requests.some(r => r.body?.oppref === "test-click"));
    await page.reload(); await page.waitForTimeout(300);
    assert.equal(await page.locator(".geme-cookie-banner").count(), 0);
    await context.close(); console.log("OpenAI-only, old mixed choices passed");
  }
  {
    const { context, page, requests } = await contextFor({}, 1500);
    await page.goto(base + "/san-pham?oppref=test-click");
    await page.getByRole("button", { name: "Đồng ý cả hai" }).click();
    await page.getByRole("button", { name: "Cài đặt cookie" }).first().click();
    await page.getByLabel("Phân tích lượt truy cập · Google Analytics").uncheck();
    await page.getByLabel("Đo hiệu quả quảng cáo · OpenAI").uncheck();
    await page.getByRole("button", { name: "Lưu tùy chọn" }).click();
    await page.waitForTimeout(1800);
    assert.ok(requests.some(r => r.path.endsWith("ads-consent-revoke")));
    assert.equal(await page.evaluate(() => window.__gemeOpenaiPixelActive), false);
    assert.equal(await page.evaluate(() => localStorage.getItem("geme-marketing-visitor-v1")), null);
    assert.equal(await page.evaluate(() => document.cookie.includes("geme_mkt_session")), false);
    const count = requests.filter(r => r.path.includes("/marketing/")).length;
    await page.goto(base + "/san-pham?oppref=after-revoke"); await page.waitForTimeout(300);
    assert.equal(requests.filter(r => r.path.includes("/marketing/")).length, count);
    await context.close(); console.log("both, revoke, delayed SDK passed");
  }
  {
    const { context, page, requests } = await contextFor();
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "geme-chatgpt-ads-consent-v2") throw new Error("Storage blocked");
        return original.call(this, key, value);
      };
    });
    await page.goto(base + "/san-pham");
    await page.getByRole("button", { name: "Đồng ý cả hai" }).click();
    await page.getByText("Không lưu được lựa chọn trên thiết bị.", { exact: false }).waitFor();
    await page.waitForTimeout(500);
    assert.ok(!requests.some(r => r.path === "ga-sdk" || r.path === "openai-sdk" || r.path.endsWith("page-view")));
    await context.close(); console.log("storage failure fail-closed passed");
  }
  {
    const { context, page, requests } = await contextFor();
    await page.goto(base + "/san-pham");
    await page.getByRole("button", { name: "Đồng ý cả hai" }).click();
    const second = await context.newPage();
    await second.goto(base + "/san-pham");
    await second.getByRole("button", { name: "Cài đặt cookie" }).first().click();
    await second.keyboard.press("Escape");
    assert.equal(await second.locator("dialog[open]").count(), 0);
    await second.getByRole("button", { name: "Cài đặt cookie" }).first().click();
    await second.getByLabel("Đo hiệu quả quảng cáo · OpenAI").uncheck();
    await second.getByRole("button", { name: "Lưu tùy chọn" }).click();
    await page.waitForFunction(() => window.__gemeOpenaiPixelActive === false);
    assert.equal(await page.evaluate(key => localStorage.getItem(key), adsKey), "denied");
    await context.close(); console.log("cross-tab withdrawal and dialog keyboard passed");
  }
  {
    const { context, page } = await contextFor();
    await page.goto(base + "/dang-ky");
    await page.getByRole("button", { name: "Đồng ý cả hai" }).click();
    assert.equal(await page.locator("#google-ads-consent").isChecked(), false);
    await context.close(); console.log("registration Google Ads consent remains separate passed");
  }
  }
  console.log("All consent and menu browser checks passed.");
  if (process.env.CONSENT_TEST_NETWORK_REPORT) {
    writeFileSync(process.env.CONSENT_TEST_NETWORK_REPORT, JSON.stringify({ mode, contexts: networkSummary }, null, 2));
  }
} catch (error) { console.error(logs.slice(-3000)); throw error; }
finally {
  if (browser) await browser.close();
  if (child.pid && child.exitCode === null) {
    if (process.platform === "win32") { try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} }
    else child.kill();
  }
  api.close();
}
