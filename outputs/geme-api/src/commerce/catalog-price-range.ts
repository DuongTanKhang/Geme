export const catalogPriceRanges = {
  under1: { min: 0, max: 1_000_000, minInclusive: false, maxInclusive: false },
  "1to2": { min: 1_000_000, max: 2_000_000, minInclusive: true, maxInclusive: false },
  under2: { min: 0, max: 2_000_000, minInclusive: false, maxInclusive: false },
  "2to5": { min: 2_000_000, max: 5_000_000, minInclusive: true, maxInclusive: true },
  over5: { min: 5_000_000, max: Infinity, minInclusive: false, maxInclusive: false },
  "5to10": { min: 5_000_000, max: 10_000_000, minInclusive: false, maxInclusive: true },
  over10: { min: 10_000_000, max: Infinity, minInclusive: false, maxInclusive: false },
} as const;

export function matchesCatalogPrice(price: number, premium: boolean, range: string) {
  if (!range || !Object.hasOwn(catalogPriceRanges, range)) return true;
  if (premium || !Number.isFinite(price) || price <= 0) return false;
  const r = catalogPriceRanges[range as keyof typeof catalogPriceRanges];
  return (r.minInclusive ? price >= r.min : price > r.min) && (r.maxInclusive ? price <= r.max : price < r.max);
}
