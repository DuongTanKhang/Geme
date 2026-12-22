"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { StoreHomeRailKind, StoreHomeRailPage, StoreHomeRailScope, StorePromotion } from "../lib/store-api";
import { HomeProductRail } from "./home-product-rail";

export function HomeRailProducts({ kind, initial, promotions, scope = "all" }: {
  kind: StoreHomeRailKind; initial: StoreHomeRailPage | null; promotions: StorePromotion[]; scope?: StoreHomeRailScope;
}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const failed = useRef(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => { active.current?.abort(); }, []);
  const more = useCallback(async () => {
    if (!data?.hasMore || busy.current || failed.current) return;
    busy.current = true;
    setLoading(true);
    const controller = new AbortController();
    active.current = controller;
    try {
      const query = new URLSearchParams({ kind, page: String(data.page + 1), snapshot: data.snapshot });
      if (scope !== "all") query.set("scope", scope);
      const response = await fetch(`/api/home-rail?${query}`, { signal: controller.signal, cache: "no-store" });
      if (!response.ok) throw new Error(response.status === 410 ? "Danh sách đã hết hạn. Vui lòng tải lại trang." : "Không tải được sản phẩm tiếp theo.");
      const next = await response.json() as StoreHomeRailPage;
      if (next.snapshot !== data.snapshot || next.page !== data.page + 1 || !Array.isArray(next.products)) throw new Error("Dữ liệu danh sách không hợp lệ.");
      setData(previous => {
        if (!previous || previous.page >= next.page) return previous;
        const ids = new Set(previous.products.map(item => item.id));
        return { ...next, products: [...previous.products, ...next.products.filter(item => !ids.has(item.id) && Boolean(ids.add(item.id)))] };
      });
    } catch (cause) {
      if (!controller.signal.aborted) {
        failed.current = true;
        setError(cause instanceof Error ? cause.message : "Không tải được sản phẩm tiếp theo.");
      }
    } finally {
      busy.current = false;
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [data, kind, scope]);
  if (!data?.products.length) return <div className="catalog-empty" role="status"><p>Chưa có sản phẩm để hiển thị.</p></div>;
  return <>
    <HomeProductRail label={kind === "new" ? "Sản phẩm mới nhất" : "GEME gợi ý"}
      products={data.products} promotions={promotions} hasMore={data.hasMore} onMore={() => void more()} />
    {loading && <span className="sr-only" role="status">Đang tải thêm sản phẩm.</span>}
    {error && <p role="status">{error} <button type="button" onClick={() => {
      if (error.includes("hết hạn")) { window.location.reload(); return; }
      failed.current = false; setError(""); void more();
    }}>Thử lại</button></p>}
  </>;
}
