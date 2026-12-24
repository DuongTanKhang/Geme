export function uniqueLookItems<T extends { id: string }>(items: readonly T[]): T[] {
  return [...new Map(items.map(item => [item.id, item])).values()];
}

export function lookGroupIndices(total: number, visibleCount: number, groupIndex: number): number[] {
  const n = Math.max(0, Math.floor(total));
  const k = Math.min(4, Math.max(1, Math.floor(visibleCount)), n);
  if (!k) return [];
  const pages = Math.ceil(n / k);
  const group = ((Math.floor(groupIndex) % pages) + pages) % pages;
  return Array.from({ length: k }, (_, i) => (group * k + i) % n);
}

export function getLookGroup<T>(items: readonly T[], visibleCount: number, groupIndex: number): T[] {
  return lookGroupIndices(items.length, visibleCount, groupIndex).map(i => items[i]);
}
