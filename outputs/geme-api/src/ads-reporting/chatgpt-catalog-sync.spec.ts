import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { BadRequestException } from "@nestjs/common";
import { ChatgptCatalogSyncService, availabilityCatalogRows, catalogSyncDue } from "./chatgpt-catalog-sync.service.js";
import { catalogSyncProvider, openCatalogData, sealCatalogData } from "./chatgpt-catalog.js";
import { parseCatalogSftpUri, sshFingerprint, writeCatalogFile } from "./chatgpt-catalog-sftp.js";

const selection = { mode: "selected", kinds: ["JEWELRY"], categoryIds: [], productIds: [], excludedProductIds: [] };
const fingerprint = "SHA256:" + "A".repeat(43);
const access = { uri: "sftp://user@files.example.com:2222/", password: "test-password", fingerprint };
const row = (id: string, stock = "in_stock") => [id, "Tên", "Mô tả", "https://geme.vn/p", "GEME", "https://geme.vn/i", "100 VND", stock, "GEME", "https://geme.vn", "https://geme.vn/returns", "VN", "VN", "false", "false", "true"];
const originalEnvironment = { node: process.env.NODE_ENV, redis: process.env.REDIS_URL };
before(() => { process.env.NODE_ENV = "test"; delete process.env.REDIS_URL; });
after(() => {
  if (originalEnvironment.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalEnvironment.node;
  if (originalEnvironment.redis === undefined) delete process.env.REDIS_URL; else process.env.REDIS_URL = originalEnvironment.redis;
});

test("SFTP addresses and fingerprints are constrained", () => {
  assert.deepEqual(parseCatalogSftpUri(access.uri), { host: "files.example.com", port: 2222, username: "user" });
  for (const uri of ["sftp://user:secret@files.example.com/", "sftp://user@127.0.0.1/", "sftp://user@localhost/", "https://user@files.example.com/", "sftp://user@files.example.com/private"]) {
    assert.throws(() => parseCatalogSftpUri(uri));
  }
  assert.match(sshFingerprint("ab".repeat(32)), /^SHA256:[A-Za-z0-9+/]{43}$/);
  assert.equal(sshFingerprint("bad"), "");
});

test("SFTP writes the catalog directly to the documented root filename", async () => {
  const writes: string[] = [];
  const transport = {
    writeFile: (path: string, data: Buffer, cb: Function) => { writes.push(path + ":" + data.toString()); cb(); },
  };
  await new Promise<void>((resolve, reject) => writeCatalogFile(transport as never, "selected CSV", (error) => error ? reject(error) : resolve()));
  assert.deepEqual(writes, ["catalog.csv:selected CSV"]);
});

test("SFTP reports a failed direct write", async () => {
  const transport = { writeFile: (_path: string, _data: Buffer, cb: Function) => cb(Error("denied")) };
  await assert.rejects(() => new Promise<void>((resolve, reject) => writeCatalogFile(transport as never, "CSV", (e) => e ? reject(e) : resolve())));
});

test("sync schedule checks changed selections, retries errors and ignores disabled sources", () => {
  const now = Date.now();
  const config = { access, enabled: true, lastCheckAt: new Date(now - 60_000).toISOString() };
  assert.equal(catalogSyncDue(config, now), false);
  assert.equal(catalogSyncDue(config, now, now), true);
  assert.equal(catalogSyncDue({ ...config, lastCheckAt: new Date(now - 16 * 60_000).toISOString() }, now), true);
  assert.equal(catalogSyncDue({ ...config, error: "retry", lastCheckAt: new Date(now - 121_000).toISOString() }, now), true);
  assert.equal(catalogSyncDue({ ...config, enabled: false }, now, now), false);
});

test("only saved filtered offers are sent; empty or unfiltered scopes stop safely", async () => {
  const previous = process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
  process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 8).toString("base64");
  try {
    let stored = sealCatalogData({ access, fingerprint, enabled: true });
    let selected: any = selection;
    let offers = 1;
    let invalid = false;
    let csv = "item_id,price\r\nSKU-SELECTED,100 VND\r\n";
    const uploads: string[] = [];
    const db = { adminIntegrationSecret: {
      findUnique: async () => ({ encryptedValue: stored }),
      upsert: async ({ create, update }: any) => { assert.equal(create.provider, catalogSyncProvider); stored = update.encryptedValue; },
    } };
    const catalog = { configuration: async () => ({ selection: selected }), export: async (scope: any) => {
      if (invalid) throw new BadRequestException("Trùng mã sản phẩm SKU-1.");
      assert.deepEqual(scope, selected); return { csv, offers };
    } };
    const ads = { catalogFeedSettings: async () => ({ is_full_refresh: true }),
      catalogFeedUploadStatus: async () => ({ state: "not_found" }), catalogFeedProgress: async () => ({ state: "unavailable" }) };
    const service = new ChatgptCatalogSyncService(db as never, catalog as never, ads as never);
    (service as any).sftp = async (_access: unknown, operation: string, body: string) => { assert.equal(operation, "upload"); uploads.push(body); return fingerprint; };
    await service.sync("fd_test");
    assert.deepEqual(uploads, [csv]);
    assert.equal(openCatalogData<any>(stored).lastOffers, 1);
    await service.sync("fd_test");
    assert.equal(uploads.length, 1);
    csv = "item_id,price\r\nSKU-SELECTED,200 VND\r\n";
    await service.sync("fd_test");
    assert.equal(uploads.length, 2);
    selected = { ...selection, mode: "all" };
    await assert.rejects(() => service.sync("fd_test"));
    selected = selection; offers = 0;
    await assert.rejects(() => service.sync("fd_test"));
    assert.equal(uploads.length, 2);
    assert.match(openCatalogData<any>(stored).error, /rỗng/);
    offers = 1; invalid = true;
    await assert.rejects(() => service.sync("fd_test"));
    assert.match(openCatalogData<any>(stored).error, /Trùng mã sản phẩm SKU-1/);
    assert.equal("access" in await service.status("fd_test"), false);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = previous;
  }
});

test("does not upload when OpenAI full replacement is disabled", async () => {
  const previous = process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
  process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
  try {
    let stored = sealCatalogData({ access, fingerprint, enabled: true });
    const db = { adminIntegrationSecret: { findUnique: async () => ({ encryptedValue: stored }),
      upsert: async ({ update }: any) => { stored = update.encryptedValue; } } };
    const catalog = { configuration: async () => ({ selection }), export: async () => ({ csv: "selected", offers: 1 }) };
    const service = new ChatgptCatalogSyncService(db as never, catalog as never, { catalogFeedSettings: async () => ({ is_full_refresh: false }) } as never);
    (service as any).sftp = async () => { throw Error("Must not upload"); };
    await assert.rejects(() => service.sync("fd_test"));
    assert.match(openCatalogData<any>(stored).error, /thay toàn bộ/);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = previous;
  }
});

test("availability sync marks removed items ineligible and restores reselected items", () => {
  const first = availabilityCatalogRows([], [row("A"), row("B")]);
  const second = availabilityCatalogRows(first.knownRows, [row("B")]);
  assert.equal(second.rows[0][7], "out_of_stock");
  assert.equal(second.rows[0][15], "false");
  assert.equal(second.rows[1][15], "true");
  const restored = availabilityCatalogRows(second.knownRows, [row("A"), row("B")]);
  assert.equal(restored.rows[0][7], "in_stock");
  assert.equal(restored.rows[0][15], "true");
  assert.throws(() => availabilityCatalogRows([], [row("A"), row("A")]));
});

test("availability sync preserves attempted items on failure and blocks foreign feed data", async () => {
  const previous = process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
  process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    let stored = sealCatalogData({ access, fingerprint, enabled: true, mode: "availability" });
    let current = [row("A"), row("B")];
    let remote: string[] = [];
    let fail = true;
    const uploads: string[] = [];
    const db = { adminIntegrationSecret: { findUnique: async () => ({ encryptedValue: stored }),
      upsert: async ({ update }: any) => { stored = update.encryptedValue; } } };
    const catalog = { configuration: async () => ({ selection }), export: async () => ({
      csv: "unused", offers: current.length, rows: current,
    }) };
    const ads = { inspectCatalogFeed: async () => ({ settings: { is_full_refresh: false },
      feed: { hosted_url_configured: false, sftp_configured: true }, itemIds: remote, hasUploads: remote.length > 0 }) };
    const service = new ChatgptCatalogSyncService(db as never, catalog as never, ads as never);
    (service as any).sftp = async (_access: unknown, _op: string, csv: string) => {
      if (fail) throw Error("upload failed"); uploads.push(csv);
    };
    await assert.rejects(() => service.sync("fd_test"));
    assert.deepEqual(openCatalogData<any>(stored).knownRows.map((r: string[]) => r[0]), ["A", "B"]);
    fail = false; current = [row("B")]; remote = ["A"];
    await service.sync("fd_test");
    assert.match(uploads[0], /A,.*out_of_stock.*false/);
    remote = ["FOREIGN"]; current = [row("B"), row("C")];
    await assert.rejects(() => service.sync("fd_test"));
    assert.equal(uploads.length, 1);
    assert.match(openCatalogData<any>(stored).error, /ngoài GEME/);
  } finally {
    if (previous === undefined) delete process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = previous;
  }
});

test("status distinguishes OpenAI processing from a successful SFTP transfer", async () => {
  const previous = process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
  process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  try {
    const stored = sealCatalogData({ access, fingerprint, enabled: true, mode: "availability", lastOffers: 655 });
    const db = { adminIntegrationSecret: { findUnique: async () => ({ encryptedValue: stored }) } };
    let fail = false;
    const ads = { catalogFeedProgress: async () => ({ state: "found", items: 57, products: 57, ready: 53 }), catalogFeedUploadStatus: async () => {
      if (fail) throw Error("offline");
      return { state: "found", status: "completed", accepted: 655, rejected: 0 };
    } };
    const service = new ChatgptCatalogSyncService(db as never, {} as never, ads as never);
    assert.equal((await service.status("fd_test") as any).openaiUpload.accepted, 655);
    assert.equal((await service.status("fd_test") as any).openaiFeed.ready, 53);
    fail = true;
    assert.equal((await service.status("fd_test") as any).openaiUpload.state, "unavailable");
  } finally {
    if (previous === undefined) delete process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY;
    else process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY = previous;
  }
});
