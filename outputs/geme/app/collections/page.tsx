import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";
import { CollectionRenderer } from "../components/collection-renderer";
import { collectionView } from "../lib/collections-api";
import { getStorePromotions } from "../lib/store-api";
import { absoluteSiteUrl } from "../lib/seo";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Collections", description: "Khám phá các bộ sưu tập được tuyển chọn tại GEME.", alternates: { canonical: absoluteSiteUrl("/collections") } };
export default async function CollectionsPage() {
  const [view,{promotions}]=await Promise.all([collectionView("/landing"),getStorePromotions()]);
  if (!view) notFound();
  return <><SiteHeader activePage="collections"/><CollectionRenderer view={view} promotions={promotions} lookContext={{kind:"landing"}}/><SiteFooter/></>;
}
