import type { StoreHomeRailPage, StorePromotion } from "../lib/store-api";
import { HomeRailProducts } from "./home-rail-products";

export function HomeSuggested({ initial, promotions }: { initial: StoreHomeRailPage; promotions: StorePromotion[] }) {
  return <HomeRailProducts kind="suggested" scope="all" initial={initial} promotions={promotions} />;
}
