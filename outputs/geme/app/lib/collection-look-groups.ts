export function uniqueLookItems<T extends { id: string }>(items: readonly T[]): T[] {
  return [...new Map(items.map(item => [item.id, item])).values()];
}

export function lookGroupIndices(total: number, visibleCount: number, groupIndex: number, maxVisible: 4 | 6 = 4): number[] {
  const n = Math.max(0, Math.floor(total));
  if (!Number.isFinite(n) || !n || !Number.isFinite(visibleCount) || !Number.isFinite(groupIndex)) return [];
  const k = Math.min(maxVisible, Math.max(1, Math.floor(visibleCount)), n);
  const pages = Math.ceil(n / k);
  const group = ((Math.floor(groupIndex) % pages) + pages) % pages;
  return Array.from({ length: k }, (_, i) => (group * k + i) % n);
}

export function getLookGroup<T>(items: readonly T[], visibleCount: number, groupIndex: number, maxVisible: 4 | 6 = 4): T[] {
  return lookGroupIndices(items.length, visibleCount, groupIndex, maxVisible).map(i => items[i]);
}
