import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
let status = "DRAFT", content = "";
const api = http.createServer((req, res) => {
  const path = req.url || "";
  res.setHeader("content-type", "application/json");
  if (path.includes("/policies/public/")) return res.end(JSON.stringify({
    slug: "dieu-khoan-su-dung", title: "Điều khoản sử dụng", status, content
  }));
  if (path.includes("/settings/public")) return res.end(JSON.stringify({
    footerContent: { aboutLinks: [{ label: "Điều khoản sử dụng", href: "/ve-geme" }] }
  }));
  res.end("[]");
});
await new Promise(resolve => api.listen(35484, "127.0.0.1", resolve));
const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "--hostname", "127.0.0.1", "--port", "3132"], {
  cwd: resolve(dirname(fileURLToPath(import.meta.url)), ".."), env: { ...process.env, NEXT_DIST_DIR: ".next-policy-dev-review", GEME_API_BASE_URL: "http://127.0.0.1:35484/api/v1", NEXT_PUBLIC_API_BASE_URL: "http://127.0.0.1:35484/api/v1", GEME_SITE_URL: "https://geme.vn", NEXT_TELEMETRY_DISABLED: "1" }, stdio: "ignore"
});
try {
  const base = "http://127.0.0.1:3132";
  for (let i = 0; i < 100; i++) {
    try { await fetch(base + "/chinh-sach/dieu-khoan-su-dung"); break; }
    catch { await new Promise(resolve => setTimeout(resolve, 200)); }
  }
  const draft = await (await fetch(base + "/chinh-sach/dieu-khoan-su-dung")).text();
  assert.match(draft, /Bản nháp, chưa công bố/);
  assert.match(draft, /noindex/);
  status = "PUBLISHED"; content = "## Tiêu đề thử\n\n- Mục một\n- Mục hai\n\n[Chính sách](/chinh-sach/mua-hang)\n\n<script>alert(1)</script>";
  const publishedResponse = await fetch(base + "/chinh-sach/dieu-khoan-su-dung");
  const published = await publishedResponse.text();
  assert.equal(publishedResponse.status, 200);
  assert.match(published, /Tiêu đề thử/);
  assert.match(published, /<li>Mục một<\/li>/);
  assert.match(published, /href="\/chinh-sach\/mua-hang"/);
  assert.match(published, /href="\/chinh-sach\/dieu-khoan-su-dung"/);
  assert.doesNotMatch(published, /<script>alert\(1\)<\/script>/);
  content = "Nội dung cập nhật";
  assert.match(await (await fetch(base + "/chinh-sach/dieu-khoan-su-dung")).text(), /Nội dung cập nhật/);
  assert.equal((await fetch(base + "/chinh-sach/khong-ton-tai")).status, 404);
  console.log("Mock storefront: draft noindex, published, safe markup, footer, update, unknown 404 passed");
} finally {
  if (process.platform === "win32") { try { execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", timeout: 5000 }); } catch { child.kill(); } }
  else child.kill();
  api.closeAllConnections();
  api.close();
}
process.exit(0);
