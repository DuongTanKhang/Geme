import { BadRequestException } from "@nestjs/common";
import { usesPhysicalItemInventory } from "./physical-item-inventory.js";

type Input = Record<string, any>;

export const slugify = (value: string) => String(value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `item-${Date.now()}`;
export const gemstoneSizeSkuToken = (value: string) => value.trim().toLocaleUpperCase("en").replace(/([0-9])[.,]([0-9])/g, "$1P$2").replace(/[^A-Z0-9]/g, "");
export const gemstoneCutSkuToken = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "");
export const gemstoneOptionKey = (cut: string, size: string, carat: string, gemstoneQuality: string) => carat || gemstoneQuality
  ? `${cut}::${size}::${carat}::${gemstoneQuality}`
  : `${cut}::${size}`;
export const gemstoneCaratSkuToken = (value: string) => value.trim().replace(/([0-9])[.,]([0-9])/g, "$1P$2").replace(/[^0-9A-Za-z]/g, "").toLocaleUpperCase("en");
export const gemstoneQualitySkuToken = (value: string) => gemstoneCutSkuToken(value).slice(0, 16);
export const bangleShapeLabel = (value: unknown) => ({ ROUND: "Tròn", OVAL: "Oval", SQUARE: "Vuông" } as Record<string, string>)[String(value || "").trim().toLocaleUpperCase("en")] || "";
// The supplier's quality code is independent of the displayed quality (e.g. 31 = 3A).
export const bangleQualityCodeSku = (productSku: string, code: unknown, beadSize: unknown) => {
  const qualityCode = String(code || "").trim();
  const parts = qualityCode.match(/^([ORS]?)(\d{1,6})$/);
  const size = String(beadSize || "").trim().match(/^(\d{1,2})(?:\s*MM)?$/i)?.[1];
  if (qualityCode === "A" && size && Number(size) >= 1 && Number(size) <= 99) {
    const sku = `${productSku}${Number(size)}`;
    if (sku.length > 64) throw new BadRequestException("Mã SKU vượt quá 64 ký tự.");
    return sku;
  }
  if (!parts || (parts[1] && productSku !== "NSBLN") || !size || Number(size) < 1 || Number(size) > 99)
    throw new BadRequestException("Kiềng cần mã chất lượng theo file sỉ và size 1–99 mm.");
  const sku = `${parts[1] ? "NSB" + parts[1] + "LN" : productSku}${parts[2]}S${Number(size)}`;
  if (sku.length > 64) throw new BadRequestException("Mã SKU vượt quá 64 ký tự.");
  return sku;
};
export const bangleVariantSku = (productSku: string, shape: unknown, quality: unknown, beadSize: unknown) => {
  const shapeToken = ({ ROUND: "R", OVAL: "O", SQUARE: "SQ" } as Record<string, string>)[String(shape || "").trim().toLocaleUpperCase("en")];
  const gradeText = String(quality || "").trim().toLocaleUpperCase("en");
  const grade = gradeText === "A" ? 1 : Number(gradeText.match(/^(\d{1,2})A$/)?.[1]);
  const sizeText = String(beadSize || "").trim().match(/^(\d{1,2})(?:\s*MM)?$/i)?.[1];
  const size = Number(sizeText);
  if (!shapeToken || !Number.isInteger(grade) || grade < 1 || grade > 99 || !sizeText || size < 1 || size > 99) {
    throw new BadRequestException("Mỗi biến thể kiềng cần dáng tròn/oval/vuông, chất lượng A/2A… và size 1–99 mm.");
  }
  const sku = `${productSku}${shapeToken}${String(grade).padStart(2, "0")}S${size}`;
  if (sku.length > 64) throw new BadRequestException("Mã SKU vượt quá 64 ký tự.");
  return sku;
};
export const bangleVariantIssue = (productSku: string, variant: Input) => {
  const sku = String(variant.sku || "").trim();
  const shape = String(variant.shape || "").trim().toLocaleUpperCase("en");
  const quality = String(variant.quality || "").trim().toLocaleUpperCase("en");
  const beadSize = String(variant.beadSize || "").trim();
  // New supplier format. Keep the legacy branch below for records awaiting migration.
  if (!shape) {
    const formMatch = productSku === "NSBLN" ? sku.match(/^NSB([ORS])LN(\d{1,6})S\d{1,2}$/i) : null;
    if (formMatch) {
      try {
        return quality && bangleQualityCodeSku(productSku, formMatch[1].toUpperCase() + formMatch[2], beadSize) === sku.toUpperCase()
          ? null : `SKU ${sku}: size không khớp mã kiềng.`;
      } catch { return `SKU ${sku}: mã kiềng không hợp lệ.`; }
    }
    const suffix = sku.toLocaleUpperCase("en").startsWith(productSku.toLocaleUpperCase("en")) ? sku.slice(productSku.length) : "";
    if (quality === "A" && /^\d{1,2}$/.test(suffix)) {
      try { return bangleQualityCodeSku(productSku, "A", beadSize) === sku.toUpperCase() ? null : `SKU ${sku}: size không khớp mã kiềng.`; }
      catch { return `SKU ${sku}: mã kiềng không hợp lệ.`; }
    }
    const code = suffix.match(/^(\d{1,6})S\d{1,2}$/i)?.[1];
    if (!quality || !code || !beadSize || !/^\d{1,2}(?:\s*MM)?$/i.test(beadSize))
      return `SKU ${sku || "(chưa có mã)"}: cần chất lượng, mã chất lượng và size.`;
    try {
      if (bangleQualityCodeSku(productSku, code, beadSize).toLocaleUpperCase("en") !== sku.toLocaleUpperCase("en"))
        return `SKU ${sku}: size không khớp mã kiềng.`;
    } catch { return `SKU ${sku}: mã kiềng không hợp lệ.`; }
    return null;
  }
  const issues: string[] = [];
  if (!bangleShapeLabel(shape)) issues.push("dáng (Tròn/Oval/Vuông)");
  const gradeText = quality === "A" ? "1" : quality.match(/^(\d{1,2})A$/)?.[1];
  const grade = Number(gradeText);
  if (!gradeText || !Number.isInteger(grade) || grade < 1 || grade > 99) issues.push("chất lượng (A/2A…)");
  const sizeText = beadSize.match(/^(\d{1,2})(?:\s*MM)?$/i)?.[1];
  const size = Number(sizeText);
  if (!sizeText || !Number.isInteger(size) || size < 1 || size > 99) issues.push("size (1–99 mm)");
  if (!sku) issues.push("SKU");
  if (issues.length) return `SKU ${sku || "(chưa có mã)"}: thiếu hoặc không hợp lệ ${issues.join(", ")}. Sửa tại Hồ sơ sản phẩm > Biến thể.`;

  const expectedSku = bangleVariantSku(productSku, shape, quality, beadSize);
  if (sku.toLocaleUpperCase("en") !== expectedSku.toLocaleUpperCase("en")) {
    return `SKU ${sku}: không khớp dáng, chất lượng và size; mã theo quy tắc hiện tại là ${expectedSku}. Sửa tại Hồ sơ sản phẩm > Biến thể.`;
  }
  return null;
};
export const variantOptionKey = (shape: string, quality: string, size: string, carat: string, gemstoneQuality: string) => shape
  ? `BANGLE::${shape}::${quality}::${size}`
  : gemstoneOptionKey(quality, size, carat, gemstoneQuality);
export const gemstoneSkuSuffix = (cut: string, pricingMode: string, size: string, carat: string, gemstoneQuality: string) => {
  const base = `C${gemstoneCutSkuToken(cut)}`;
  if (pricingMode === "GEMSTONE_CARAT") return `${base}CT${gemstoneCaratSkuToken(carat)}`;
  if (pricingMode === "GEMSTONE_CARAT_AND_QUALITY") return `${base}CT${gemstoneCaratSkuToken(carat)}Q${gemstoneQualitySkuToken(gemstoneQuality)}`;
  return `${base}S${gemstoneSizeSkuToken(size)}`;
};
export const isCaratPricing = (pricingMode: string) => pricingMode === "GEMSTONE_CARAT" || pricingMode === "GEMSTONE_CARAT_AND_QUALITY";
export const inventoryKgScale = 1000;
export const isWeightBasedProduct = (product: { kind?: unknown; sku?: unknown; name?: unknown; category?: { name?: unknown } | null }) =>
  String(product.kind || "").toLocaleUpperCase("en") === "OTHER" && usesPhysicalItemInventory(product);
export const normalizeInventoryKg = (value: unknown, label = "Khối lượng") => {
  const normalized = typeof value === "string" ? value.trim().replace(",", ".") : value;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 1_000_000 || Math.abs(Math.round(parsed * inventoryKgScale) - parsed * inventoryKgScale) > 1e-8) {
    throw new BadRequestException(`${label} phải lớn hơn 0, tối đa 1.000.000 kg và có tối đa 3 chữ số thập phân.`);
  }
  return Math.round(parsed * inventoryKgScale) / inventoryKgScale;
};
export const normalizeCatalogText = (value: unknown) => String(value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[đĐ]/g, "d")
  .toLocaleLowerCase("vi");
export const sphereHierarchySlug = (value: string) => normalizeCatalogText(value)
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 140);
export const normalizeSphereHierarchy = (value: unknown) => {
  const raw = value && typeof value === "object" ? value as Input : {};
  const groupName = String(raw.sphereStoneGroupName || raw.groupName || "").trim().slice(0, 120);
  const typeName = String(raw.sphereStoneTypeName || raw.typeName || "").trim().slice(0, 120);
  const quality = String(raw.sphereQuality || raw.quality || "").trim().slice(0, 60);
  return { groupName, typeName, quality };
};
export const hasSphereHierarchy = (value: { groupName?: string; typeName?: string; quality?: string }) => Boolean(value.groupName && value.typeName && value.quality);
// Keep the existing storage contract; Quả cầu and Trụ share this hierarchy.
export const isSphereInventoryProduct = usesPhysicalItemInventory;
export const normalizeSphereItems = (value: unknown) => {
  if (value == null) return [] as Array<{ label: string | null; weightKg: number }>;
  if (!Array.isArray(value)) throw new BadRequestException("Danh sách món không hợp lệ.");
  if (value.length > 1000) throw new BadRequestException("Mỗi SKU món được nhập tối đa 1.000 món trong một phiếu.");
  return value.map((item, index) => {
    const draft = item && typeof item === "object" ? item as Input : {};
    return {
      label: String(draft.label || "").trim().slice(0, 120) || null,
      weightKg: normalizeInventoryKg(draft.weightKg, `Khối lượng món ${index + 1}`),
    };
  });
};
export const variantSellPrice = (product: Input, variant: Input | null | undefined) => {
  const base = Number(variant?.price ?? product.price ?? 0);
  const mode = product.category?.pricingMode;
  return product.kind === "GEMSTONE" && isCaratPricing(String(mode || "")) && variant
    ? Math.round(base * Number(variant.carat || 0))
    : base;
};
export const variantDisplayLabel = (variant: Input | null | undefined) => variant
  ? [bangleShapeLabel(variant.shape), variant.quality, variant.beadSize, variant.carat != null ? `${variant.carat} ct` : null, variant.gemstoneQuality ? `Chất lượng ${variant.gemstoneQuality}` : null].filter(Boolean).join(" · ") || null
  : null;
export const parseDate = (value: unknown, fallback = new Date()) => {
  if (value instanceof Date) return value;
  if (typeof value !== "string" || !value.trim()) return fallback;
  const date = new Date(value);
  if (!Number.isNaN(date.getTime())) return date;
  const match = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return match ? new Date(Number(match[3]), Number(match[2]) - 1, Number(match[1])) : fallback;
};
export const parseReportDate = (value: unknown, fallback: Date, boundary: "start" | "end") => {
  if (typeof value === "string") {
    const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) return new Date(`${match[1]}-${match[2]}-${match[3]}T${boundary === "start" ? "00:00:00.000" : "23:59:59.999"}+07:00`);
  }
  return parseDate(value, fallback);
};
export const parsePromotionBoundary = (value: unknown, boundary: "start" | "end", fallback = new Date()) => {
  const text = typeof value === "string" ? value.trim() : "";
  const dateOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})$/) || text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)?.map((part, index, match) => index === 0 ? part : index === 1 ? match[3] : index === 2 ? match[2] : match[1]);
  const parsed = parseDate(value, fallback);
  const isUtcMidnight = parsed.getUTCHours() === 0 && parsed.getUTCMinutes() === 0 && parsed.getUTCSeconds() === 0 && parsed.getUTCMilliseconds() === 0;
  if (!dateOnly && !isUtcMidnight) return parsed;

  // The admin promotion form selects calendar dates, so treat them as full
  // Vietnam days instead of UTC midnights that expire at 07:00 local time.
  const [year, month, day] = dateOnly
    ? dateOnly.slice(1).map(Number)
    : parsed.toISOString().slice(0, 10).split("-").map(Number);
  const time = boundary === "start" ? "00:00:00.000" : "23:59:59.999";
  return new Date(`${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${time}+07:00`);
};
export const enumValue = (value: unknown, allowed: string[], fallback: string) => allowed.includes(String(value)) ? String(value) : fallback;
export const hasMediaSignature = (mimeType: string, bytes: Buffer) => {
  const starts = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  if (mimeType === "image/png") return starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  if (mimeType === "image/jpeg") return starts(0xff, 0xd8, 0xff);
  if (mimeType === "image/gif") return bytes.subarray(0, 6).toString("ascii").match(/^GIF8[79]a$/) !== null;
  if (mimeType === "image/webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (mimeType === "image/avif") return bytes.subarray(4, 12).toString("ascii").startsWith("ftyp") && /avif|avis/.test(bytes.subarray(8, 32).toString("ascii"));
  if (mimeType === "video/mp4") return bytes.subarray(4, 8).toString("ascii") === "ftyp";
  if (mimeType === "video/webm") return starts(0x1a, 0x45, 0xdf, 0xa3);
  if (mimeType === "application/pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  return false;
};
