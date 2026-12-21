import { BadRequestException } from "@nestjs/common";

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().trim();

type DisplayProduct = { id: string; sku: string; name: string; kind: string; category?: { name: string } | null; variants: unknown[]; chainParentSku?: string | null };

export function chainReceiptMetadata(category: { kind: string; slug: string }, sku: string, input: unknown) {
  if (input == null) return {};
  if (category.kind !== "JEWELRY" || category.slug !== "vong-chuoi-tay" || typeof input !== "object" || Array.isArray(input)) throw new BadRequestException("Thông tin vòng chuỗi không hợp lệ.");
  const data = input as Record<string, unknown>;
  const parent = String(data.parentSku || "").toUpperCase();
  const size = String(data.sizeMm || "").trim();
  const quality = String(data.quality || "").trim().toUpperCase();
  const shape = String(data.shape || "").trim();
  if (!/^[A-Z]{4,10}$/.test(parent) || !sku.toUpperCase().startsWith(parent) || !/^[0-9]{1,3}(?:\.[0-9]{1,3})?(?: × [0-9]{1,3}(?:\.[0-9]{1,3})?)?$/.test(size)
    || !/^(?:[1-9]A|A)$/.test(quality) || shape.length > 32) throw new BadRequestException("Mã mẹ, size hoặc chất lượng vòng chuỗi không hợp lệ.");
  return { chainParentSku: parent, chainSizeMm: size, chainQuality: quality, chainBeadShape: shape || null };
}

/** Group legacy standalone chain SKUs for display without changing inventory records. */
export function chainDisplayParent(product: DisplayProduct): string | null {
  if (product.kind !== "JEWELRY" || normalize(product.category?.name || "") !== "vong chuoi tay" || product.variants.length) return null;
  if (product.chainParentSku && product.sku.toUpperCase().startsWith(product.chainParentSku.toUpperCase())) return product.chainParentSku.toUpperCase();
  return product.sku.toUpperCase().match(/^([A-Z]{4,10})\d+S\d+[A-Z]*$/)?.[1] || null;
}

export function groupChainDisplayProducts<T extends DisplayProduct>(products: T[]): Array<{ parentSku: string | null; products: T[] }> {
  const groups: Array<{ parentSku: string | null; products: T[] }> = [];
  const byParent = new Map<string, { parentSku: string | null; products: T[] }>();
  for (const product of products) {
    const parentSku = chainDisplayParent(product);
    if (!parentSku) { groups.push({ parentSku: null, products: [product] }); continue; }
    // A shared SKU prefix can occur in different stones. Keep their inventory separate.
    const stone = (product as T & { materialOption?: { id: string } | null }).materialOption?.id;
    if (!stone) { groups.push({ parentSku: null, products: [product] }); continue; }
    const key = `${parentSku}:${stone}`;
    let group = byParent.get(key);
    if (!group) { group = { parentSku, products: [] }; byParent.set(key, group); groups.push(group); }
    group.products.push(product);
  }
  for (const group of groups) if (group.parentSku) group.products.sort((a, b) => a.sku.localeCompare(b.sku, "en", { numeric: true }));
  return groups;
}

export function chainDisplayName(products: DisplayProduct[]): string {
  const names = new Map<string, number>();
  for (const product of products) {
    const base = product.name.replace(/\s+\d+(?:[.,]\d+)?(?:\s*[x×*]\s*\d+(?:[.,]\d+)?)?\s*mm\b.*$/i, "").trim();
    if (base) names.set(base, (names.get(base) || 0) + 1);
  }
  const base = [...names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "vi"))[0]?.[0] || "Vòng chuỗi";
  return /^(?:vòng\s+chuỗi)/i.test(base) ? base : `Vòng chuỗi ${base}`;
}

