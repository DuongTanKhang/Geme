import type { CSSProperties, ReactNode } from "react";
import { getImageProps } from "next/image";
import { safeInternal, resolveSurface, type Appearance, type LayoutBlock, type Media, type SurfaceStyle, type Target } from "../lib/collection-contract";
import type { CollectionView, LookContext } from "../lib/collections-api";
import type { StorePromotion } from "../lib/store-api";
import { formatStorePrice } from "../lib/store-format";
import { getStoreProductPrice } from "../lib/store-promotion";
import { PolicyBody } from "../lib/policy-body";
import { isStoreMediaProxyUrl, storeMediaDeliveryUrl } from "../lib/store-media";
import { StoreProductCard } from "./store-product-grid";
import { CollectionPreviewGuard, CollectionRail, CollectionVideo } from "./collection-interactions";
import { CollectionLookMedia, CollectionLookRotation } from "./collection-look-rotation";

const space = { none:"0",xs:"8px",sm:"16px",md:"24px",lg:"40px",xl:"64px" };
const mobileSpace = { ...space, md:"16px" };
const aspect = { wide:"2.5 / 1",landscape:"4 / 3",square:"1 / 1",portrait:"3 / 4" };
function mediaStyle(m: Media): CSSProperties {
  return { "--collection-aspect":aspect[m.aspect], "--collection-mobile-aspect":aspect[m.mobileAspect || m.aspect], "--collection-fit":m.fit, "--collection-focus":m.focusX+"% "+m.focusY+"%" } as CSSProperties;
}
function editorialImageProps(url: string, alt: string, sizes: string) {
  const src = isStoreMediaProxyUrl(url) ? storeMediaDeliveryUrl(url) || url : url;
  // The existing media gateway redirects to the CDN and cannot be fetched by
  // Next's internal optimizer. Other remote hosts must also bypass it unless
  // explicitly configured in next.config.ts.
  const local = src.startsWith("/") && !src.startsWith("//");
  const allowedHosts = [process.env.GEME_SITE_URL, process.env.MEDIA_PUBLIC_BASE_URL]
    .filter(Boolean).flatMap(value => { try { const u = new URL(value!); return [u.host, ...(u.hostname === "geme.vn" ? ["www.geme.vn"] : u.hostname === "www.geme.vn" ? ["geme.vn"] : [])]; } catch { return []; } });
  let configured = false;
  try { const parsed = new URL(src); configured = allowedHosts.includes(parsed.host); } catch {}
  return getImageProps({ src, alt, width: 1600, height: 1200, quality: 80, sizes,
    loading: "lazy", unoptimized: isStoreMediaProxyUrl(src) || (!local && !configured) }).props;
}
function MediaImage({ media }: { media?: Media }) {
  if (!media) return null;
  const sizes = "(max-width: 767px) 100vw, (max-width: 1024px) 50vw, 60vw";
  const desktop = editorialImageProps(media.desktopUrl, media.alt, sizes);
  const mobile = media.mobileUrl ? editorialImageProps(media.mobileUrl, media.alt, sizes) : null;
  return <picture className="collection-media" style={mediaStyle(media)}>
    {mobile && <source media="(max-width: 767px)" srcSet={mobile.srcSet || mobile.src}/>}
    <img {...desktop}/>
  </picture>;
}
function href(t: Target | undefined, view: CollectionView) {
  if (!t) return undefined;
  if (t.kind === "internal") return safeInternal(t.href) ? t.href : undefined;
  if (t.kind === "collection") { const c=view.collectionsById[t.id]; return c ? "/collections/"+encodeURIComponent(c.slug) : undefined; }
  const p=view.productsById[t.id]; return p ? "/san-pham/"+encodeURIComponent(p.slug) : undefined;
}
function CtaLink({ target, label, view }: { target?: Target; label?: string; view: CollectionView }) {
  const link=href(target,view), text=label?.trim();
  if(link && text && text.length<=100) return <a className="collection-cta" href={link}>{text} <span aria-hidden="true">→</span></a>;
  return view.preview ? <p className="collection-cta-warning" role="status">Nút liên kết chưa hiển thị. Hãy kiểm tra nhãn và trạng thái đích trong Admin.</p> : null;
}
function Copy({ config, heading = false }: { config: { eyebrow?: string; title?: string; description?: string }; heading?: boolean }) {
  return <div className="collection-copy">{config.eyebrow && <p className="collection-eyebrow">{config.eyebrow}</p>}
    {config.title && (heading ? <h1>{config.title}</h1> : <h2>{config.title}</h2>)}
    {config.description && config.description.split(/\n+/).map((p,i)=><p key={i}>{p}</p>)}</div>;
}
function gridStyle(desktop: number, mobile: number, tablet = 3, ratio = "portrait"): CSSProperties {
  return { "--collection-cols":desktop, "--collection-tablet-cols":tablet, "--collection-mobile-cols":mobile, "--collection-card-ratio":aspect[ratio as keyof typeof aspect] || aspect.portrait } as CSSProperties;
}
function surfaceVars(surface:SurfaceStyle|undefined,theme:Appearance["theme"],shelf=false):CSSProperties {
  const s=resolveSurface(surface,theme);
  const vars:Record<string,string> = shelf ? {"--collection-shelf-bg":s.background,"--collection-shelf-fg":s.foreground,"--collection-shelf-cta":s.cta} :
    {"--collection-bg":s.background,"--collection-fg":s.foreground,"--collection-cta":s.cta};
  return vars as CSSProperties;
}
function Banner({ config: c, view, appearance }: { config: Extract<LayoutBlock,{type:"collection-banner"|"collection-feature"}>["config"]; view: CollectionView; appearance:Appearance }) {
  return <div className={"collection-banner collection-banner--"+c.variant} data-banner-height={c.bannerHeight || "auto"} style={surfaceVars(appearance.customSurface,appearance.theme)}>
    <div className="collection-banner-copy"><Copy config={c}/>{c.cta && <CtaLink target={c.cta.target} label={c.cta.label} view={view}/>}</div>
    {(c.media || c.texture) && <div className={"collection-banner-media"+(c.texture && c.media?" has-texture":"")}>{c.texture && <MediaImage media={c.texture}/>}<MediaImage media={c.media}/></div>}
  </div>;
}
function Block({ block:b, view, promotions, query, lookContext }: { block: LayoutBlock; view: CollectionView; promotions: StorePromotion[]; query:string; lookContext?:LookContext }) {
  const pageHref=(page:number)=>{const params=new URLSearchParams(query);params.set("page",String(page));return "?"+params.toString();};
  const products=(view.blockProducts[b.id] || []).flatMap(id=>view.productsById[id] ? [view.productsById[id]] : []);
  const privateDisplay=(display?: {showPrice:boolean;showWishlist:boolean;showQuickAdd:boolean}) => view.privateMode&&!view.preview ? {showPrice:display?.showPrice!==false,showWishlist:false,showQuickAdd:false} : display;
  const cards=(display?: {showPrice:boolean;showWishlist:boolean;showQuickAdd:boolean})=>products.map(p=><StoreProductCard key={p.id} product={p} promotions={promotions} compact display={privateDisplay(display)}/>);
  const collectionTiles=(ids: string[], opts?: {showName?:boolean;showDescription?:boolean;showArrow?:boolean;showCount?:boolean})=>ids.flatMap(id=>{
    const c=view.collectionsById[id]; if (!c) return [];
    return [<a className="collection-tile" href={"/collections/"+encodeURIComponent(c.slug)} key={id}>
      {c.coverUrl && <MediaImage media={{desktopUrl:c.coverUrl,alt:c.name,fit:"cover",focusX:50,focusY:50,aspect:"landscape"}}/>}
      {opts?.showName !== false && <span>{c.name}{opts?.showArrow !== false && <b aria-hidden="true"> →</b>}</span>}
      {opts?.showDescription && c.summary && <small>{c.summary}</small>}
      {opts?.showCount && c.productCount != null && <small>{c.productCount} sản phẩm</small>}
    </a>];
  });
  switch (b.type) {
    case "page-heading": {
      const image=view.scope!=="landing" && (view.document.desktopBannerUrl || view.document.mobileBannerUrl);
      return image ? <div className="collection-detail-hero"><Copy config={b.config} heading/><MediaImage media={{desktopUrl:view.document.desktopBannerUrl || view.document.mobileBannerUrl,mobileUrl:view.document.mobileBannerUrl || undefined,alt:view.document.name,fit:"cover",focusX:50,focusY:50,aspect:"wide"}}/></div> : <Copy config={b.config} heading/>;
    }
    case "rich-text": return <><Copy config={{eyebrow:b.config.eyebrow,title:b.config.title}}/>
      {b.config.description && <PolicyBody content={b.config.description} className="collection-rich-text"/>}</>;
    case "collection-grid": { const c=b.config; return <><Copy config={c}/><div className={"collection-grid collection-grid--"+c.variant} style={gridStyle(c.desktop,c.mobile)}>{collectionTiles(c.collectionIds,c)}</div></>; }
    case "related-collections": return <><Copy config={b.config}/><div className="collection-grid" style={gridStyle(4,2)}>{collectionTiles(b.config.collectionIds)}</div></>;
    case "collection-banner": return <Banner config={b.config} view={view} appearance={b.appearance}/>;
    case "collection-feature": {
      const c=b.config;
      const rotation=c.rotation || {visibleCount:Math.min(4,c.grid.desktop) as 1|2|3|4,autoplay:false,intervalSec:7 as const,transition:"none" as const,allProducts:false};
      return <div className="collection-feature">
        {c.showBanner && <Banner config={c} view={view} appearance={b.appearance}/>}
        {c.showProducts && hasProducts(b,view) && <div className="collection-feature-shelf" style={surfaceVars(c.productSurface,"paper",true)}>
          <CollectionLookRotation key={b.id+":"+view.revision+":"+(lookContext?.kind==="preview"?lookContext.token:JSON.stringify(c.source))+":"+(view.lookPools?.[b.id]?.total ?? products.length)+":"+products.map(p=>p.id).join(",")}
            variant="feature" blockId={b.id} revision={view.revision} context={lookContext} rotation={rotation}
            initialProducts={products} pool={view.lookPools?.[b.id]} promotions={promotions} display={privateDisplay(c)}
            heading={(c.productTitle || c.productDescription) ? <Copy config={{title:c.productTitle,description:c.productDescription}}/> : undefined}/>
        </div>}
      </div>;
    }
    case "product-grid": case "product-rail": {
      const c=b.config;
      const p=b.config;
      const rail=b.type==="product-rail";
      const page=view.blockPages?.[b.id];
      const target=p.source.mode==="collection" ? {kind:"collection" as const,id:p.source.collectionId} : undefined;
      return <><>{<Copy config={c}/>}
          {rail ? <CollectionRail style={gridStyle(p.grid.desktop,p.grid.mobile,p.grid.tablet,p.grid.aspect)}>{cards(p)}</CollectionRail> : <div className="collection-grid" style={gridStyle(p.grid.desktop,p.grid.mobile,p.grid.tablet,p.grid.aspect)}>{cards(p)}</div>}
          {p.showViewAll && target && <CtaLink target={target} label={p.viewAllLabel || "Xem trọn bộ sưu tập"} view={view}/>}
          {page && !view.preview && page.total > page.pageSize && <nav className="collection-pagination" aria-label="Trang sản phẩm">
            {page.page>1 && <a href={pageHref(page.page-1)}>← Trước</a>}<span>Trang {page.page} / {Math.ceil(page.total/page.pageSize)}</span>
            {page.page*page.pageSize<page.total && <a href={pageHref(page.page+1)}>Sau →</a>}
          </nav>}
        </></>;
    }
    case "shop-the-look": { const c=b.config; return <div className={"collection-split collection-shop-look collection-side-"+c.side}>
      <CollectionLookMedia media={c.media} hotspots={c.hotspots.flatMap(h=>{const p=view.productsById[h.productId];return p?[{...h,href:"/san-pham/"+encodeURIComponent(p.slug),name:p.name}]:[];})}><MediaImage media={c.media}/></CollectionLookMedia>
      <div className="collection-look-content"><Copy config={c}/>
        <CollectionLookRotation key={b.id+":"+view.revision+":"+(lookContext?.kind==="preview"?lookContext.token:JSON.stringify(c.source))+":"+(view.lookPools?.[b.id]?.total ?? products.length)+":"+products.map(p=>p.id).join(",")}
          blockId={b.id} revision={view.revision} context={lookContext} rotation={c.rotation}
          initialProducts={products} pool={view.lookPools?.[b.id]} promotions={promotions} display={privateDisplay()}/>
      </div>
    </div>; }
    case "product-spotlight": { const c=b.config, p=products[0]; if (!p) return null;
      const price=getStoreProductPrice(p,promotions).salePrice;
      return <div className={"collection-split collection-side-"+c.side}><div>{c.media ? <MediaImage media={c.media}/> : p.images[0] && <MediaImage media={{desktopUrl:p.images[0].url,alt:p.name,fit:"cover",focusX:50,focusY:50,aspect:"square"}}/>}</div>
        <div><Copy config={c}/><h3>{p.name}</h3><strong>{p.isPremiumGemstone || !price ? "Liên hệ" : formatStorePrice(price)}</strong><p><CtaLink target={{kind:"product",id:p.id}} label={c.ctaLabel || "Khám phá thiết kế"} view={view}/></p></div>
      </div>; }
    case "image-text": { const c=b.config; return <div className={"collection-split collection-side-"+c.side}><MediaImage media={c.media}/><div><Copy config={c}/>{c.cta && <CtaLink target={c.cta.target} label={c.cta.label} view={view}/>}</div></div>; }
    case "editorial-mosaic": return <><Copy config={b.config}/><div className="collection-grid collection-grid--editorial" style={gridStyle(2,1)}>{b.config.items.map((i,n)=>{const link=href(i.target,view);return link ? <a href={link} key={n}><MediaImage media={i.media}/></a> : <MediaImage key={n} media={i.media}/>;})}</div></>;
    case "video": return b.config.url ? <><Copy config={b.config}/><CollectionVideo url={b.config.url} poster={b.config.poster?.desktopUrl} autoplay={b.config.autoplay && !view.preview}/>{b.config.cta && <CtaLink target={b.config.cta.target} label={b.config.cta.label} view={view}/>}</> : null;
    case "divider": return <div className={b.config.line ? "collection-divider" : ""} style={{paddingTop:space[b.config.spacing]}}/>;
  }
}
function hasProducts(block: LayoutBlock, view: CollectionView) {
  return (view.blockProducts[block.id] || []).some(id=>Boolean(view.productsById[id])) ||
    (view.lookPools?.[block.id]?.total || 0)>0 || (view.blockPages?.[block.id]?.total || 0)>0;
}
function emptyReason(block: LayoutBlock, view: CollectionView): string | undefined {
  if (block.type==="collection-grid" || block.type==="related-collections") {
    if (!block.config.collectionIds.some(id=>Boolean(view.collectionsById[id])))
      return "Chưa có bộ sưu tập nào đủ điều kiện hiển thị. Kiểm tra trạng thái xuất bản và ảnh bìa.";
  }
  if ((block.type==="product-grid" || block.type==="product-rail" || block.type==="product-spotlight") && !hasProducts(block,view))
    return "Chưa có sản phẩm nào đủ điều kiện hiển thị. Kiểm tra nguồn sản phẩm.";
  if (block.type==="collection-feature" && block.config.showProducts && !hasProducts(block,view))
    return "Chưa có sản phẩm nào đủ điều kiện hiển thị. Kiểm tra nguồn sản phẩm.";
}
function shouldRender(block: LayoutBlock, view: CollectionView) {
  if (view.preview) return true;
  if (block.type==="collection-feature")
    return Boolean((block.config.showBanner && (block.config.media || block.config.texture)) ||
      (block.config.showProducts && hasProducts(block,view)));
  if (emptyReason(block,view)) return false;
  return true;
}
export function CollectionRenderer({ view, promotions = [], query="", lookContext }: { view: CollectionView; promotions?: StorePromotion[]; query?:string; lookContext?:LookContext }) {
  const blocks=view.document.layout.blocks.filter(b=>b.enabled && shouldRender(b,view));
  const content=<main className="collection-page">
    {!blocks.length && <div className="collection-empty"><h1>Bộ sưu tập</h1><p>Nội dung đang được cập nhật.</p></div>}
    {blocks.map(b=><section key={b.id} id={b.anchor} data-collection-block={b.id} className={["collection-section","collection-width-"+b.appearance.width,"collection-theme-"+b.appearance.theme,"collection-visible-"+b.visibility,"collection-align-"+b.appearance.align,"collection-scale-"+b.appearance.scale, ...(b.type==="collection-banner" || b.type==="collection-feature"?["collection-section--banner"]:b.appearance.customSurface?["collection-section--custom"]:[])].join(" ")}
      style={{...surfaceVars(b.appearance.customSurface,b.appearance.theme),"--collection-top":space[b.appearance.top],"--collection-bottom":space[b.appearance.bottom],"--collection-mobile-top":mobileSpace[b.appearance.top],"--collection-mobile-bottom":mobileSpace[b.appearance.bottom],"--block-gap":space[b.appearance.gap]} as CSSProperties}>
      <Block block={b} view={view} promotions={promotions} query={query} lookContext={lookContext}/>
      {view.preview && emptyReason(b,view) && <p className="collection-preview-warning" role="status">{emptyReason(b,view)}</p>}
    </section>)}
  </main>;
  return view.preview ? <CollectionPreviewGuard>{content}</CollectionPreviewGuard> : content;
}
