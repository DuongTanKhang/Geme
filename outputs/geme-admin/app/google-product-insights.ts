export const GOOGLE_PRODUCT_DIMENSIONS = [
  { field: "product_item_id", label: "Mã sản phẩm" },
  { field: "product_title", label: "Tên sản phẩm" },
  { field: "product_brand", label: "Thương hiệu" },
  ...[1, 2, 3, 4, 5].map(n => ({ field: `product_category_level${n}`, label: `Danh mục cấp ${n}` })),
  ...[1, 2, 3, 4, 5].map(n => ({ field: `product_type_l${n}`, label: `Loại sản phẩm cấp ${n}` })),
  ...[0, 1, 2, 3, 4].map(n => ({ field: `product_custom_attribute${n}`, label: `Nhãn tùy chỉnh ${n}` })),
  { field: "product_country", label: "Quốc gia" },
  { field: "product_language", label: "Ngôn ngữ" },
  { field: "product_feed_label", label: "Nhãn nguồn cấp dữ liệu" },
] as const;

export function googleProductInsightQuery(dimension: string, range: { since: string; until: string }) {
  if (!GOOGLE_PRODUCT_DIMENSIONS.some(d => d.field === dimension) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(range.since) || !/^\d{4}-\d{2}-\d{2}$/.test(range.until) ||
      range.since > range.until) throw new Error("Chiều báo cáo hoặc khoảng ngày không hợp lệ.");
  return `SELECT segments.${dimension}, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value FROM shopping_performance_view WHERE segments.date BETWEEN '${range.since}' AND '${range.until}' LIMIT 50000`;
}
