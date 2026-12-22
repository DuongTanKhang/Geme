import { StoreProductGrid } from "./store-product-grid";
import type { StoreProduct, StorePromotion } from "../lib/store-api";

export function ProductGrid({ products, promotions, connected, layout = "grid" }: { products: StoreProduct[]; promotions?: StorePromotion[]; connected: boolean; layout?: "grid" | "rail" }) {
  return <StoreProductGrid products={products} promotions={promotions} connected={connected} layout={layout} emptyMessage="Chưa có sản phẩm mới." />;
}
