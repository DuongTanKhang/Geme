import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SiteHeader } from "../../components/site-header";
import { SiteFooter } from "../../components/site-footer";
import { CollectionRenderer } from "../../components/collection-renderer";
import { collectionView } from "../../lib/collections-api";
import { getStorePromotions, getStoreFacets } from "../../lib/store-api";
import { previewSessionHeaders } from "../../lib/private-preview";
import { collectionVisibility } from "../../lib/collection-visibility";
import { absoluteSiteUrl, absolutePublicImageUrl } from "../../lib/seo";
import { StructuredData } from "../../components/structured-data";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{slug:string}>; searchParams: Promise<{page?:string;sort?:string;kind?:string;category?:string}> };
const validSlug = (s: string) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s) && s.length<=160;
export async function generateMetadata({params}: Props): Promise<Metadata> {
  if (await collectionVisibility() !== "public") return { title:"Collections — Xem riêng", robots:{index:false,follow:false} };
  const {slug}=await params; if (!validSlug(slug)) return {};
  const view=await collectionView("/"+slug); if (!view) return {};
  const d=view.document, url=absoluteSiteUrl("/collections/"+slug);
  const image=absolutePublicImageUrl(d.desktopBannerUrl || d.coverUrl);
  return { title:d.seoTitle || d.name, description:d.seoDescription || d.summary, alternates:{canonical:url}, openGraph:{title:d.seoTitle || d.name,description:d.seoDescription || d.summary,url,...(image?{images:[image]}:{})} };
}
export default async function CollectionDetail({params,searchParams}: Props) {
  const {slug}=await params; if (!validSlug(slug)) notFound();
  const q=await searchParams, query=new URLSearchParams();
  if (q.page && /^\d+$/.test(q.page)) query.set("page",q.page);
  if (q.sort && ["curated","newest","price-asc","price-desc"].includes(q.sort)) query.set("sort",q.sort);
  if (q.kind && ["JEWELRY","GEMSTONE","OTHER"].includes(q.kind)) query.set("kind",q.kind);
  if (q.category && /^[0-9a-f-]{36}$/i.test(q.category)) query.set("category",q.category);
  const [view,{promotions},mode]=await Promise.all([collectionView("/"+slug+(query.size?"?"+query:""),await previewSessionHeaders()),getStorePromotions(),collectionVisibility()]);
  if (!view) notFound();
  const facets=view.document.showFilters ? await getStoreFacets() : null;
  const url=absoluteSiteUrl("/collections/"+slug);
  return <><SiteHeader activePage="collections"/>{mode==="private" && <form action="/api/private-preview/revoke" method="post" className="private-preview-notice"><span>Chế độ xem trước riêng tư</span><button type="submit">Tắt xem trước</button></form>}<nav className="collection-breadcrumb" aria-label="Đường dẫn"><a href="/">Trang chủ</a> / <a href="/collections">Collections</a> / {view.document.name}</nav>
    {mode==="public" && <StructuredData value={{"@context":"https://schema.org","@type":"CollectionPage",name:view.document.name,description:view.document.summary,url,
      breadcrumb:{"@type":"BreadcrumbList",itemListElement:[{"@type":"ListItem",position:1,name:"Trang chủ",item:absoluteSiteUrl("/")},{"@type":"ListItem",position:2,name:"Collections",item:absoluteSiteUrl("/collections")},{"@type":"ListItem",position:3,name:view.document.name,item:url}]}}}/>}
    {view.document.layout.blocks.some(b=>b.enabled && "source" in b.config && b.config.source.mode==="current-collection") && <form className="collection-filter" method="get">
      <label>Sắp xếp <select name="sort" defaultValue={q.sort || "curated"}><option value="curated">Tuyển chọn</option><option value="newest">Mới nhất</option><option value="price-asc">Giá tăng dần</option><option value="price-desc">Giá giảm dần</option></select></label>
      {facets && <><label>Nhóm <select name="kind" defaultValue={q.kind || ""}><option value="">Tất cả</option><option value="JEWELRY">Trang sức</option><option value="GEMSTONE">Đá quý</option><option value="OTHER">Vật phẩm</option></select></label>
      <label>Danh mục <select name="category" defaultValue={q.category || ""}><option value="">Tất cả</option>{facets.categories.filter(c=>c.usage==="PRODUCT_CATEGORY").map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label></>}
      <button type="submit">Áp dụng</button>
    </form>}
    <CollectionRenderer view={{...view,privateMode:mode==="private"}} promotions={promotions} query={query.toString()} lookContext={{kind:"collection",slug}}/><SiteFooter/></>;
}
