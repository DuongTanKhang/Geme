import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "bcryptjs";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { seedCollectionFixtures } from "./e2e-collections.mjs";

// Never seed or start the application against a non-test database.
const url = new URL(process.env.DATABASE_URL || "invalid:");
if (process.env.RUN_POSTGRES_INTEGRATION_TESTS !== "1" ||
    !["127.0.0.1", "localhost"].includes(url.hostname) ||
    url.pathname !== "/geme_e2e_ci") throw new Error("Dedicated local E2E database required.");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const store = path.join(root, "geme");
const api = path.join(root, "geme-api");
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) });
try {
  if (await db.product.count() || await db.adminUser.count() || await db.category.count()) {
    throw new Error("E2E database must be empty.");
  }
  const category = await db.category.create({ data: { name: "Nhẫn thử nghiệm", slug: "nhan-e2e", kind: "JEWELRY" } });
  await db.product.createMany({ data: [
    { id: "00000000-0000-4000-8000-000000000001", sku: "E2E-ACTIVE", slug: "nhan-e2e", name: "Nhẫn thử nghiệm", kind: "JEWELRY", categoryId: category.id, status: "ACTIVE", price: 100000, stock: 5, isNew: true },
    { id: "00000000-0000-4000-8000-000000000002", sku: "E2E-DRAFT", slug: "nhan-e2e-draft", name: "Nhẫn bản nháp", kind: "JEWELRY", categoryId: category.id, status: "DRAFT", price: 100000, stock: 5 },
    ...Array.from({ length: 7 }, (_, index) => ({ id: `00000000-0000-4000-8000-${String(index + 3).padStart(12, "0")}`, sku: `E2E-RAIL-${index}`, slug: `nhan-rail-e2e-${index}`, name: `Nhẫn rail thử nghiệm ${index}`, kind: "JEWELRY", categoryId: category.id, status: "ACTIVE", price: 100000, stock: 5, isNew: true })),
  ] });
  await db.product.create({ data: {
    id: "00000000-0000-4000-8000-000000000100", sku: "E2E-GALLERY", slug: "gallery-e2e",
    name: "Sản phẩm gallery thử nghiệm", kind: "JEWELRY", categoryId: category.id,
    status: "ACTIVE", price: 100000, stock: 5,
    images: { create: [
      { url: "/images/home/geme/01-hero-opal.webp", alt: "Ảnh thử nghiệm 1", sortOrder: 0, isPrimary: true },
      { url: "/images/geme-ring-editorial.png", alt: "Ảnh thử nghiệm 2", sortOrder: 1 },
      { url: "/images/errors/geme-404-ring.webp", alt: "Ảnh thử nghiệm 3", sortOrder: 2 },
    ] },
    variants: { create: [
      { optionKey: "A", quality: "A", sku: "E2E-GALLERY-A", price: 100000, stock: 5, sortOrder: 0,
        imageUrls: ["/images/home/geme/01-hero-opal.webp", "/images/geme-ring-editorial.png"] },
      { optionKey: "B", quality: "B", sku: "E2E-GALLERY-B", price: 100000, stock: 5, sortOrder: 1,
        imageUrls: ["/images/errors/geme-404-ring.webp"] },
    ] },
  } });
  await db.adminUser.create({ data: { email: "admin@example.invalid", displayName: "E2E Admin", role: "SUPER_ADMIN", passwordHash: await hash("e2e-test-only-password", 10) } });
  await db.blogPost.create({ data: { slug: "cam-nang-da-quy", title: "Cẩm nang đá quý thử nghiệm", content: "Nội dung thử nghiệm.", status: "PUBLISHED", publishedAt: new Date() } });
  await seedCollectionFixtures(db, url.href);
} finally {
  await db.$disconnect();
}

// Do not inherit integration credentials or production .env files.
const env = {
  PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP,
  HOME: process.env.HOME, NODE_ENV: "test", DATABASE_URL: url.href,
  ADMIN_AUTH_JWT_SECRET: randomBytes(32).toString("hex"), PORT: "4400",
  CORS_ORIGINS: "http://127.0.0.1:3411", GEME_SITE_URL: "https://geme.vn",
  GEME_API_BASE_URL: "http://127.0.0.1:4400/api/v1", NEXT_PUBLIC_API_BASE_URL: "/api/v1",
  ...(process.env.NEXT_DIST_DIR ? { NEXT_DIST_DIR: process.env.NEXT_DIST_DIR } : {}),
};
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill();
  process.exit(code);
}
function launch(args, cwd, extraEnv = {}) {
  const child = spawn(process.execPath, args, { cwd, env:{...env,...extraEnv}, stdio: "ignore", windowsHide: true });
  children.push(child);
  child.on("error", () => stop(1));
  child.on("exit", () => stop(1));
}
process.on("SIGTERM", () => stop(0));
process.on("SIGINT", () => stop(0));
launch([path.join(api, "dist/main.js")], mkdtempSync(path.join(tmpdir(), "geme-e2e-")));
let ready = false;
for (let attempt = 0; attempt < 120; attempt++) {
  try {
    const response = await fetch("http://127.0.0.1:4400/api/v1/categories/public", { signal: AbortSignal.timeout(1000) });
    if (response.ok) { ready = true; break; }
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 500));
}
if (!ready) stop(1);
launch([path.join(store, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", "3411"], store);
if(process.env.RUN_LOOK_ADMIN_E2E==="1") {
  if(process.env.RUN_LOOK_E2E!=="1") throw new Error("Look fixtures required.");
  const admin=path.join(root,"geme-admin");
  const previewEnv={NODE_ENV:"development",NEXT_DIST_DIR:".next-look-dev",
    COLLECTION_PREVIEW_FRAME_ORIGINS:"http://localhost:3412",
    NEXT_PUBLIC_COLLECTION_ADMIN_ORIGINS:"http://localhost:3412",
    NEXT_PUBLIC_GEME_STOREFRONT_URL:"http://127.0.0.1:3413"};
  launch([path.join(store,"node_modules/next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port","3413"],store,previewEnv);
  launch([path.join(admin,"node_modules/next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port","3412"],admin,previewEnv);
}
