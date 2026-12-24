"use client";

import { useEffect, useRef, useState, type CSSProperties, type FocusEvent, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { normalizeApiBaseUrl } from "../lib/api-base";
import { useWishlist } from "./wishlist-provider";

type MenuId = "trang-suc" | "da-quy" | "san-pham";
type NavMenuId = Exclude<MenuId, "san-pham">;

type MenuStone = { id: string; name: string; slug: string; imageUrl?: string; appliedCategoryIds?: string[]; availableCategoryIds?: string[]; sortOrder?: number };
type MenuCategory = { id: string; name: string; slug: string; kind: "JEWELRY" | "GEMSTONE" | "OTHER"; usage: "PRODUCT_CATEGORY" | "GEMSTONE_TYPE"; level: number; parentId?: string | null; status: "ACTIVE" | "INACTIVE"; imageUrl?: string | null; sortOrder?: number };
type ApiMaterialOption = { id: string; name: string; scope: "JEWELRY" | "GEMSTONE"; kind: "MATERIAL" | "STONE"; active: boolean; imageUrl?: string | null; slug?: string; sortOrder?: number; appliedCategoryIds?: string[]; availableCategoryIds?: string[] };
type StoreCartLine = { key: string; productId: string; variantId: string | null; slug: string; name: string; sku: string; price: number; shape?: string | null; quality: string | null; beadSize: string | null; carat?: number | null; gemstoneQuality?: string | null; quantity: number; stock: number };
type ShopMenuEditorialMedia = { enabled: boolean; kind: "image" | "video"; imageUrl: string; videoUrl: string; posterUrl: string; altText: string; topLine: string; bottomLine: string };
const defaultShopMenuEditorialMedia: ShopMenuEditorialMedia = { enabled: true, kind: "image", imageUrl: "/images/geme-ring-editorial.png", videoUrl: "", posterUrl: "/images/geme-ring-editorial.png", altText: "Nhẫn kim cương GEME trên nền lụa sáng", topLine: "TIMELESS", bottomLine: "ELEGANCE" };
const CART_STORAGE_KEY = "geme-cart-v1";
function readStoreCart(): StoreCartLine[] {
  try {
    const value = JSON.parse(sessionStorage.getItem(CART_STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value.filter((item) => item && typeof item.key === "string") as StoreCartLine[] : [];
  } catch { return []; }
}
const money = (value: number) => `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;
const categoryShape = (name: string): "diamond" | "ring" | "bracelet" | "circle" | "necklace" | "pendant" | "earrings" => /nhẫn/i.test(name) ? "ring" : /dây chuyền/i.test(name) ? "necklace" : /mặt dây/i.test(name) ? "pendant" : /hoa tai|bông tai/i.test(name) ? "earrings" : /lắc|vòng/i.test(name) ? "bracelet" : "diamond";
const materialsApiBase = normalizeApiBaseUrl(process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
type ProductSearchResult = { id: string; name: string; sku: string; slug: string; imageUrl: string; price: number; isPremiumGemstone: boolean };
const fallbackStoneImages: Record<string, string> = {
  "Thạch anh tím": "/assets/gemstone-quartz.png", Moonstone: "/assets/gemstone-moonstone.png", "Ngọc bích": "/assets/gemstone-jadeite.png",
  Opal: "/assets/gemstone-opal.png", Ruby: "/assets/gemstone-ruby.png", Tourmaline: "/assets/gemstone-tourmaline.png",
  Peridot: "/assets/gemstone-peridot.png", Aquamarine: "/assets/gemstone-aquamarine.png", Topaz: "/assets/gem-4-crisp.jpg",
};
const slugifyStone = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
function HeaderIcon({ name }: { name: "search" | "heart" | "user" | "bag" }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.45, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (name === "search") return <svg {...common}><circle cx="10.8" cy="10.8" r="6.2" /><path d="m15.4 15.4 4.2 4.2" /></svg>;
  if (name === "heart") return <svg {...common}><path d="M20.8 8.8c0 5-8.8 10.3-8.8 10.3S3.2 13.8 3.2 8.8A4.5 4.5 0 0 1 12 6.5a4.5 4.5 0 0 1 8.8 2.3Z" /></svg>;
  if (name === "user") return <svg {...common}><circle cx="12" cy="7.5" r="3.2" /><path d="M5.3 20v-1.6a6.7 6.7 0 0 1 13.4 0V20Z" /></svg>;
  return <svg {...common}><path d="M4.5 8h15l1 12h-17l1-12Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>;
}

function CategoryGlyph({ shape }: { shape: "diamond" | "ring" | "bracelet" | "circle" | "necklace" | "pendant" | "earrings" }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.35, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  if (shape === "diamond") return <svg {...common}><path d="m3 9 4-6h10l4 6-9 12L3 9Z" /><path d="M3 9h18M7 3l5 18 5-18" /></svg>;
  if (shape === "ring") return <svg {...common}><path d="m8 5 4-3 4 3 2 5-6 12-6-12 2-5Z" /><path d="M6 10h12" /></svg>;
  if (shape === "bracelet" || shape === "circle") return <svg {...common}><ellipse cx="12" cy="12" rx={shape === "bracelet" ? "8.7" : "7.8"} ry={shape === "bracelet" ? "6.2" : "7.8"} /><ellipse cx="12" cy="12" rx="5.2" ry="3.6" /></svg>;
  if (shape === "necklace") return <svg {...common}><path d="M5 3c0 6 2.5 10 7 14 4.5-4 7-8 7-14" /><circle cx="12" cy="18" r="2.1" /></svg>;
  if (shape === "pendant") return <svg {...common}><path d="M5 3c0 5 2.2 8 7 11 4.8-3 7-6 7-11" /><path d="m12 14 3 3-3 5-3-5 3-3Z" /></svg>;
  return <svg {...common}><path d="M8 3v3m8-3v3" /><circle cx="8" cy="10" r="2.4" /><circle cx="16" cy="10" r="2.4" /><path d="M8 12.5v7m8-7v7" /></svg>;
}

function JewelryTypeColumn({ categories, activeType, onSelect, selectionMode = false }: { categories: MenuCategory[]; activeType: string | null; onSelect: (type: string) => void; selectionMode?: boolean }) {
  return <div className="mega-column">
    <h3 className="mega-column-title">Theo loại trang sức</h3>
    <div className="mega-category-list">
      {categories.map((category) => <a href={"/san-pham?danh-muc=" + category.slug} className={"mega-category-link" + (activeType === category.id ? " is-selected" : "")} key={category.id} aria-controls={activeType === category.id ? "jewelry-stone-list" : undefined} aria-expanded={activeType === category.id} onMouseEnter={() => onSelect(category.id)} onFocus={() => onSelect(category.id)} onClick={(event) => { if (selectionMode) { event.preventDefault(); event.stopPropagation(); onSelect(category.id); } }}>{category.imageUrl ? <img className="mega-category-thumbnail" src={category.imageUrl} alt="" /> : <CategoryGlyph shape={categoryShape(category.name)} />}<span>{category.name}</span></a>)}
      {!categories.length && <span className="mega-gem-empty">Chưa có danh mục trang sức</span>}
    </div>
  </div>;
}

function JewelryStoneColumn({ stones, showHeading = true, categorySlug = "", mobileCompact = false }: { stones: MenuStone[]; showHeading?: boolean; categorySlug?: string; mobileCompact?: boolean }) {
  const [showAllMobileStones, setShowAllMobileStones] = useState(false);
  const [stoneSearch, setStoneSearch] = useState("");
  const normalizedSearch = stoneSearch.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("vi");
  const matchingStones = mobileCompact && normalizedSearch
    ? stones.filter((stone) => stone.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("vi").includes(normalizedSearch))
    : stones;
  const visibleStones = mobileCompact && !showAllMobileStones ? matchingStones.slice(0, 4) : matchingStones;
  return <div className="mega-column" id="jewelry-stone-list">
    {showHeading && <><h3 className="mega-column-title">Theo loại đá</h3><p className="mega-column-description">{mobileCompact ? "Chọn loại đá để lọc trang sức phù hợp." : `Chọn loại đá để xem ${categorySlug ? "mẫu vòng tay" : "trang sức"} phù hợp.`}</p></>}
    {mobileCompact && showAllMobileStones && stones.length > 4 && <label className="mobile-stone-search" onClick={(event) => event.stopPropagation()}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.7"/><path d="m16 16 4.2 4.2"/></svg>
      <input type="search" value={stoneSearch} onChange={(event) => setStoneSearch(event.target.value)} onClick={(event) => event.stopPropagation()} placeholder="Tìm loại đá" aria-label="Tìm loại đá" />
    </label>}
    <div className={`mega-gem-list${mobileCompact ? " mobile-jewelry-stone-list" : ""}${mobileCompact && showAllMobileStones ? " is-expanded" : ""}`} id={mobileCompact ? "mobile-jewelry-stone-options" : undefined}>
      {visibleStones.map((stone) => <a href={`/san-pham?${categorySlug ? `danh-muc=${categorySlug}&` : ""}loai=${encodeURIComponent(stone.slug)}`} className="mega-gem-link" key={stone.id}>{stone.imageUrl ? <img src={stone.imageUrl} alt="" /> : <span className="mega-gem-placeholder" aria-hidden="true">◇</span>}<span>{stone.name}</span></a>)}
      {!stones.length && <span className="mega-gem-empty">Chưa có loại đá</span>}
      {!mobileCompact && <a className="mega-view-all" href={categorySlug ? `/san-pham?danh-muc=${categorySlug}` : "/san-pham"}>Xem tất cả <span>›</span></a>}
      {mobileCompact && showAllMobileStones && normalizedSearch && !matchingStones.length && <span className="mega-gem-empty">Không tìm thấy loại đá phù hợp</span>}
    </div>
    {mobileCompact && stones.length > 4 && <button className="mobile-stone-toggle" type="button" aria-expanded={showAllMobileStones} aria-controls="mobile-jewelry-stone-options" onClick={(event) => { event.stopPropagation(); setShowAllMobileStones((expanded) => !expanded); if (showAllMobileStones) setStoneSearch(""); }}>{showAllMobileStones ? "Thu gọn" : `Xem tất cả ${stones.length} loại đá`}<span aria-hidden="true">{showAllMobileStones ? "−" : "＋"}</span></button>}
    {mobileCompact && <a className="mega-view-all mobile-stone-products-link" href={categorySlug ? `/san-pham?danh-muc=${categorySlug}` : "/san-pham"}>Xem tất cả sản phẩm <span>›</span></a>}
  </div>;
}

function BraceletCategoryColumn({ categories, activeCategory, onSelect, selectionMode = false }: { categories: MenuCategory[]; activeCategory: string | null; onSelect: (id: string) => void; selectionMode?: boolean }) {
  return <div className="mega-column">
    <h3 className="mega-column-title">Danh mục con</h3>
    <div className="mega-category-list">
      {categories.map((category) => <a href={"/san-pham?danh-muc=" + category.slug} className={"mega-category-link" + (activeCategory === category.id ? " is-selected" : "")} key={category.id} aria-controls={activeCategory === category.id ? "jewelry-stone-list" : undefined} aria-expanded={activeCategory === category.id} onMouseEnter={() => onSelect(category.id)} onFocus={() => onSelect(category.id)} onClick={(event) => { if (selectionMode) { event.preventDefault(); event.stopPropagation(); onSelect(category.id); } }}>{category.imageUrl ? <img className="mega-category-thumbnail" src={category.imageUrl} alt="" /> : <CategoryGlyph shape={categoryShape(category.name)} />}<span>{category.name}</span><span className="mega-sub-chevron">&gt;</span></a>)}
    </div>
  </div>;
}

function GemstoneListColumn({ stones, types, categories, activeStoneId, onSelect, showAll = false }: { stones: Array<Pick<MenuCategory, "id" | "name" | "slug" | "imageUrl">>; types: MenuCategory[]; categories: MenuCategory[]; activeStoneId: string | null; onSelect: (id: string) => void; showAll?: boolean }) {
  const productCategories = categories.filter((item) => item.status === "ACTIVE" && item.kind === "GEMSTONE" && item.level === 2 && item.usage === "PRODUCT_CATEGORY" && !categories.some((cut) => cut.status === "ACTIVE" && cut.kind === "GEMSTONE" && cut.level === 3 && cut.parentId === item.id)).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const cutsFor = (stoneId: string) => categories.filter((item) => item.status === "ACTIVE" && item.kind === "GEMSTONE" && item.usage === "PRODUCT_CATEGORY" && item.level === 3 && item.parentId === stoneId).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, "vi"));
  return <div className="mega-column" id="gemstone-stone-list">
    {productCategories.length > 0 && <><h3 className="mega-column-title">Danh mục sản phẩm</h3><div className="mega-category-list">{productCategories.map((category) => <a href="/da-quy" className="mega-category-link" key={category.id}>{category.imageUrl ? <img className="mega-category-thumbnail" src={category.imageUrl} alt=""/> : <CategoryGlyph shape="diamond"/>}<span>{category.name}</span><span className="mega-sub-chevron">→</span></a>)}</div></>}
    <h3 className="mega-column-title">Loại đá quý</h3>
    <div className="mega-gem-list mega-gem-list-dense">
      {stones.map((stone) => {
        const cuts = types.some((item) => item.id === stone.id) ? cutsFor(stone.id) : [];
        return <div className="mega-gem-menu-group" key={stone.id}>
          <a href={`/da-quy?loai=${encodeURIComponent(stone.slug)}`} className={`mega-gem-link${activeStoneId === stone.id ? " is-selected" : ""}`} aria-controls={activeStoneId === stone.id ? "gemstone-cut-list" : undefined} aria-expanded={activeStoneId === stone.id} onMouseEnter={() => onSelect(stone.id)} onFocus={() => onSelect(stone.id)}>{stone.imageUrl ? <img src={stone.imageUrl} alt=""/> : <span className="mega-gem-placeholder" aria-hidden="true">◇</span>}<span>{stone.name}</span><span className="mega-sub-chevron">›</span></a>
          {showAll && cuts.length > 0 && <div className="mega-gem-mobile-cuts" aria-label={`Dạng cắt ${stone.name}`}>{cuts.map((cut) => <a href={`/da-quy?loai=${encodeURIComponent(stone.slug)}&cut=${encodeURIComponent(cut.slug)}`} key={cut.id}>{cut.name}</a>)}</div>}
        </div>;
      })}
      {!stones.length && <span className="mega-gem-empty">Chưa có loại đá</span>}
      <a className="mega-view-all" href="/da-quy">Xem tất cả đá quý <span>›</span></a>
    </div>
  </div>;
}

function GemstoneCutColumn({ stone, categories }: { stone?: Pick<MenuCategory, "id" | "name" | "slug">; categories: MenuCategory[] }) {
  const cuts = stone ? categories.filter((item) => item.status === "ACTIVE" && item.kind === "GEMSTONE" && item.usage === "PRODUCT_CATEGORY" && item.level === 3 && item.parentId === stone.id).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, "vi")) : [];
  return <div className="mega-column" id="gemstone-cut-list">
    <h3 className="mega-column-title">{stone ? `Dạng cắt · ${stone.name}` : "Dạng cắt"}</h3>
    {stone && <p className="mega-column-description">Chọn kiểu cắt để lọc mặt đá {stone.name}.</p>}
    <div className="mega-category-list">
      {cuts.map((cut) => <a className="mega-category-link" href={`/da-quy?loai=${encodeURIComponent(stone!.slug)}&cut=${encodeURIComponent(cut.slug)}`} key={cut.id}><CategoryGlyph shape="diamond"/><span>{cut.name}</span></a>)}
      {!cuts.length && <span className="mega-gem-empty">{stone ? "Chưa có dạng cắt cho loại đá này" : "Di chuột vào một loại đá để xem dạng cắt"}</span>}
      {stone && <a className="mega-view-all" href={`/da-quy?loai=${encodeURIComponent(stone.slug)}`}>Xem tất cả {stone.name} <span>›</span></a>}
    </div>
  </div>;
}

function JewelLinks({ showAll = false, categories, stones }: { showAll?: boolean; categories: MenuCategory[]; stones: MenuStone[] }) {
  const [activeType, setActiveType] = useState<string | null>(null);
  const [activeChild, setActiveChild] = useState<string | null>(null);
  const jewelryProductCategories = categories.filter((item) => item.kind === "JEWELRY" && item.usage === "PRODUCT_CATEGORY");
  const rootIds = new Set(jewelryProductCategories.filter((item) => !item.parentId).map((item) => item.id));
  const sortCategories = (items: MenuCategory[]) => items.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, "vi"));
  // Parent links are the source of truth; level is only display metadata and
  // older categories may have been saved with a missing or stale level.
  const typeCategories = sortCategories(jewelryProductCategories.filter((item) => rootIds.has(item.parentId || "")));
  const activeCategory = categories.find((item) => item.id === (activeChild || activeType));
  const children = activeType ? sortCategories(jewelryProductCategories.filter((item) => item.parentId === activeType)) : [];
  const selectedChildren = activeChild ? sortCategories(jewelryProductCategories.filter((item) => item.parentId === activeChild)) : [];
  const showStones = Boolean(activeCategory);
  const stoneCategory = activeChild ? categories.find((item) => item.id === activeChild) : activeCategory;
  const descendants = new Set<string>(stoneCategory ? [stoneCategory.id] : []);
  let grew = true;
  while (grew) {
    grew = false;
    for (const category of jewelryProductCategories) {
      if (category.parentId && descendants.has(category.parentId) && !descendants.has(category.id)) {
        descendants.add(category.id);
        grew = true;
      }
    }
  }
  const selectType = (id: string) => { setActiveType(id); setActiveChild(null); };
  const typeColumn = <JewelryTypeColumn categories={typeCategories} activeType={activeType} onSelect={selectType} selectionMode={showAll} />;
  const secondColumn = activeType && children.length > 0 ? <BraceletCategoryColumn categories={children} activeCategory={activeChild} onSelect={setActiveChild} selectionMode={showAll} /> : null;
  const thirdColumn = activeChild && selectedChildren.length > 0 ? <BraceletCategoryColumn categories={selectedChildren} activeCategory={null} onSelect={setActiveChild} selectionMode={showAll} /> : null;
  const applicableStones = stoneCategory
    ? stones.filter((stone) => {
      const actualCategories = stone.availableCategoryIds ?? [];
      const configuredCategories = stone.appliedCategoryIds;
      return actualCategories.some((id) => descendants.has(id))
        && (configuredCategories === undefined || configuredCategories.some((id) => descendants.has(id)));
    })
    : [];
  const stonesColumn = showStones ? <JewelryStoneColumn key={stoneCategory?.id || "all"} stones={applicableStones} categorySlug={stoneCategory?.slug || ""} mobileCompact={showAll} /> : null;
  if (showAll) return <div className="mega-columns has-selection">{typeColumn}{secondColumn}{thirdColumn}{stonesColumn}</div>;
  return <div className={"mega-selection-layout" + (activeType ? " has-selection" : "")}>
    <MenuCard id="trang-suc" title="TRANG SỨC"><div className="mega-columns">{typeColumn}</div></MenuCard>
    {secondColumn && <MenuCard id="trang-suc" title={activeCategory?.name || "DANH MỤC"} className="mega-card-stone-panel"><div className="mega-columns">{secondColumn}</div></MenuCard>}
    {thirdColumn && <MenuCard id="trang-suc" title="DANH MỤC" className="mega-card-stone-panel"><div className="mega-columns">{thirdColumn}</div></MenuCard>}
    {stonesColumn && <MenuCard id="trang-suc" title="THEO LOẠI ĐÁ" className="mega-card-stone-panel mega-card-stone-types"><div className="mega-columns">{stonesColumn}</div></MenuCard>}
  </div>;
}

function GemLinks({ showAll = false, stones, types, categories }: { showAll?: boolean; stones: MenuStone[]; types: MenuCategory[]; categories: MenuCategory[] }) {
  const [activeStoneId, setActiveStoneId] = useState<string | null>(null);
  const combinedStones = [...types.map((item) => ({ id: item.id, name: item.name, slug: item.slug, imageUrl: item.imageUrl || undefined })), ...stones.map((item) => ({ id: item.id, name: item.name, slug: item.slug, imageUrl: item.imageUrl }))]
    .reduce<Array<Pick<MenuCategory, "id" | "name" | "slug" | "imageUrl">>>((all, item) => all.some((stone) => stone.slug === item.slug) ? all : [...all, item], [])
    .sort((a, b) => (types.find((item) => item.id === a.id)?.sortOrder ?? stones.find((item) => item.id === a.id)?.sortOrder ?? 0) - (types.find((item) => item.id === b.id)?.sortOrder ?? stones.find((item) => item.id === b.id)?.sortOrder ?? 0) || a.name.localeCompare(b.name, "vi"));
  const activeType = types.find((item) => item.id === activeStoneId) ?? combinedStones.find((item) => item.id === activeStoneId);
  if (showAll) return <div className="mega-columns mega-gemstone-columns"><GemstoneListColumn stones={combinedStones} types={types} categories={categories} activeStoneId={activeStoneId} onSelect={setActiveStoneId} showAll /></div>;
  return <div className="mega-selection-layout gemstone-mega-selection">
    <MenuCard id="da-quy" title="ĐÁ QUÝ"><div className="mega-columns"><GemstoneListColumn stones={combinedStones} types={types} categories={categories} activeStoneId={activeStoneId} onSelect={setActiveStoneId}/></div></MenuCard>
    {activeType && <MenuCard id="da-quy" title="DẠNG CẮT" className="mega-card-stone-panel"><div className="mega-columns"><GemstoneCutColumn stone={activeType} categories={categories}/></div></MenuCard>}
  </div>;
}

function MenuCard({ id, title, children, className = "" }: { id: MenuId; title: string; children: ReactNode; className?: string }) {
  return <section className={`mega-card mega-card-${id}${className ? ` ${className}` : ""}`} aria-label={title}>
    <div className="mega-card-heading"><span className="mega-sparkle">✦</span><h2>{title}</h2><span className="mega-chevron">›</span></div>
    {children}
  </section>;
}

function categoryRootHref(root: MenuCategory) {
  if (root.kind === "JEWELRY") return "/san-pham";
  if (root.kind === "GEMSTONE") return "/da-quy";
  return `/san-pham?danh-muc=${encodeURIComponent(root.slug)}`;
}

function categoryChildHref(category: MenuCategory, root: MenuCategory, byId: Map<string, MenuCategory>) {
  if (root.kind !== "GEMSTONE") return `/san-pham?danh-muc=${encodeURIComponent(category.slug)}`;

  const parent = category.parentId ? byId.get(category.parentId) : undefined;
  if (parent?.usage === "GEMSTONE_TYPE") {
    return `/da-quy?loai=${encodeURIComponent(parent.slug)}&cut=${encodeURIComponent(category.slug)}`;
  }
  return `/da-quy?loai=${encodeURIComponent(category.slug)}`;
}

function ShopCategoryLink({ category, root, categories, byId, onNavigate, ancestors = [] }: {
  category: MenuCategory; root: MenuCategory; categories: MenuCategory[]; byId: Map<string, MenuCategory>;
  onNavigate?: () => void; ancestors?: string[];
}) {
  const [hovered, setHovered] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const children = categories.filter((item) => item.parentId === category.id && item.status === "ACTIVE" &&
    item.usage === "PRODUCT_CATEGORY" && !ancestors.includes(item.id) && item.id !== category.id)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, "vi"));
  const open = hovered || expanded;
  return <div className="shop-category-branch"
    onMouseEnter={() => { if (window.matchMedia("(min-width: 1024px) and (hover: hover) and (pointer: fine)").matches) setHovered(true); }}
    onMouseLeave={() => setHovered(false)}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { setExpanded(false); setHovered(false); } }}>
    <div className="shop-category-row">
      <a className="shop-mega-category-link" href={categoryChildHref(category, root, byId)} onClick={onNavigate}>
        {category.imageUrl && <img src={category.imageUrl} alt="" loading="lazy"/>}<span>{category.name}</span>
      </a>
      {children.length > 0 && <button type="button" className="shop-category-toggle" aria-label={`Danh mục con của ${category.name}`}
        aria-expanded={open} onClick={(event) => { event.stopPropagation(); setHovered(false); setExpanded(previous => !previous); }}><span aria-hidden="true">{open ? "−" : "+"}</span></button>}
    </div>
    {children.length > 0 && open && <div className="shop-category-children">
      {children.map((child) => <ShopCategoryLink key={child.id} category={child} root={root} categories={categories}
        byId={byId} onNavigate={onNavigate} ancestors={[...ancestors, category.id]}/>)}
    </div>}
  </div>;
}

function ShopCategoryMenu({ roots, categories, compact = false, editorialMedia, menuOpen = false, onNavigate }: { roots: MenuCategory[]; categories: MenuCategory[]; compact?: boolean; editorialMedia: ShopMenuEditorialMedia; menuOpen?: boolean; onNavigate?: () => void }) {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const orderedRoots = [...roots].sort((left, right) => {
    const rank = (item: MenuCategory) => item.kind === "JEWELRY" ? 0 : item.kind === "OTHER" ? 1 : item.kind === "GEMSTONE" ? 2 : 3;
    return rank(left) - rank(right) || (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || left.name.localeCompare(right.name, "vi");
  });

  return <div className={`shop-mega-grid${compact ? " is-compact" : ""}${editorialMedia.enabled ? " has-editorial" : ""}`} style={{ "--shop-menu-root-count": Math.max(1, orderedRoots.length) } as CSSProperties}>
    {orderedRoots.map((root) => {
      // Show direct children first. Their own categories expand on hover or tap.
      const childCategories = categories
        .filter((category) => category.status === "ACTIVE" && category.usage === "PRODUCT_CATEGORY" && category.parentId === root.id)
        .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || left.name.localeCompare(right.name, "vi"));
      const title = root.kind === "JEWELRY" ? "TRANG SỨC" : root.kind === "OTHER" ? "VẬT PHẨM" : root.kind === "GEMSTONE" ? "ĐÁ QUÝ" : root.name.toLocaleUpperCase("vi");

      return <section className="shop-mega-section" key={root.id} aria-label={title}>
        <a className="shop-mega-title" href={categoryRootHref(root)} onClick={onNavigate}>{title}</a>
        <div className="shop-mega-links">
          {childCategories.map((category) => <ShopCategoryLink key={category.id} category={category} root={root} categories={categories} byId={byId} onNavigate={onNavigate}/>)}
          {!childCategories.length && <p className="shop-mega-empty">Danh mục sản phẩm sẽ được cập nhật.</p>}
        </div>
      </section>;
    })}
    {!orderedRoots.length && <p className="shop-mega-empty">Danh mục sản phẩm đang được cập nhật.</p>}
    {!compact && editorialMedia.enabled && <aside className="shop-mega-editorial" aria-label="GEME editorial">
      {editorialMedia.kind === "video" && editorialMedia.videoUrl
        ? <video src={menuOpen ? editorialMedia.videoUrl : undefined} poster={editorialMedia.posterUrl || editorialMedia.imageUrl || undefined} muted autoPlay={menuOpen} loop playsInline preload="none" aria-label={editorialMedia.altText || "Video GEME"}/>
        : <img src={editorialMedia.imageUrl || defaultShopMenuEditorialMedia.imageUrl} alt={editorialMedia.altText || "Ảnh quảng bá GEME"} loading="lazy" />}
      <div className="shop-mega-editorial-text" aria-hidden="true">
        {editorialMedia.topLine && <span>{editorialMedia.topLine}</span>}
        {editorialMedia.bottomLine && <span>{editorialMedia.bottomLine}</span>}
      </div>
    </aside>}
  </div>;
}

function ProductSearchBox({ searchPlaceholder }: { searchPlaceholder: string }) {
  const [value, setValue] = useState("");
  const [results, setResults] = useState<ProductSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const isBlogSearch = searchPlaceholder.toLocaleLowerCase("vi").includes("bài viết");

  useEffect(() => {
    const query = value.trim();
    if (query.length < 2 || isBlogSearch) {
      setResults([]);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/products/search?q=${encodeURIComponent(query)}`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Không tải được kết quả tìm kiếm.");
        const result = await response.json() as { products?: ProductSearchResult[] };
        if (!controller.signal.aborted) setResults(Array.isArray(result.products) ? result.products : []);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 220);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [value, isBlogSearch]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = value.trim();
    if (!query) return;
    setOpen(false);
    window.location.assign(isBlogSearch ? `/blog?q=${encodeURIComponent(query)}` : `/san-pham?search=${encodeURIComponent(query)}`);
  };

  return <form className={`search-box${open ? " is-open" : ""}`} role="search" onSubmit={submit} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) window.setTimeout(() => setOpen(false), 120);
  }}>
    <button className="search-box-trigger" type="button" aria-label="Mở tìm kiếm" onClick={() => { setOpen(true); inputRef.current?.focus(); }}><HeaderIcon name="search" /></button>
    <input ref={inputRef} type="search" aria-label={searchPlaceholder} placeholder={searchPlaceholder} value={value} onChange={(event) => { setValue(event.target.value); setOpen(true); }} onFocus={() => setOpen(true)} />
    {open && value.trim().length >= 2 && !isBlogSearch && <div className="header-search-results" role="listbox" aria-label="Kết quả tìm kiếm">
      {loading ? <p className="header-search-message">Đang tìm sản phẩm…</p> : results.length ? results.map((product) => <a href={`/san-pham/${encodeURIComponent(product.slug)}`} role="option" aria-selected="false" className="header-search-result" key={product.id}>
        {product.imageUrl ? <img src={product.imageUrl} alt="" loading="lazy" /> : <span className="header-search-placeholder" aria-hidden="true">◇</span>}
        <span className="header-search-copy"><strong>{product.name}</strong><small>SKU: {product.sku}</small></span>
        <span className="header-search-price">{product.isPremiumGemstone ? "Liên hệ" : money(product.price)}</span>
      </a>) : <p className="header-search-message">Không tìm thấy sản phẩm theo tên hoặc SKU.</p>}
    </div>}
  </form>;
}

export function SiteHeader({ searchPlaceholder = "Tìm kiếm sản phẩm...", activePage }: { searchPlaceholder?: string; activePage?: "blog" | "new-arrivals" | "gemstone" | "collections" }) {
  const [collectionsAvailable, setCollectionsAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/collections/menu-status", { signal: controller.signal, cache: "no-store" })
      .then(r=>r.json()).then(v=>setCollectionsAvailable(v.available === true)).catch(()=>{});
    return ()=>controller.abort();
  }, []);
  const { favorites } = useWishlist();
  const favoriteCount = favorites.length;
  const [shopMenuOpen, setShopMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [rootCategories, setRootCategories] = useState<MenuCategory[]>([]);
  const [categories, setCategories] = useState<MenuCategory[]>([]);
  const [editorialMedia, setEditorialMedia] = useState<ShopMenuEditorialMedia>(defaultShopMenuEditorialMedia);
  const [cartCount, setCartCount] = useState(0);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartItems, setCartItems] = useState<StoreCartLine[]>([]);
  const [accountHref, setAccountHref] = useState("/tai-khoan");
  const [accountAvatarUrl, setAccountAvatarUrl] = useState("");
  const [accountName, setAccountName] = useState("");
  const menuCloseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shopPinned = useRef(false);
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!headerRef.current?.contains(event.target as Node)) {
        shopPinned.current = false;
        setShopMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  useEffect(() => {
    let active = true;
    const applyCategories = (records: MenuCategory[]) => {
      if (!active) return;
      const enabled = records.filter((item) => item.status === "ACTIVE");
      setCategories(enabled);
      const rootCandidates = enabled
        .filter((item) => item.usage === "PRODUCT_CATEGORY" && !item.parentId)
        .sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || left.name.localeCompare(right.name, "vi"));
      const rootForKind = new Map<MenuCategory["kind"], MenuCategory>();
      const childCount = (root: MenuCategory) => enabled.filter((item) => item.parentId === root.id && item.usage === "PRODUCT_CATEGORY").length;
      for (const candidate of rootCandidates) {
        const current = rootForKind.get(candidate.kind);
        if (!current || childCount(candidate) > childCount(current)) rootForKind.set(candidate.kind, candidate);
      }
      setRootCategories([...rootForKind.values()].sort((left, right) => (left.sortOrder ?? 0) - (right.sortOrder ?? 0) || left.name.localeCompare(right.name, "vi")));
    };
    let categoriesRequestId = 0;
    const fetchCategories = async (fresh = false) => {
      const requestId = ++categoriesRequestId;
      try {
        const response = await fetch(`${materialsApiBase}/categories/public`, { cache: fresh ? "no-store" : "default" });
        if (response.ok) {
          const records = await response.json() as MenuCategory[];
          if (requestId === categoriesRequestId) applyCategories(records);
        }
      } catch { /* Keep the category menu empty until the API is available. */ }
    };
    const refreshCategories = () => { void fetchCategories(true); };
    void fetchCategories(true);
    window.addEventListener("geme:categories-changed", refreshCategories);
    // Keep the existing live catalog refresh signal for product/filter pages.
    const events = new EventSource(`${materialsApiBase}/materials/events`);
    let hasInitialMaterialSnapshot = false;
    events.onmessage = () => {
      try {
        if (!hasInitialMaterialSnapshot) {
          hasInitialMaterialSnapshot = true;
          return;
        }
        window.dispatchEvent(new Event("geme:catalog-changed"));
      } catch { /* Ignore malformed event payloads. */ }
    };
    return () => { active = false; window.removeEventListener("geme:categories-changed", refreshCategories); events.close(); };
  }, []);

  useEffect(() => {
    let active = true;
    void fetch(`${materialsApiBase}/settings/public`, { cache: "no-store" }).then((response) => response.ok ? response.json() : null).then((settings: Record<string, unknown> | null) => {
      if (!active || !settings?.shopMenuEditorial || typeof settings.shopMenuEditorial !== "object") return;
      const value = settings.shopMenuEditorial as Record<string, unknown>;
      setEditorialMedia({
        enabled: value.enabled !== false,
        kind: value.kind === "video" ? "video" : "image",
        imageUrl: typeof value.imageUrl === "string" ? value.imageUrl : defaultShopMenuEditorialMedia.imageUrl,
        videoUrl: typeof value.videoUrl === "string" ? value.videoUrl : "",
        posterUrl: typeof value.posterUrl === "string" ? value.posterUrl : defaultShopMenuEditorialMedia.posterUrl,
        altText: typeof value.altText === "string" ? value.altText : defaultShopMenuEditorialMedia.altText,
        topLine: typeof value.topLine === "string" ? value.topLine : defaultShopMenuEditorialMedia.topLine,
        bottomLine: typeof value.bottomLine === "string" ? value.bottomLine : defaultShopMenuEditorialMedia.bottomLine,
      });
    }).catch(() => { /* Keep the local default editorial media when settings are unavailable. */ });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    let expiryTimer: number | undefined;
    const checkAccountSession = async () => {
      try {
        const response = await fetch("/api/auth/me", { cache: "no-store" });
        if (response.status === 401) {
          if (alive) {
            setAccountHref("/dang-nhap?next=%2Ftai-khoan");
            setAccountAvatarUrl("");
            setAccountName("");
          }
          return;
        }
        // A timeout, rate limit, or temporary API outage is not evidence that
        // the customer signed out. Keep the account link and current identity.
        if (!response.ok) return;
        const result = await response.json() as { customer?: { name?: string; avatarUrl?: string | null }; sessionExpiresAt?: number };
        if (!alive) return;
        setAccountHref("/tai-khoan");
        setAccountAvatarUrl(result.customer?.avatarUrl || "");
        setAccountName(result.customer?.name || "");
        const expiresAt = Number(result.sessionExpiresAt);
        if (Number.isFinite(expiresAt)) {
          expiryTimer = window.setTimeout(() => {
            const currentPage = `${window.location.pathname}${window.location.search}${window.location.hash}`;
            if (["/dang-nhap", "/dang-ky"].includes(window.location.pathname)) return;
            window.location.replace(`/dang-nhap?next=${encodeURIComponent(currentPage)}`);
          }, Math.max(0, expiresAt - Date.now()));
        }
      } catch {
        // Preserve the signed-in state when the auth service is temporarily unreachable.
      }
    };
    void checkAccountSession();
    return () => { alive = false; if (expiryTimer !== undefined) window.clearTimeout(expiryTimer); };
  }, []);

  useEffect(() => {
    const refreshCart = () => {
      const items = readStoreCart();
      setCartItems(items);
      setCartCount(items.reduce((total, item) => total + Math.max(0, Number(item.quantity) || 0), 0));
    };
    refreshCart();
    window.addEventListener("geme:cart-updated", refreshCart);
    return () => window.removeEventListener("geme:cart-updated", refreshCart);
  }, []);

  const saveCart = (items: StoreCartLine[]) => {
    sessionStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    setCartItems(items);
    setCartCount(items.reduce((total, item) => total + Math.max(0, Number(item.quantity) || 0), 0));
    window.dispatchEvent(new CustomEvent("geme:cart-updated", { detail: { count: items.reduce((total, item) => total + item.quantity, 0) } }));
  };

  const cancelMenuClose = () => {
    if (menuCloseTimer.current) clearTimeout(menuCloseTimer.current);
    menuCloseTimer.current = null;
  };
  const closeMenuSoon = () => {
    cancelMenuClose();
    menuCloseTimer.current = setTimeout(() => { if (!shopPinned.current) setShopMenuOpen(false); }, 220);
  };
  const openMenu = (open: boolean) => {
    cancelMenuClose();
    if (!open) shopPinned.current = false;
    setShopMenuOpen(open);
  };

  const onHeaderBlur = (event: FocusEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { shopPinned.current = false; setShopMenuOpen(false); }
  };
  const closeNavigation = () => { shopPinned.current = false; setShopMenuOpen(false); setMobileOpen(false); };

  return <header ref={headerRef} className="site-header" onMouseEnter={cancelMenuClose} onMouseLeave={() => { if (!mobileOpen) closeMenuSoon(); }} onBlur={onHeaderBlur} onKeyDown={(event) => { if (event.key === "Escape") { cancelMenuClose(); shopPinned.current = false; setShopMenuOpen(false); setMobileOpen(false); } }}>
    <div className="header-main">
      <button className={`mobile-menu${mobileOpen ? " is-open" : ""}`} type="button" aria-label={mobileOpen ? "Đóng menu" : "Mở menu"} aria-expanded={mobileOpen} aria-controls="geme-mobile-nav" onClick={() => { setMobileOpen((open) => !open); setShopMenuOpen(false); }}><span></span><span></span></button>
      <nav className="header-left-nav" aria-label="Danh mục mua sắm">
        <button className={`header-nav-link header-shop-trigger${shopMenuOpen ? " is-active" : ""}`} type="button" aria-expanded={shopMenuOpen} aria-controls="geme-shop-menu" onMouseEnter={() => { if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) openMenu(true); }} onClick={() => { cancelMenuClose(); shopPinned.current = !shopPinned.current; setShopMenuOpen(shopPinned.current); }}>SHOP</button>
        <a className={`header-nav-link${activePage === "new-arrivals" ? " is-current" : ""}`} href="/new-arrivals" aria-current={activePage === "new-arrivals" ? "page" : undefined} onMouseEnter={() => openMenu(false)} onFocus={() => openMenu(false)} onClick={closeNavigation}>NEW ARRIVALS</a>
        {collectionsAvailable ? <a href="/collections" className={"header-nav-link" + (activePage === "collections" ? " is-active" : "")}>COLLECTIONS</a> : <span className="header-nav-link header-nav-placeholder" aria-disabled="true" title="Sắp ra mắt">COLLECTIONS</span>}
        <span className="header-nav-link header-nav-placeholder" aria-disabled="true" title="Sắp ra mắt">FEEDBACK</span>
      </nav>
      <a className="wordmark" href="/" aria-label="GEME trang chủ"><span className="sparkle">✦</span> GEME</a>
      <div className="header-right">
        <nav className="header-page-nav" aria-label="Thông tin GEME">
          <a className="header-nav-link" href="/lien-he" onMouseEnter={() => openMenu(false)} onFocus={() => openMenu(false)} onClick={closeNavigation}>CONTACT</a>
          <a className="header-nav-link" href="/ve-geme" onMouseEnter={() => openMenu(false)} onFocus={() => openMenu(false)} onClick={closeNavigation}>ABOUT US</a>
          <a className={`header-nav-link${activePage === "blog" ? " is-current" : ""}`} href="/blog" onMouseEnter={() => openMenu(false)} onFocus={() => openMenu(false)} onClick={closeNavigation}>BLOG</a>
        </nav>
        <div className="header-tools">
        <ProductSearchBox searchPlaceholder={searchPlaceholder} />
        <a className="header-icon header-wishlist-button" href="/tai-khoan?tab=favorites" aria-label={`Sản phẩm yêu thích${favoriteCount ? `, ${favoriteCount} sản phẩm` : ""}`}><HeaderIcon name="heart" />{favoriteCount > 0 && <span className="header-wishlist-count">{favoriteCount > 99 ? "99+" : favoriteCount}</span>}</a>
        <a className="header-icon" href={accountHref} aria-label={accountName ? `Tài khoản của ${accountName}` : "Đăng nhập hoặc vào tài khoản"}>{accountAvatarUrl ? <img className="header-account-avatar" src={accountAvatarUrl} alt=""/> : <HeaderIcon name="user" />}</a>
        <button className="header-icon header-cart-button" type="button" aria-label={`Giỏ hàng${cartCount ? `, ${cartCount} sản phẩm` : ""}`} aria-haspopup="dialog" aria-expanded={cartOpen} onClick={() => { setCartItems(readStoreCart()); setCartOpen(true); }}><HeaderIcon name="bag" />{cartCount > 0 && <span className="header-cart-count">{cartCount}</span>}</button>
        </div>
      </div>
    </div>
    <div className={`shop-menu-layer${shopMenuOpen && !mobileOpen ? " is-open" : ""}`} aria-hidden={!(shopMenuOpen && !mobileOpen)}>
      <div className="shop-mega-menu" id="geme-shop-menu" onMouseEnter={cancelMenuClose}>
        <ShopCategoryMenu roots={rootCategories} categories={categories} editorialMedia={editorialMedia} menuOpen={shopMenuOpen} onNavigate={closeNavigation} />
      </div>
    </div>
    {mobileOpen && <div className="mobile-nav-layer" id="geme-mobile-nav">
      <nav className="mobile-nav-panel" aria-label="Điều hướng chính">
        <button className="mobile-shop-trigger" type="button" aria-expanded={shopMenuOpen} onClick={() => setShopMenuOpen((open) => !open)}>SHOP <span aria-hidden="true">{shopMenuOpen ? "−" : "+"}</span></button>
        {shopMenuOpen && <div className="mobile-shop-menu"><ShopCategoryMenu roots={rootCategories} categories={categories} compact editorialMedia={editorialMedia} menuOpen={shopMenuOpen} onNavigate={closeNavigation} /></div>}
        <a href="/new-arrivals" onClick={closeNavigation}>NEW ARRIVALS</a>
        {collectionsAvailable ? <a href="/collections" onClick={()=>setMobileOpen(false)}>COLLECTIONS</a> : <span aria-disabled="true" title="Sắp ra mắt">COLLECTIONS <small>Sắp ra mắt</small></span>}
        <span aria-disabled="true" title="Sắp ra mắt">FEEDBACK <small>Sắp ra mắt</small></span>
        <a href="/lien-he" onClick={closeNavigation}>CONTACT</a>
        <a href="/ve-geme" onClick={closeNavigation}>ABOUT US</a>
        <a href="/blog" onClick={closeNavigation}>BLOG</a>
      </nav>
    </div>}
    {cartOpen && <div className="store-cart-layer">
      <button className="store-cart-backdrop" type="button" aria-label="Đóng giỏ hàng" onClick={() => setCartOpen(false)} />
      <aside className="store-cart-drawer" role="dialog" aria-modal="true" aria-labelledby="store-cart-title">
        <div className="store-cart-heading"><div><span className="eyebrow">GEME</span><h2 id="store-cart-title">Giỏ hàng <small>({cartCount})</small></h2></div><button type="button" aria-label="Đóng giỏ hàng" onClick={() => setCartOpen(false)}>×</button></div>
        {cartItems.length ? <>
          <div className="store-cart-lines">{cartItems.map((item) => <article className="store-cart-line" key={item.key}>
            <div className="store-cart-line-copy"><a href={`/san-pham/${encodeURIComponent(item.slug)}`} onClick={() => setCartOpen(false)}>{item.name}</a><small>{[({ ROUND: "Tròn", OVAL: "Oval", SQUARE: "Vuông" } as Record<string, string>)[String(item.shape || "").toUpperCase()], item.quality, item.beadSize, item.carat != null ? `${item.carat} ct` : null, item.gemstoneQuality ? `Chất lượng ${item.gemstoneQuality}` : null].filter(Boolean).join(" · ") || item.sku}</small><strong>{money(item.price)}</strong></div>
            <div className="store-cart-line-controls"><button type="button" aria-label={`Giảm số lượng ${item.name}`} onClick={() => saveCart(cartItems.flatMap((row) => row.key !== item.key ? [row] : row.quantity > 1 ? [{ ...row, quantity: row.quantity - 1 }] : []))}>−</button><span>{item.quantity}</span><button type="button" aria-label={`Tăng số lượng ${item.name}`} disabled={item.quantity >= item.stock} onClick={() => saveCart(cartItems.map((row) => row.key === item.key ? { ...row, quantity: Math.min(row.stock, row.quantity + 1) } : row))}>+</button></div>
            <button className="store-cart-remove" type="button" onClick={() => saveCart(cartItems.filter((row) => row.key !== item.key))}>Xóa</button>
          </article>)}</div>
          <div className="store-cart-total"><span>Tạm tính</span><strong>{money(cartItems.reduce((sum, item) => sum + item.price * item.quantity, 0))}</strong></div>
          <a className="store-cart-checkout" href="/thanh-toan" onClick={() => setCartOpen(false)}>TIẾN HÀNH ĐẶT HÀNG</a>
          <button className="store-cart-continue" type="button" onClick={() => setCartOpen(false)}>Tiếp tục xem sản phẩm</button>
        </> : <div className="store-cart-empty"><p>Giỏ hàng đang trống.</p><button type="button" onClick={() => setCartOpen(false)}>Tiếp tục xem sản phẩm</button></div>}
      </aside>
    </div>}
  </header>;
}
