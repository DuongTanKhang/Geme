"use client";

import { useEffect, useState } from "react";
import type { StoreHomeRailPage, StoreHomeRailScope, StorePromotion } from "../lib/store-api";
import { HomeRailProducts } from "./home-rail-products";

const filters = [
  { key: "all", label: "Tất cả" },
  { key: "JEWELRY", label: "Trang sức" },
  { key: "GEMSTONE", label: "Đá quý tự nhiên" },
] as const;

export function HomeSuggested({ initial, promotions }: { initial: StoreHomeRailPage; promotions: StorePromotion[] }) {
  const [scope, setScope] = useState<StoreHomeRailScope>("all");
  const [result, setResult] = useState<{ scope: StoreHomeRailScope; data: StoreHomeRailPage | null }>({ scope: "all", data: initial });
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (scope === "all") return;
    const controller = new AbortController();
    void fetch("/api/home-rail?" + new URLSearchParams({ kind: "suggested", scope, page: "1" }), { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error("Không tải được gợi ý.");
        return await response.json() as StoreHomeRailPage;
      })
      .then(data => { if (!controller.signal.aborted) setResult({ scope, data }); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [scope, retry]);
  const data = scope === "all" ? initial : result.scope === scope ? result.data : null;
  return <>
    <div className="home-featured-filters" role="group" aria-label="Lọc sản phẩm gợi ý">
      {filters.map(filter => <button key={filter.key} type="button" aria-pressed={scope === filter.key}
        onClick={() => { if (scope !== filter.key) { setError(false); setResult({ scope: "all", data: initial }); setScope(filter.key); } }}>{filter.label}</button>)}
    </div>
    {data ? <HomeRailProducts key={scope} kind="suggested" scope={scope} initial={data} promotions={promotions} />
      : error ? <p role="status">Không tải được gợi ý. <button type="button" onClick={() => { setError(false); setRetry(n => n + 1); }}>Thử lại</button></p>
      : <p role="status">Đang tải sản phẩm…</p>}
    <div className="home-suggested-links">
      {(scope === "all" || scope === "JEWELRY") && <a href="/san-pham">Xem tất cả trang sức ↗</a>}
      {(scope === "all" || scope === "GEMSTONE") && <a href="/da-quy">Xem tất cả đá quý ↗</a>}
    </div>
  </>;
}
