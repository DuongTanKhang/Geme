import type { AdminCategory } from "./categories-workspace";
import type { AdminProduct } from "./products-workspace";

export function normalizeProductSearch(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLocaleLowerCase("vi").trim();
}

export function categoryAncestors(id: string | undefined, records: Map<string, AdminCategory>): AdminCategory[] {
  const path: AdminCategory[] = [];
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const category = records.get(id);
    if (!category) break;
    path.unshift(category);
    id = category.parentId;
  }
  return path;
}

export function productMatchesCategory(product: AdminProduct, filter: string, records: Map<string, AdminCategory>): boolean {
  if (!filter) return true;
  if (filter.startsWith("name:")) {
    const name = normalizeProductSearch(filter.slice(5));
    if (normalizeProductSearch(product.category || "") === name) return true;
    return [product.categoryId, product.categoryParentId, product.gemstoneTypeId].some((id) =>
      categoryAncestors(id, records).some((category) => normalizeProductSearch(category.name) === name));
  }
  const id = filter.slice(3);
  return [product.categoryId, product.categoryParentId, product.gemstoneTypeId].some((categoryId) =>
    categoryId === id || categoryAncestors(categoryId, records).some((category) => category.id === id));
}
