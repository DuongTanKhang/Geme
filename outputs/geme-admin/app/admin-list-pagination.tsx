"use client";

export function AdminListPagination({ page, pages, total, onPage }: { page: number; pages: number; total: number; onPage: (page: number) => void }) {
  return <nav aria-label="Phân trang" style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", padding: "12px 0" }}>
    <span>{total.toLocaleString("vi-VN")} kết quả · Trang {page}/{pages}</span>
    <button type="button" className="button button-quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}>Trước</button>
    <button type="button" className="button button-quiet" disabled={page >= pages} onClick={() => onPage(page + 1)}>Sau</button>
  </nav>;
}
