type Product = Record<string, any>;
export type MerchantProductFilter = { visibility: 'all' | 'active' | 'archived' | 'pending'; search: string; offset: number; size: number };

// Match Merchant Center's Under review status, including excluded products
// when Google reports them as PENDING.
export function merchantProductReviewState(p: Product) {
  if (p.archived === true) return 'archived';
  if (p.gemeReportingStatus === 'PENDING') return 'pending';
  const excluded = p.productAttributes?.excludedDestinations || [];
  if (excluded.includes('SHOPPING_ADS') && excluded.includes('FREE_LISTINGS')) return 'excluded';
  if (p.gemeReportingStatus) return 'other';
  const destinations = p.productStatus?.destinationStatuses || [];
  const pending = destinations.some((d: Product) => d.pendingCountries?.includes('VN'));
  const approved = destinations.some((d: Product) => d.approvedCountries?.includes('VN'));
  const rejected = destinations.some((d: Product) => d.disapprovedCountries?.includes('VN'));
  return pending && !approved && !rejected ? 'pending' : 'other';
}

export function normalizeMerchantProductFilter(value: unknown, query: Record<string, any>): MerchantProductFilter {
  const f = value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const visibility = f.visibility === 'active' || f.visibility === 'archived' || f.visibility === 'pending' ? f.visibility : 'all';
  const search = typeof f.search === 'string' ? f.search.trim().slice(0, 200) : '';
  const token = typeof query.pageToken === 'string' ? query.pageToken : '';
  const match = /^geme:(\d+)$/.exec(token);
  if (token && !match) throw new Error('Trang sản phẩm không hợp lệ.');
  const offset = match ? Number(match[1]) : 0;
  const requested = Number(query.pageSize || 50);
  return { visibility, search, offset: Number.isSafeInteger(offset) ? offset : 0, size: Number.isSafeInteger(requested) ? Math.max(1, Math.min(100, requested)) : 50 };
}

const searchable = (s: unknown) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi');
export function filterMerchantProducts(products: Product[], filter: MerchantProductFilter) {
  const search = searchable(filter.search);
  const matches = products.filter(p => {
    if (filter.visibility === 'active' && p.archived === true) return false;
    if (filter.visibility === 'archived' && p.archived !== true) return false;
    if (filter.visibility === 'pending' && merchantProductReviewState(p) !== 'pending') return false;
    return !search || [p.offerId, p.name, p.productAttributes?.title, p.attributes?.title].some(v => searchable(v).includes(search));
  });
  const end = filter.offset + filter.size;
  return { products: matches.slice(filter.offset, end), totalSize: matches.length,
    ...(end < matches.length ? { nextPageToken: `geme:${end}` } : {}) };
}
