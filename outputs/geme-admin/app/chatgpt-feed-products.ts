type FeedRow = Record<string, any>;

export const FEED_PAGE_SIZE = 500;

export function feedPageInfo(value: unknown, currentCursor: string | null, usedCursors: Array<string | null>) {
  const page = value && typeof value === "object" ? value as FeedRow : {};
  const next = typeof page.last_id === "string" && page.last_id ? page.last_id : null;
  if (page.has_more === true && (!next || next === currentCursor || usedCursors.includes(next))) {
    throw new Error("OpenAI chưa trả mã trang tiếp theo hợp lệ. Vui lòng tải lại nguồn.");
  }
  const count = [page.matched_count, page.total_count].find((n) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0);
  return { nextCursor: page.has_more === true ? next : null, total: count as number | undefined };
}

// Query responses can be flat. item_id and variant are not documented PATCH variant IDs.
export function feedProductRows(products: FeedRow[]): FeedRow[] {
  return products.flatMap((product) => Array.isArray(product.variants) && product.variants.length
    ? product.variants.map((variant: FeedRow) => ({
      ...variant, product_id: product.product_id || product.id,
      product_title: product.title || product.name, product_url: product.url,
      variant_id: variant.id || variant.variant_id,
    }))
    : [{ ...product, product_id: product.product_id, product_title: product.title || product.name, variant_id: product.variant_id }]);
}
