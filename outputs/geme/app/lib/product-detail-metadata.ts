const formatMm = (value: number) => new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 }).format(value * 10);

export function formatJewelryDimension(widthCm?: number | null, lengthCm?: number | null): { label: string; value: string } | null {
  const width = typeof widthCm === "number" && Number.isFinite(widthCm) && widthCm > 0 ? widthCm : null;
  const length = typeof lengthCm === "number" && Number.isFinite(lengthCm) && lengthCm > 0 ? lengthCm : null;
  if (width !== null && length !== null) return { label: "Kích thước", value: `${formatMm(width)} × ${formatMm(length)} mm` };
  if (width !== null) return { label: "Kích thước ngang", value: `${formatMm(width)} mm` };
  if (length !== null) return { label: "Kích thước dài", value: `${formatMm(length)} mm` };
  return null;
}

export function formatProductDetailMetadata(input: {
  kind: string;
  metalMaterial?: string | null;
  stoneName?: string | null;
  stoneShape?: string | null;
  jewelryDimension?: string | null;
}): string {
  const stoneAndSize = input.kind === "JEWELRY"
    ? [input.stoneShape, input.jewelryDimension].filter((value): value is string => Boolean(value?.trim())).join(" ")
    : "";
  return [input.kind === "JEWELRY" ? input.metalMaterial : null, input.stoneName, stoneAndSize]
    .map((value) => value?.trim() || "")
    .filter(Boolean)
    .join(" · ");
}

export function formatPhysicalDimensions(lengthCm?: number | null, widthCm?: number | null, heightCm?: number | null): string | null {
  const dimensions = [
    ["Dài", lengthCm],
    ["Rộng", widthCm],
    ["Cao", heightCm],
  ] as const;
  const present = dimensions.filter(([, value]) => typeof value === "number" && Number.isFinite(value) && value > 0);
  if (!present.length) return null;
  return present.map(([label, value]) => `${label}: ${new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 }).format(value!)} cm`).join(" · ");
}
