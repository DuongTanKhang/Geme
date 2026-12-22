type CategoryCount = { id: string; parentId?: string; products: number };

// Each jewelry product has one product category. Include descendants in parent
// totals without changing the direct counts used for editing and deletion.
export function categorySubtreeCounts(categories: CategoryCount[]): Map<string, number> {
  const byId = new Map(categories.map(category => [category.id, category]));
  const totals = new Map(categories.map(category => [category.id, 0]));
  for (const category of categories) {
    const visited = new Set<string>();
    let current: CategoryCount | undefined = category;
    while (current && !visited.has(current.id)) {
      visited.add(current.id);
      totals.set(current.id, (totals.get(current.id) ?? 0) + (Number(category.products) || 0));
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
  }
  return totals;
}
