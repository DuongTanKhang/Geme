import { notFound } from "next/navigation";
import { CollectionRenderer } from "../../components/collection-renderer";
import { collectionView } from "../../lib/collections-api";
import { CollectionPreviewBridge } from "../../components/collection-interactions";
import { SiteHeader } from "../../components/site-header";
import { SiteFooter } from "../../components/site-footer";
import { getStorePromotions } from "../../lib/store-api";
import { previewSessionHeaders } from "../../lib/private-preview";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };
export default async function CollectionPreview({params}: {params:Promise<{token:string}>}) {
  const {token}=await params; if (!/^[A-Za-z0-9_-]{43}$/.test(token)) notFound();
  const [view,{promotions}]=await Promise.all([collectionView("/preview/"+token,await previewSessionHeaders()),getStorePromotions()]); if (!view) notFound();
  return <CollectionPreviewBridge><SiteHeader activePage="collections"/><CollectionRenderer view={view} promotions={promotions} lookContext={{kind:"preview",token}}/><SiteFooter/></CollectionPreviewBridge>;
}
