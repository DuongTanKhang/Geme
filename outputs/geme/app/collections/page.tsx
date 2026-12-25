import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";
import { CollectionRenderer } from "../components/collection-renderer";
import { collectionView } from "../lib/collections-api";
import { getStorePromotions } from "../lib/store-api";
import { previewSessionHeaders } from "../lib/private-preview";
import { collectionVisibility } from "../lib/collection-visibility";
import { absoluteSiteUrl } from "../lib/seo";
export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  if (await collectionVisibility() !== "public") return { title:"Collections — Xem riêng", robots:{index:false,follow:false} };
  return { title: "Collections", description: "Khám phá các bộ sưu tập được tuyển chọn tại GEME.", alternates: { canonical: absoluteSiteUrl("/collections") } };
}
export default async function CollectionsPage() {
  const [view,{promotions},mode]=await Promise.all([collectionView("/landing",await previewSessionHeaders()),getStorePromotions(),collectionVisibility()]);
  if (!view) notFound();
  return <><SiteHeader activePage="collections"/>{mode==="private" && <form action="/api/private-preview/revoke" method="post" className="private-preview-notice"><span>Chế độ xem trước riêng tư</span><button type="submit">Tắt xem trước</button></form>}<CollectionRenderer view={{...view,privateMode:mode==="private"}} promotions={promotions} lookContext={{kind:"landing"}}/><SiteFooter/></>;
}
