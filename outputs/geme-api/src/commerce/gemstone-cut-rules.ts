import { BadRequestException } from "@nestjs/common";
import { gemstoneCaratSkuToken, gemstoneSizeSkuToken, gemstoneQualitySkuToken } from "./commerce-helpers.js";

export type GemstoneCutRule = { id: string; code: string; name: string };
export const defaultGemstoneCutRules: GemstoneCutRule[] = [
  { id: "A", code: "A", name: "Tròn" }, { id: "H", code: "H", name: "Tim" },
  { id: "O", code: "O", name: "Oval" }, { id: "R", code: "R", name: "Chủ nhật" },
  { id: "C", code: "C", name: "Cus" }, { id: "T", code: "T", name: "Tam giác" },
  { id: "M", code: "M", name: "Eclip" },
];
export function validateGemstoneCutRules(value: unknown): GemstoneCutRule[] {
  if (!Array.isArray(value) || value.length > 200) throw new BadRequestException("Danh sách kiểu cắt không hợp lệ.");
  const ids = new Set<string>(), codes = new Set<string>(), names = new Set<string>();
  return value.map((row: any) => {
    const id = String(row?.id || "").trim(), code = String(row?.code || "").trim().toUpperCase(), name = String(row?.name || "").trim();
    const normalized = name.toLocaleLowerCase("vi");
    if (!/^[A-Za-z0-9-]{1,64}$/.test(id) || !/^[A-Z0-9]{1,8}$/.test(code) || !name || name.length > 40 || ids.has(id) || codes.has(code) || names.has(normalized))
      throw new BadRequestException("Kiểu cắt cần tên và mã chữ/số duy nhất (1–8 ký tự).");
    ids.add(id); codes.add(code); names.add(normalized);
    return { id, code, name };
  });
}
export function gemstoneSizeValue(mode: unknown, first?: unknown, second?: unknown): string {
  if (mode === "FREE") return "FREE";
  const parse = (value: unknown) => {
    const text = String(value ?? "").trim().replace(",", ".");
    if (!/^\d{1,4}(?:\.\d{1,3})?$/.test(text) || Number(text) <= 0) throw new BadRequestException("Kích thước phải lớn hơn 0 mm, tối đa 3 số thập phân.");
    return String(Number(text));
  };
  if (mode === "DIAMETER") return `D${parse(first)}MM`;
  if (mode === "WIDTH_HEIGHT") return `${parse(first)}X${parse(second)}MM`;
  throw new BadRequestException("Chọn kiểu nhập size cho đá quý.");
}
export function codedGemstoneSkuSuffix(code: string, size: string, pricingMode: string, carat: string, quality: string) {
  const base = `C${code}${size === "FREE" ? "" : `S${gemstoneSizeSkuToken(size)}`}`;
  if (pricingMode === "GEMSTONE_CARAT") return `${base}CT${gemstoneCaratSkuToken(carat)}`;
  if (pricingMode === "GEMSTONE_CARAT_AND_QUALITY") return `${base}CT${gemstoneCaratSkuToken(carat)}Q${gemstoneQualitySkuToken(quality)}`;
  return base;
}
