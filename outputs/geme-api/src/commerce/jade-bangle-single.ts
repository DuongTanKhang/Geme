export function isStandaloneJadeBangle(
  category: { kind: string; slug: string } | null,
  materialName: string | null | undefined,
  sku: unknown,
  variants: unknown[],
): boolean {
  return category?.kind === "JEWELRY" && category.slug === "vong-kieng"
    && String(materialName || "").trim().normalize("NFC").toLocaleLowerCase("vi") === "cẩm thạch"
    && /^NSB[A-Z0-9]{2,48}$/.test(String(sku || "").trim().toUpperCase())
    && variants.length === 0;
}
