// Framework-independent contract. Copies in the two Next applications are checked by the parity test.
export const blockTypes = ["page-heading","rich-text","collection-grid","collection-banner","collection-feature","product-grid","product-rail","shop-the-look","product-spotlight","image-text","editorial-mosaic","video","divider","related-collections"] as const;
export type BlockType = typeof blockTypes[number];
export type Spacing = "none"|"xs"|"sm"|"md"|"lg"|"xl";
export type Theme = "paper"|"white"|"soft-sage"|"warm-neutral"|"emerald"|"charcoal";
export type Media = { desktopUrl: string; mobileUrl?: string; alt: string; fit: "cover"|"contain"; focusX: number; focusY: number; aspect: "wide"|"landscape"|"square"|"portrait"; mobileAspect?: "wide"|"landscape"|"square"|"portrait" };
export type Target = { kind: "collection"|"product"; id: string } | { kind: "internal"; href: string };
export type Cta = { label: string; target: Target };
export type Sort = "curated"|"newest"|"price-asc"|"price-desc";
export type Rules = { kind?: "JEWELRY"|"GEMSTONE"|"OTHER"; categoryId?: string; stoneId?: string; isNew?: boolean; inStock?: boolean };
export type Membership = { mode: "manual"|"rules"|"hybrid"; productIds: string[]; rules: Rules };
export type ProductSource = { mode: "manual"; productIds: string[] } | { mode: "collection"; collectionId: string; sort: Sort; limit: number } | { mode: "current-collection"; sort: Sort; limit: number };
export type FeatureVisibleCount = 1 | 2 | 3 | 4;
export type LookVisibleCount = FeatureVisibleCount | 5 | 6;
export type LookInterval = 5 | 7 | 10 | 15;
export type HexColor = string;
export type ColorStop = { hex: HexColor; opacity: number; position: number };
export type BackgroundStyle =
  | { mode: "preset"; theme: Theme }
  | { mode: "solid"; hex: HexColor; opacity: number }
  | { mode: "gradient"; angle: number; stops: ColorStop[] };
export type SurfaceStyle = { background: BackgroundStyle; textColor?: "auto" | HexColor; ctaColor?: "auto" | HexColor };
export const themeColors: Record<Theme,string> = { paper:"#F7F6F2", white:"#FFFFFF", "soft-sage":"#E4ECE5", "warm-neutral":"#EBE7DF", emerald:"#123F36", charcoal:"#2F2C27" };
export const hexColor = (v:unknown): v is string => typeof v==="string" && /^#[0-9a-f]{6}$/i.test(v);
export type RotationConfig<T extends LookVisibleCount = LookVisibleCount> = { visibleCount: T; autoplay: boolean; intervalSec: LookInterval; transition: "fade" | "none"; allProducts: boolean };
export type LookRotation = RotationConfig;
export const defaultLookRotation: RotationConfig<4> = { visibleCount: 4, autoplay: true, intervalSec: 7, transition: "fade", allProducts: false };
// Existing snapshots stay static until an editor opts into rotation.
export function normalizeLookRotation(value?: LookRotation): LookRotation {
  return value ? { ...defaultLookRotation, ...value } : { ...defaultLookRotation, autoplay: false };
}
export type Appearance = { theme: Theme; width: "container"|"wide"|"full"; top: Spacing; bottom: Spacing; gap: Spacing; align: "left"|"center"|"right"; scale: "small"|"normal"|"large"|"display"; customSurface?: SurfaceStyle };
export type Grid = { desktop: 2|3|4|5|6; tablet: 2|3|4; mobile: 1|2; aspect: "square"|"portrait"|"landscape" };
type Copy = { eyebrow?: string; title?: string; description?: string };
export type BannerHeight = "auto"|"compact"|"standard"|"tall";
type Banner = Copy & { media?: Media; texture?: Media; variant: "image-right"|"image-left"|"full-image"|"centered"; cta?: Cta; bannerHeight?: BannerHeight };
type Products = Copy & { source: ProductSource; grid: Grid; limit: number; inStock: boolean; showPrice: boolean; showWishlist: boolean; showQuickAdd: boolean; showViewAll: boolean; viewAllLabel?: string };
export type BlockConfig = {
  "page-heading": Copy; "rich-text": Copy;
  "collection-grid": Copy & { collectionIds: string[]; desktop: 2|3|4; mobile: 1|2; variant: "grid"|"editorial"|"compact"; showName: boolean; showDescription: boolean; showCount: boolean; showArrow: boolean };
  "collection-banner": Banner;
  "collection-feature": Banner & Products & { showBanner: boolean; showProducts: boolean; layout: "grid"|"rail"; productTitle?: string; productDescription?: string; rotation?: RotationConfig<FeatureVisibleCount>; productSurface?: SurfaceStyle };
  "product-grid": Products; "product-rail": Products;
  "shop-the-look": Copy & { media?: Media; source: ProductSource; side: "left"|"right"; hotspots: Array<{ productId: string; x: number; y: number }>; rotation?: LookRotation };
  "product-spotlight": Copy & { productId: string; media?: Media; side: "left"|"right"; ctaLabel?: string };
  "image-text": Copy & { media?: Media; side: "left"|"right"; cta?: Cta };
  "editorial-mosaic": Copy & { items: Array<{ media: Media; target?: Target }> };
  "video": Copy & { url: string; poster?: Media; autoplay: boolean; cta?: Cta };
  "divider": { spacing: Spacing; line: boolean };
  "related-collections": Copy & { collectionIds: string[] };
};
export type LayoutBlock = { [K in BlockType]: { id: string; type: K; enabled: boolean; visibility: "all"|"desktop"|"mobile"; anchor?: string; appearance: Appearance; config: BlockConfig[K] } }[BlockType];
export type CollectionLayout = { schemaVersion: 1; blocks: LayoutBlock[] };
export type CollectionDocument = { name: string; slug: string; summary: string; coverUrl: string; desktopBannerUrl: string; mobileBannerUrl: string; seoTitle: string; seoDescription: string; featured: boolean; sortOrder: number; membership: Membership; includeSoldOut: boolean; showFilters?: boolean; layout: CollectionLayout };
export const emptyLayout = (): CollectionLayout => ({ schemaVersion: 1, blocks: [] });
export const emptyDocument = (): CollectionDocument => ({ name: "", slug: "", summary: "", coverUrl: "", desktopBannerUrl: "", mobileBannerUrl: "", seoTitle: "", seoDescription: "", featured: false, sortOrder: 0, membership: { mode: "manual", productIds: [], rules: {} }, includeSoldOut: true, layout: emptyLayout() });
export function createBlock(type: BlockType, id: string): LayoutBlock {
  const base = { id, enabled: true, visibility: "all" as const, appearance: { theme: "paper" as const, width: "wide" as const, top: "md" as const, bottom: "md" as const, gap: "md" as const, align: "left" as const, scale: "normal" as const } };
  const p = { title: "", source: { mode: "manual" as const, productIds: [] }, grid: { desktop: 4 as const, tablet: 3 as const, mobile: 2 as const, aspect: "portrait" as const }, limit: 4, inStock: false, showPrice: true, showWishlist: true, showQuickAdd: false, showViewAll: true };
  const configs: BlockConfig = {
    "page-heading": { title: "" }, "rich-text": { description: "" },
    "collection-grid": { collectionIds: [], desktop: 4, mobile: 2, variant: "grid", showName: true, showDescription: true, showCount: false, showArrow: true },
    "collection-banner": { variant: "image-right", bannerHeight: "auto" },
    "collection-feature": { ...p, variant: "image-right", bannerHeight: "auto", showBanner: true, showProducts: true, layout: "grid", rotation: { ...defaultLookRotation } },
    "product-grid": p, "product-rail": p,
    "shop-the-look": { source: p.source, side: "left", hotspots: [], rotation: { ...defaultLookRotation } },
    "product-spotlight": { productId: "", side: "left" },
    "image-text": { side: "left" }, "editorial-mosaic": { items: [] },
    "video": { url: "", autoplay: false }, "divider": { spacing: "md", line: true },
    "related-collections": { collectionIds: [] }
  };
  return { ...base, type, config: configs[type] } as LayoutBlock;
}
export const slugifyCollection = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/đ/g,"d").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,160);
export const safeMediaUrl = (s: unknown): s is string => {
  if (typeof s !== "string" || !s || s.length > 2048 || /[\x00-\x20\\]/.test(s)) return false;
  if (/^\/(?!\/)/.test(s)) return true;
  try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password; } catch { return false; }
};
export const safeInternal = (s: unknown): s is string => {
  if (typeof s !== "string" || s.length > 2048 || !/^\/(?!\/)[a-zA-Z0-9/_?=&%.-]*$/.test(s)) return false;
  let decoded=s;
  try { for(let i=0;i<3;i++){const next=decodeURIComponent(decoded);if(next===decoded)break;decoded=next;} } catch { return false; }
  if (/[^a-zA-Z0-9/_?=&%.-]/.test(decoded) || decoded.includes("..") || decoded.includes("//") || /%[0-9a-f]{2}/i.test(decoded)) return false;
  const [path,query=""]=decoded.split("?");
  if (/(^|\/)(admin|dashboard|api|redirect|redirector|out|go)(\/|$)/i.test(path)) return false;
  return !/(^|&)(url|redirect|redirect_uri|redirect_url|return|returnurl|next|dest|destination|to)=/i.test(query);
};
export const uuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s);
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: Record<string,unknown>, allowed: readonly string[]) => Object.keys(v).every(k=>allowed.includes(k));
const one = (v: unknown, values: readonly unknown[]) => values.includes(v);
const str = (v: unknown, max = 4000) => typeof v === "string" && v.length <= max;
const ids = (v: unknown, max: number) => Array.isArray(v) && v.length <= max && v.every(uuid) && new Set(v).size === v.length;
const integer = (v: unknown, min: number, max: number) => Number.isInteger(v) && Number(v) >= min && Number(v) <= max;
const spacing = ["none","xs","sm","md","lg","xl"];
const media = (v: unknown) => object(v) && keys(v,["desktopUrl","mobileUrl","alt","fit","focusX","focusY","aspect","mobileAspect"]) && safeMediaUrl(v.desktopUrl) && (!v.mobileUrl || safeMediaUrl(v.mobileUrl)) && str(v.alt,300) && one(v.fit,["cover","contain"]) && integer(v.focusX,0,100) && integer(v.focusY,0,100) && one(v.aspect,["wide","landscape","square","portrait"]) && (!v.mobileAspect || one(v.mobileAspect,["wide","landscape","square","portrait"]));
const target = (v: unknown) => object(v) && (v.kind === "internal" ? keys(v,["kind","href"]) && safeInternal(v.href) : keys(v,["kind","id"]) && one(v.kind,["collection","product"]) && uuid(v.id));
const cta = (v: unknown) => object(v) && keys(v,["label","target"]) && typeof v.label === "string" && v.label.trim().length > 0 && v.label.trim().length <= 100 && target(v.target);
const source = (v: unknown, max = 24) => object(v) && (v.mode === "manual" ? keys(v,["mode","productIds"]) && ids(v.productIds,max) : keys(v,v.mode==="collection"?["mode","collectionId","sort","limit"]:["mode","sort","limit"]) && one(v.mode,["collection","current-collection"]) && (v.mode !== "collection" || uuid(v.collectionId)) && one(v.sort,["curated","newest","price-asc","price-desc"]) && integer(v.limit,1,max));
const rotation = (v: unknown, max: 4 | 6) => object(v) && keys(v,["visibleCount","autoplay","intervalSec","transition","allProducts"]) &&
  integer(v.visibleCount,1,max) && typeof v.autoplay === "boolean" && one(v.intervalSec,[5,7,10,15]) &&
  one(v.transition,["fade","none"]) && typeof v.allProducts === "boolean";
const grid = (v: unknown) => object(v) && keys(v,["desktop","tablet","mobile","aspect"]) && one(v.desktop,[2,3,4,5,6]) && one(v.tablet,[2,3,4]) && one(v.mobile,[1,2]) && one(v.aspect,["square","portrait","landscape"]);
const products = (v: Record<string, unknown>) => source(v.source) && grid(v.grid) && integer(v.limit,1,24) && ["inStock","showPrice","showWishlist","showQuickAdd","showViewAll"].every(k => typeof v[k] === "boolean") && (v.viewAllLabel === undefined || str(v.viewAllLabel,100));
const banner = (v: Record<string, unknown>) => (!v.media || media(v.media)) && (!v.texture || media(v.texture)) && one(v.variant,["image-right","image-left","full-image","centered"]) && (v.bannerHeight===undefined || one(v.bannerHeight,["auto","compact","standard","tall"])) && (!v.cta || cta(v.cta));
const copy = (v: Record<string, unknown>) => ["eyebrow","title","description"].every(k => v[k] === undefined || str(v[k]));
const surface = (v:unknown):boolean => {
  if(!object(v) || !keys(v,["background","textColor","ctaColor"]) ||
    ![v.textColor,v.ctaColor].every(c=>c===undefined || c==="auto" || hexColor(c)) || !object(v.background)) return false;
  const b=v.background;
  const percent=(n:unknown)=>integer(n,0,100);
  if(b.mode==="preset") return keys(b,["mode","theme"]) && one(b.theme,Object.keys(themeColors));
  if(b.mode==="solid") return keys(b,["mode","hex","opacity"]) && hexColor(b.hex) && percent(b.opacity);
  if(b.mode!=="gradient" || !keys(b,["mode","angle","stops"]) || !integer(b.angle,0,359) ||
    !Array.isArray(b.stops) || b.stops.length<2 || b.stops.length>3) return false;
  let previous=-1;
  return b.stops.every(s=>{if(!object(s) || !keys(s,["hex","opacity","position"]) || !hexColor(s.hex) ||
    !percent(s.opacity) || !percent(s.position) || Number(s.position)<previous) return false;
    previous=Number(s.position);return true;});
};
type RGB = [number,number,number];
const rgb = (hex:string):RGB => [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)) as RGB;
const mix = (a:RGB,b:RGB,t:number):RGB => a.map((v,i)=>v*t+b[i]*(1-t)) as RGB;
const luminance = (c:RGB) => {
  const v=c.map(n=>{const x=n/255;return x<=0.04045 ? x/12.92 : ((x+0.055)/1.055)**2.4;});
  return .2126*v[0]+.7152*v[1]+.0722*v[2];
};
export function colorContrast(a:RGB,b:RGB) {
  const x=luminance(a),y=luminance(b);
  return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
const rgba = (c:RGB,alpha:number) => `rgba(${c.join(",")},${alpha})`;
// CSS is generated exclusively from validated colors and numeric values.
export function resolveSurface(value:SurfaceStyle|undefined,theme:Theme="paper") {
  const safe=value && surface(value) ? value : undefined;
  const bg=safe?.background || {mode:"preset" as const,theme};
  const base=rgb(themeColors.paper);
  const stops=bg.mode==="gradient" ? bg.stops.map(s=>({color:rgb(s.hex),alpha:s.opacity/100,position:s.position})) :
    [{color:rgb(bg.mode==="solid"?bg.hex:themeColors[bg.theme]),alpha:bg.mode==="solid"?bg.opacity/100:1,position:0}];
  const samples:RGB[]=[];
  for(let i=0;i<stops.length;i++) {
    const s=stops[i], color=mix(s.color,base,s.alpha);samples.push(color);
    if(i+1<stops.length) {
      const n=stops[i+1],next=mix(n.color,base,n.alpha);
      for(const t of [.25,.5,.75]) samples.push(mix(color,next,t));
    }
  }
  const worst=(color:RGB, backgrounds:RGB[])=>Math.min(...backgrounds.map(b=>colorContrast(color,b)));
  const dark=rgb("#123F36"),light=rgb("#FFFFFF");
  const explicit=safe?.textColor && safe.textColor!=="auto" ? safe.textColor : undefined;
  let foreground=explicit || (worst(dark,samples)>=worst(light,samples)?"#123F36":"#FFFFFF");
  let scrim: {color:RGB;alpha:number}|undefined;
  let effective=samples;
  if(!explicit && worst(rgb(foreground),samples)<4.5) {
    const overlay=foreground==="#FFFFFF" ? rgb("#000000") : rgb("#FFFFFF");
    for(let a=.1;a<=.95;a+=.05) {
      const adjusted=samples.map(s=>mix(overlay,s,a));
      if(worst(rgb(foreground),adjusted)>=4.5) {scrim={color:overlay,alpha:a};effective=adjusted;break;}
    }
  }
  const cta=safe?.ctaColor && safe.ctaColor!=="auto" ? safe.ctaColor : foreground;
  const colorCss=(s:typeof stops[number])=>rgba(s.color,s.alpha);
  const background=bg.mode==="gradient" ?
    `linear-gradient(${bg.angle}deg,${stops.map(s=>colorCss(s)+" "+s.position+"%").join(",")})` : colorCss(stops[0]);
  const css=scrim ? `linear-gradient(${rgba(scrim.color,scrim.alpha)},${rgba(scrim.color,scrim.alpha)}),${background}` : background;
  const contrast=Math.min(worst(rgb(foreground),effective),worst(rgb(cta),effective));
  return {background:css,foreground,cta,contrast,needsReview:contrast<4.5,scrim:Boolean(scrim)};
}
const appearance = (v: unknown) => object(v) && keys(v,["theme","width","top","bottom","gap","align","scale","customSurface"]) && (v.customSurface===undefined || surface(v.customSurface)) && one(v.theme,["paper","white","soft-sage","warm-neutral","emerald","charcoal"]) && one(v.width,["container","wide","full"]) && [v.top,v.bottom,v.gap].every(x=>one(x,spacing)) && one(v.align,["left","center","right"]) && one(v.scale,["small","normal","large","display"]);
const productKeys=["source","grid","limit","inStock","showPrice","showWishlist","showQuickAdd","showViewAll","viewAllLabel"];
const bannerKeys=["media","texture","variant","cta","bannerHeight"];
const configKeys: Record<BlockType,readonly string[]>={
  "page-heading":[],"rich-text":[],"collection-grid":["collectionIds","desktop","mobile","variant","showName","showDescription","showCount","showArrow"],
  "collection-banner":bannerKeys,"collection-feature":[...bannerKeys,...productKeys,"showBanner","showProducts","layout","rotation","productTitle","productDescription","productSurface"],
  "product-grid":productKeys,"product-rail":productKeys,"shop-the-look":["media","source","side","hotspots","rotation"],
  "product-spotlight":["productId","media","side","ctaLabel"],"image-text":["media","side","cta"],
  "editorial-mosaic":["items"],"video":["url","poster","autoplay","cta"],"divider":["spacing","line"],"related-collections":["collectionIds"]
};
export function validateLayout(value: unknown): string | null {
  if (!object(value) || value.schemaVersion !== 1 || !Array.isArray(value.blocks) || value.blocks.length > 100) return "Bố cục không hợp lệ hoặc vượt 100 khối.";
  const seen = new Set<string>(), anchors = new Set<string>();
  for (const b of value.blocks) {
    if (!object(b) || !keys(b,["id","type","enabled","visibility","anchor","appearance","config"]) || !uuid(b.id) || seen.has(b.id) || !one(b.type,blockTypes) || typeof b.enabled !== "boolean" || !one(b.visibility,["all","desktop","mobile"]) || !appearance(b.appearance) || !object(b.config)) return "Khối nội dung không hợp lệ hoặc trùng ID.";
    seen.add(b.id);
    if (b.anchor !== undefined) { if (!str(b.anchor,100) || !/^[a-z][a-z0-9-]*$/.test(String(b.anchor)) || anchors.has(String(b.anchor))) return "Điểm neo không hợp lệ hoặc bị trùng."; anchors.add(String(b.anchor)); }
    const c = b.config;
    if (!keys(c,[...(b.type==="divider"?[]:["eyebrow","title","description"]),...configKeys[b.type as BlockType]])) return "Khối chứa trường không được hỗ trợ.";
    if (!copy(c)) return "Nội dung văn bản quá dài.";
    let ok = true;
    switch (b.type as BlockType) {
      case "collection-grid": ok = ids(c.collectionIds,100) && one(c.desktop,[2,3,4]) && one(c.mobile,[1,2]) && one(c.variant,["grid","editorial","compact"]) && ["showName","showDescription","showCount","showArrow"].every(k=>typeof c[k]==="boolean"); break;
      case "collection-banner": ok = banner(c); break;
      case "collection-feature": ok = banner(c) && (c.rotation===undefined ? products(c) :
        rotation(c.rotation,4) && source(c.source,1000) && grid(c.grid) && integer(c.limit,1,24) &&
        ["inStock","showPrice","showWishlist","showQuickAdd","showViewAll"].every(k=>typeof c[k]==="boolean") &&
        (c.viewAllLabel===undefined || str(c.viewAllLabel,100))) &&
        (c.productTitle===undefined || str(c.productTitle,180)) && (c.productDescription===undefined || str(c.productDescription,4000)) &&
        (c.productSurface===undefined || surface(c.productSurface)) &&
        typeof c.showBanner === "boolean" && typeof c.showProducts === "boolean" && one(c.layout,["grid","rail"]); break;
      case "product-grid": case "product-rail": ok = products(c); break;
      case "shop-the-look": ok = (!c.media || media(c.media)) && (c.rotation === undefined || rotation(c.rotation,6)) && source(c.source,c.rotation === undefined ? 24 : 1000) && one(c.side,["left","right"]) && Array.isArray(c.hotspots) && c.hotspots.length <= 4 && c.hotspots.every(h=>object(h)&&keys(h,["productId","x","y"])&&uuid(h.productId)&&integer(h.x,0,100)&&integer(h.y,0,100)); break;
      case "product-spotlight": ok = (c.productId === "" || uuid(c.productId)) && (!c.media || media(c.media)) && one(c.side,["left","right"]) && (!c.ctaLabel || str(c.ctaLabel,100)); break;
      case "image-text": ok = (!c.media || media(c.media)) && one(c.side,["left","right"]) && (!c.cta || cta(c.cta)); break;
      case "editorial-mosaic": ok = Array.isArray(c.items) && c.items.length <= 4 && c.items.every(i=>object(i)&&keys(i,["media","target"])&&media(i.media)&&(!i.target||target(i.target))); break;
      case "video": ok = (c.url === "" || safeMediaUrl(c.url)) && (!c.poster || media(c.poster)) && typeof c.autoplay === "boolean" && (!c.cta || cta(c.cta)); break;
      case "divider": ok = one(c.spacing,spacing) && typeof c.line === "boolean"; break;
      case "related-collections": ok = ids(c.collectionIds,100); break;
    }
    if (!ok) return "Cấu hình khối " + String(b.type) + " không hợp lệ.";
  }
  return null;
}
export function validateDocument(v: unknown, landing = false): string | null {
  if (!object(v) || new TextEncoder().encode(JSON.stringify(v)).byteLength > 1_048_576) return "Dữ liệu vượt giới hạn 1 MiB.";
  if (Object.keys(v).some(k=>!["name","slug","summary","coverUrl","desktopBannerUrl","mobileBannerUrl","seoTitle","seoDescription","featured","sortOrder","membership","includeSoldOut","showFilters","layout"].includes(k)) || (v.showFilters!==undefined && typeof v.showFilters!=="boolean")) return "Thông tin bộ sưu tập chứa trường không hợp lệ.";
  if (!landing && (!str(v.name,180) || !String(v.name).trim() || !str(v.slug,160) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(v.slug)) || ["public","preview","admin"].includes(String(v.slug)))) return "Tên hoặc đường dẫn bộ sưu tập không hợp lệ.";
  if (!["summary","seoTitle","seoDescription"].every(k=>str(v[k],k==="seoTitle"?180:4000)) || !["coverUrl","desktopBannerUrl","mobileBannerUrl"].every(k=>v[k]===""||safeMediaUrl(v[k])) || typeof v.featured !== "boolean" || !integer(v.sortOrder,0,1000000) || typeof v.includeSoldOut !== "boolean") return "Thông tin bộ sưu tập không hợp lệ.";
  const m=v.membership;
  if (!object(m) || !keys(m,["mode","productIds","rules"]) || !one(m.mode,["manual","rules","hybrid"]) || !ids(m.productIds,1000) || !object(m.rules)) return "Danh sách sản phẩm không hợp lệ.";
  const r=m.rules;
  if (Object.keys(r).some(k=>!["kind","categoryId","stoneId","isNew","inStock"].includes(k)) || (r.kind !== undefined && !one(r.kind,["JEWELRY","GEMSTONE","OTHER"])) || [r.categoryId,r.stoneId].some(x=>x!==undefined&&!uuid(x)) || [r.isNew,r.inStock].some(x=>x!==undefined&&typeof x!=="boolean")) return "Bộ lọc sản phẩm không hợp lệ.";
  return validateLayout(v.layout);
}

// A draft can be incomplete. Publishing must leave a usable public layout.
export function validatePublish(d: CollectionDocument, landing = false): string | null {
  if (!d.layout.blocks.some(b=>b.enabled)) return "Hãy bật ít nhất một khối trước khi đăng.";
  for (const b of d.layout.blocks.filter(b=>b.enabled)) {
    const c=b.config;
    if(b.appearance.customSurface && resolveSurface(b.appearance.customSurface,b.appearance.theme).needsReview)
      return "Màu chữ hoặc CTA chưa đủ tương phản. Hãy dùng màu tự động hoặc chỉnh màu nền.";
    if(b.type==="collection-feature" && b.config.productSurface && resolveSurface(b.config.productSurface,"paper").needsReview)
      return "Màu khu sản phẩm chưa đủ tương phản. Hãy dùng màu tự động hoặc chỉnh màu nền.";
    if (landing && (b.type === "shop-the-look" || b.type === "collection-feature") && b.config.source.mode === "current-collection") return "Trang tổng hợp không có bộ sưu tập hiện tại. Hãy chọn nguồn khác cho khối ảnh phong cách.";
    if (b.type==="page-heading" && !b.config.title?.trim()) return "Tiêu đề trang còn trống.";
    if (b.type==="rich-text" && !b.config.description?.trim()) return "Khối văn bản còn trống.";
    if ((b.type==="collection-grid" || b.type==="related-collections") && !b.config.collectionIds.length) return "Hãy chọn bộ sưu tập cho khối liên quan.";
    if (b.type==="collection-banner" && !b.config.media) return "Hãy chọn ảnh cho banner.";
    if (b.type==="product-spotlight" && !uuid(b.config.productId)) return "Hãy chọn sản phẩm chủ đạo.";
    if (b.type==="video" && !safeMediaUrl(b.config.url)) return "Hãy chọn video cho khối.";
    if (b.type==="collection-feature" && ((!b.config.showBanner && !b.config.showProducts) || (b.config.showBanner && !b.config.media))) return "Hãy chọn ảnh hoặc sản phẩm hiển thị cho khối nổi bật.";
    if ("source" in c && c.source.mode==="manual" && !c.source.productIds.length && !(b.type==="collection-feature" && !b.config.showProducts)) return "Hãy chọn sản phẩm cho khối.";
    if ((b.type==="shop-the-look" || b.type==="image-text") && !b.config.media) return "Hãy chọn ảnh cho khối.";
    if (b.type==="editorial-mosaic" && b.config.items.length<2) return "Khối ghép ảnh cần ít nhất hai ảnh.";
  }
  return null;
}
