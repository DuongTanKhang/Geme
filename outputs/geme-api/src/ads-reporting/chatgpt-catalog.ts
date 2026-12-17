import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { BadRequestException, ServiceUnavailableException } from "@nestjs/common";

export const catalogKinds = ["JEWELRY", "OTHER", "GEMSTONE"] as const;
export type CatalogSelection = {
  mode: "all" | "selected";
  kinds: typeof catalogKinds[number][];
  categoryIds: string[];
  productIds: string[];
  excludedProductIds: string[];
};
export const emptyCatalogSelection = (): CatalogSelection => ({ mode: "selected", kinds: [], categoryIds: [], productIds: [], excludedProductIds: [] });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function catalogFeedId(value: string) {
  if (!/^[A-Za-z0-9._~-]{1,80}$/.test(value)) throw new BadRequestException("Mã nguồn sản phẩm không hợp lệ.");
  return value;
}
export function parseCatalogSelection(value: unknown): CatalogSelection {
  if (!value || typeof value !== "object") throw new BadRequestException("Thiếu lựa chọn sản phẩm.");
  const input = value as Record<string, unknown>;
  if (input.mode !== "all" && input.mode !== "selected") throw new BadRequestException("Chọn phạm vi sản phẩm.");
  const ids = (key: string) => {
    const raw = input[key];
    if (!Array.isArray(raw) || raw.length > 5000 || raw.some((id) => typeof id !== "string" || !uuid.test(id))) throw new BadRequestException("Danh sách mã sản phẩm hoặc danh mục không hợp lệ.");
    return [...new Set(raw as string[])];
  };
  if (!Array.isArray(input.kinds) || input.kinds.some((kind) => !catalogKinds.includes(kind as never))) throw new BadRequestException("Loại sản phẩm không hợp lệ.");
  const result: CatalogSelection = { mode: input.mode, kinds: [...new Set(input.kinds)] as CatalogSelection["kinds"], categoryIds: ids("categoryIds"), productIds: ids("productIds"), excludedProductIds: ids("excludedProductIds") };
  if (result.productIds.some((id) => result.excludedProductIds.includes(id))) throw new BadRequestException("Một sản phẩm không thể vừa chọn vừa loại trừ.");
  return result;
}
export function catalogKey() {
  const key = Buffer.from(process.env.OPENAI_ADS_CREDENTIAL_ENCRYPTION_KEY?.trim() || "", "base64");
  if (key.length !== 32) throw new ServiceUnavailableException("Máy chủ chưa cấu hình khóa bảo vệ nguồn sản phẩm ChatGPT Ads.");
  return key;
}
export function sealCatalogData(value: unknown) {
  const iv = randomBytes(12); const cipher = createCipheriv("aes-256-gcm", catalogKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString("base64url")).join(".");
}
export function openCatalogData<T>(value: string): T {
  const [iv, tag, data] = value.split(".");
  const cipher = createDecipheriv("aes-256-gcm", catalogKey(), Buffer.from(iv, "base64url"));
  cipher.setAuthTag(Buffer.from(tag, "base64url"));
  return JSON.parse(Buffer.concat([cipher.update(Buffer.from(data, "base64url")), cipher.final()]).toString("utf8")) as T;
}
export const catalogSyncProvider = "openai_ads_catalog_sync";
export function isFilteredCatalog(selection: CatalogSelection) {
  return selection.mode === "selected" && Boolean(selection.kinds.length || selection.categoryIds.length || selection.productIds.length);
}
export function catalogSignature(feedId: string, nonce: string) {
  return createHmac("sha256", catalogKey()).update(`geme-chatgpt-catalog-v1:${catalogFeedId(feedId)}:${nonce}`).digest("base64url");
}
export function validCatalogSignature(feedId: string, signature: string, nonce: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(signature) || !/^[A-Za-z0-9._~-]{1,80}$/.test(feedId)) return false;
  const expected = Buffer.from(catalogSignature(feedId, nonce));
  return timingSafeEqual(expected, Buffer.from(signature));
}
export function csvCell(value: unknown) {
  const s = String(value ?? "");
  return /[\r\n",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
