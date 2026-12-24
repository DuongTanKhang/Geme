export const METAL_MATERIAL_OPTIONS = [
  "Bạc 925",
  "Bạc 999",
  "Vàng 10K",
  "Vàng 14K",
  "Vàng 18K",
  "Khác",
] as const;

export const STONE_SHAPE_OPTIONS = [
  "Oval",
  "Round",
  "Cushion",
  "Emerald",
  "Pear",
  "Marquise",
  "Heart",
  "Princess",
  "Trillion",
  "Freeform",
  "Khác",
] as const;

export type ProductMetadataField = "metalMaterial" | "stoneShape";
export type ProductMetadataValues = Partial<Record<ProductMetadataField, string | null>>;

const fieldRules = {
  metalMaterial: { maxLength: 80, values: METAL_MATERIAL_OPTIONS, label: "Chất liệu kim loại" },
  stoneShape: { maxLength: 40, values: STONE_SHAPE_OPTIONS, label: "Hình dáng đá chủ" },
} as const;

export function normalizeProductMetadataField(field: ProductMetadataField, raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  const rule = fieldRules[field];
  if (raw === null) return null;
  if (typeof raw !== "string") throw new Error(`${rule.label} phải là văn bản.`);
  const value = raw.trim();
  if (!value) return null;
  if (value.length > rule.maxLength) throw new Error(`${rule.label} vượt quá ${rule.maxLength} ký tự.`);
  if (/<[^>]*>/.test(value)) throw new Error(`${rule.label} không được chứa HTML.`);
  if (!(rule.values as readonly string[]).includes(value)) throw new Error(`${rule.label} không nằm trong danh sách cho phép.`);
  return value;
}

export function normalizeProductMetadata(input: Record<string, unknown>, kind: string): ProductMetadataValues {
  const result: ProductMetadataValues = {};
  for (const field of ["metalMaterial", "stoneShape"] as const) {
    if (!Object.hasOwn(input, field)) continue;
    const value = normalizeProductMetadataField(field, input[field]);
    if (kind !== "JEWELRY" && value !== null && value !== undefined) {
      throw new Error("Chất liệu kim loại và hình dáng đá chủ chỉ áp dụng cho sản phẩm trang sức.");
    }
    result[field] = value;
  }
  return result;
}
