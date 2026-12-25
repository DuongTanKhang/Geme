"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Request = (path: string) => Promise<unknown>;

export function useAdminPagedList<T>(request: Request, path: string, filters: URLSearchParams, page: number, setPage: (page: number) => void) {
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const query = new URLSearchParams(filters);
  query.set("page", String(page));
  query.set("pageSize", "25");
  const url = `${path}?${query}`;
  const refresh = useCallback(async () => {
    const current = ++generation.current;
    setLoading(true); setError("");
    try {
      const result = await request(url) as { items: T[]; total: number; stats?: Record<string, number> };
      if (current !== generation.current) return;
      if (!Array.isArray(result?.items) || !Number.isFinite(result.total)) throw new Error("Dữ liệu phân trang không hợp lệ.");
      setItems(result.items); setTotal(result.total); setStats(result.stats || {});
      if (page > Math.max(1, Math.ceil(result.total / 25))) setPage(Math.max(1, Math.ceil(result.total / 25)));
    } catch (cause) {
      if (current === generation.current) setError(cause instanceof Error ? cause.message : "Không tải được danh sách.");
    } finally { if (current === generation.current) setLoading(false); }
  }, [request, url, page, setPage]);
  useEffect(() => {
    ++generation.current;
    const timer = window.setTimeout(() => void refresh(), 250);
    return () => { window.clearTimeout(timer); ++generation.current; };
  }, [refresh]);
  return { items, total, stats, loading, error, refresh, totalPages: Math.max(1, Math.ceil(total / 25)) };
}
