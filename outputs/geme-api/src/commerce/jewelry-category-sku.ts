/** Category prefixes used by the jewelry inventory. */
export function jewelryCategoryForSku(sku: string): string | undefined {
  const normalized = String(sku || "").trim().toUpperCase().replace(/^Z-/, "");
  return ({ NSSN: "day-chuyen", NSSP: "mat-day-chuyen" } as Record<string, string>)[normalized.slice(0, 4)];
}

export function canShareJewelryStoneCode(kind: string | undefined, format: string): boolean {
  return kind === "JEWELRY" && format === "SEQUENTIAL";
}

export function isLegacyMoissaniteSizeSku(sku: string): boolean {
  return /^NSS[A-Z]MC\d+S\d+(?:\.\d+)?(?:\*\d+(?:\.\d+)?)?$/i.test(sku);
}

export function skuUrlSuffix(sku: string): string {
  return sku.toLowerCase().replace(/\./g, "-dot-").replace(/\*/g, "-x-");
}

export function legacyJewelryStonePrefix(categoryPrefix: string, stoneName: string, sku: string): string | undefined {
  const codes: Record<string, string[]> = { sapphire: ["SP", "NSP", "RB"], spinel: ["PSP"] };
  const normalized = sku.trim().toUpperCase();
  for (const code of codes[stoneName.trim().toLowerCase()] || []) {
    const prefix = `${categoryPrefix.toUpperCase()}${code}`;
    if (normalized.startsWith(prefix) && /^\d+$/.test(normalized.slice(prefix.length))) return prefix;
  }
  return undefined;
}
