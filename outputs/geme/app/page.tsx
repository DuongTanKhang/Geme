import Image from "next/image";
import type { Metadata } from "next";
import { Suspense } from "react";
import { HomeRailProducts } from "./components/home-rail-products";
import { HomeSuggested } from "./components/home-suggested";
import { HomeGemstoneDiscovery, HomeJournal, HomeQuickCategories, HomeShopByBudget } from "./components/home-experience";
import { HomeMotion } from "./components/home-motion";
import { SiteHeader } from "./components/site-header";
import { SiteFooter } from "./components/site-footer";
import { StructuredData } from "./components/structured-data";
import { createSiteStructuredData } from "./lib/site-schema";
import {
  getStoreBanner,
  getStoreFacets,
  getStoreHomeRail,
  getStorePromotions,
  getStoreSiteSettings,
  type StoreCategory,
  type StoreMaterial,
} from "./lib/store-api";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "GEME", url: "/", title: "GEME — Đá quý tự nhiên, dấu ấn riêng", description: "Trang sức đá quý tự nhiên, tinh tế và độc bản từ GEME." },
};

export const dynamic = "force-dynamic";

function Icon({ name, className = "" }: { name: "heart" | "user" | "bag" | "search" | "diamond" | "shield" | "chat" | "truck" | "arrow"; className?: string }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.45, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, className, "aria-hidden": true as const };
  if (name === "heart") return <svg {...common}><path d="M20.8 8.8c0 5-8.8 10.3-8.8 10.3S3.2 13.8 3.2 8.8A4.5 4.5 0 0 1 12 6.5a4.5 4.5 0 0 1 8.8 2.3Z" /></svg>;
  if (name === "user") return <svg {...common}><circle cx="12" cy="7.5" r="3.2" /><path d="M5.3 20v-1.6a6.7 6.7 0 0 1 13.4 0V20Z" /></svg>;
  if (name === "bag") return <svg {...common}><path d="M4.5 8h15l1 12h-17l1-12Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>;
  if (name === "search") return <svg {...common}><circle cx="10.8" cy="10.8" r="6.2" /><path d="m15.4 15.4 4.2 4.2" /></svg>;
  if (name === "diamond") return <svg {...common}><path d="m3 9 4-6h10l4 6-9 12L3 9Z" /><path d="M3 9h18M7 3l2.5 6L12 21l2.5-12L17 3" /></svg>;
  if (name === "shield") return <svg {...common}><path d="M12 3 20 6v5.7c0 4.5-3.4 7.7-8 9.3-4.6-1.6-8-4.8-8-9.3V6l8-3Z" /><path d="m8.5 11.8 2.2 2.2 4.8-4.8" /></svg>;
  if (name === "chat") return <svg {...common}><path d="M4 5.5A8 8 0 0 1 18 14l2 4-5-.9a8 8 0 1 1-11-11.6Z" /><path d="M7.5 10h.1m4.4 0h.1m4.4 0h.1" strokeWidth="2.4" /></svg>;
  if (name === "truck") return <svg {...common}><path d="M2.5 5.5h12v11h-12zM14.5 9h4l3 3.5v4h-7z" /><circle cx="7" cy="18.5" r="1.7" /><circle cx="18" cy="18.5" r="1.7" /></svg>;
  return <svg {...common}><path d="M4 12h15m-6-6 6 6-6 6" /></svg>;
}

function BrandStrip() {
  return <div className="home-brand-strip" aria-label="Natural Gemstones / Silver Jewelry / GEME">
    <span>NATURAL GEMSTONES&nbsp; / &nbsp;SILVER JEWELRY&nbsp; / &nbsp;GEME</span>
  </div>;
}

function CategoryTiles({ images, jewelryHref }: { images: [string, string]; jewelryHref: string }) {
  return <section className="home-style-section content-width" id="danh-muc" aria-labelledby="home-style-title">
    <h2 id="home-style-title">Chọn theo phong cách</h2>
    <div className="home-style-grid">
      <a className="home-style-card" href={jewelryHref}>
        <span className="home-style-photo" data-geme-reveal><Image src={images[0]} alt="Trang sức bạc GEME" fill sizes="(max-width: 760px) 100vw, 50vw" /></span>
        <span className="home-style-caption">Trang sức bạc <Icon name="arrow" /></span>
      </a>
      <a className="home-style-card" href="/da-quy">
        <span className="home-style-photo" data-geme-reveal><Image src={images[1]} alt="Đá quý tự nhiên GEME" fill sizes="(max-width: 760px) 100vw, 50vw" /></span>
        <span className="home-style-caption">Đá quý tự nhiên <Icon name="arrow" /></span>
      </a>
    </div>
  </section>;
}

const lifestyleTiles = [
  { name: "Dây chuyền", match: /dây chuyền|dây đeo cổ|mặt dây/i, image: "/images/home/geme/07-lifestyle-necklace.webp", bannerPosition: "Trang chủ - GEME trên bạn - Dây chuyền", alt: "Dây chuyền Opal trên cổ", position: "50% 52%" },
  { name: "Vòng tay", match: /vòng tay|lắc tay/i, image: "/images/home/geme/08-lifestyle-bangle.webp", bannerPosition: "Trang chủ - GEME trên bạn - Vòng tay", alt: "Vòng ngọc xanh trên cổ tay", position: "50% 50%" },
  { name: "Nhẫn", match: /nhẫn/i, image: "/images/home/geme/09-lifestyle-ring.webp", bannerPosition: "Trang chủ - GEME trên bạn - Nhẫn", alt: "Nhẫn đá quý trên tay", position: "50% 50%" },
  { name: "Khuyên tai", match: /khuyên tai|bông tai|hoa tai/i, image: "/images/home/geme/10-lifestyle-earring.webp", bannerPosition: "Trang chủ - GEME trên bạn - Khuyên tai", alt: "Khuyên tai đá xanh", position: "55% 50%" },
];

function categoryHref(categories: StoreCategory[], expression: RegExp, fallback: string) {
  const match = categories
    .filter((category) => category.kind === "JEWELRY" && category.usage === "PRODUCT_CATEGORY" && category.status === "ACTIVE" && expression.test(category.name))
    .sort((a, b) => b.level - a.level || a.sortOrder - b.sortOrder)[0];
  return match ? `/san-pham?danh-muc=${encodeURIComponent(match.slug)}` : fallback;
}

function HomeGreenEdit({ imageHref, images }: { imageHref: string; images: [string, string] }) {
  return <section className="home-green-edit" aria-labelledby="home-green-edit-title">
    <div className="home-green-edit-inner">
      <div className="home-green-edit-copy">
        <h2 id="home-green-edit-title">THE GREEN<br />EDIT</h2>
        <p>Một sắc xanh. Nhiều cách thể hiện.</p>
        <a href={imageHref}>Khám phá bộ sưu tập Ngọc <Icon name="arrow" /></a>
      </div>
      <div className="home-green-edit-texture"><img src={images[0]} alt="" loading="lazy" decoding="async" /></div>
      <div className="home-green-edit-wrist"><img src={images[1]} alt="Vòng ngọc xanh trên cổ tay" loading="lazy" decoding="async" /></div>
    </div>
  </section>;
}

function HomeLifestyle({ categories, images }: { categories: StoreCategory[]; images: string[] }) {
  const fallbackCategory = categories.find((category) => category.kind === "JEWELRY" && category.usage === "PRODUCT_CATEGORY" && category.level === 1 && !category.parentId && category.status === "ACTIVE");
  const fallbackHref = fallbackCategory ? `/san-pham?danh-muc=${encodeURIComponent(fallbackCategory.slug)}` : "/san-pham";
  return <section className="home-lifestyle content-width" aria-labelledby="home-lifestyle-title">
    <h2 id="home-lifestyle-title">GEME trên bạn</h2>
    <div className="home-lifestyle-grid">
      {lifestyleTiles.map((tile, index) => <a className="home-lifestyle-card" href={categoryHref(categories, tile.match, fallbackHref)} key={tile.name}>
        <span className="home-lifestyle-photo" data-geme-reveal><img src={images[index] || tile.image} alt={tile.alt} loading="lazy" decoding="async" style={{ objectPosition: tile.position }} /></span>
        <span className="home-lifestyle-name">{tile.name}</span>
      </a>)}
    </div>
  </section>;
}

function HomeAssurances() {
  const items = [
    { title: "Đá quý tự nhiên", text: "Khám phá chất liệu và thông tin sản phẩm.", href: "/da-quy", icon: "diamond" },
    { title: "Trang sức bạc", text: "Khám phá các thiết kế GEME.", href: "/san-pham", icon: "diamond" },
    { title: "Chính sách bảo hành", text: "Xem thông tin bảo hành.", href: "/chinh-sach/bao-hanh", icon: "shield" },
    { title: "Hỗ trợ sau mua", text: "Liên hệ để được hỗ trợ.", href: "/lien-he", icon: "chat" },
  ] as const;
  return <section className="home-assurances content-width" aria-label="Đảm bảo mua sắm">
    {items.map(item => <a key={item.title} href={item.href}><Icon name={item.icon} /><span><strong>{item.title}</strong><small>{item.text}</small></span></a>)}
  </section>;
}

function Footer() { return <SiteFooter />; }

export default async function Home() {
  const [newestProducts, homeFavorites, promotionsResult, site, facets] = await Promise.all([
    getStoreHomeRail("new"),
    getStoreHomeRail("suggested"),
    getStorePromotions(),
    getStoreSiteSettings(),
    getStoreFacets(),
  ]);
  const storyBanner = getStoreBanner(site.settings, "Trang chủ - Câu chuyện", "/images/home/geme/06-brand-craft.webp");
  const heroBanner = getStoreBanner(site.settings, "Trang chủ - Hero", "/images/home/geme/01-hero-opal.webp");
  const categoryTileImages: [string, string] = [
    getStoreBanner(site.settings, "Trang chủ - Ô Trang sức", "/images/home/geme/02-category-silver.webp"),
    getStoreBanner(site.settings, "Trang chủ - Ô Mặt đá quý", "/images/home/geme/03-category-gems.webp"),
  ];
  const greenEditImages: [string, string] = [
    getStoreBanner(site.settings, "Trang chủ - THE GREEN EDIT - Vân đá", "/images/home/geme/04-green-edit-texture.webp"),
    getStoreBanner(site.settings, "Trang chủ - THE GREEN EDIT - Vòng tay", "/images/home/geme/05-green-edit-wrist.webp"),
  ];
  const lifestyleImages = lifestyleTiles.map((tile) => getStoreBanner(site.settings, tile.bannerPosition, tile.image));
  const jewelryRoot = facets.categories.find((category) => category.kind === "JEWELRY" && category.usage === "PRODUCT_CATEGORY" && category.level === 1 && !category.parentId && category.status === "ACTIVE");
  const jewelryHref = jewelryRoot ? "/san-pham?danh-muc=" + encodeURIComponent(jewelryRoot.slug) : "/san-pham";
  const jade = [
    ...facets.materials.filter((item) => item.scope === "GEMSTONE" && item.kind === "STONE" && item.active),
    ...facets.categories.filter((item) => item.kind === "GEMSTONE" && item.usage === "GEMSTONE_TYPE" && item.status === "ACTIVE"),
  ].find((item) => /ngọc\s*bích|jadeite/i.test(item.name));
  const jadeHref = jade ? "/da-quy?loai=" + encodeURIComponent(jade.slug) : "/da-quy";

  return <main className="home-page" id="top">
    <HomeMotion />
    <StructuredData value={createSiteStructuredData(site.settings)} />
    <SiteHeader />
    <section className="home-hero" aria-label="GEME — Đá quý tự nhiên. Phong cách riêng.">
      <div className="home-hero-copy">
        <h1>GEME</h1>
        <p>Đá quý tự nhiên. Phong cách riêng.</p>
        <div className="home-hero-edition"><span>Bộ sưu tập mới — 2026</span><a href={jewelryHref} className="home-hero-cta">Khám phá <Icon name="arrow" /></a></div>
      </div>
      <div className="home-hero-photo"><Image src={heroBanner} alt="Bàn tay cầm mặt dây chuyền Opal GEME trên nền xám." fill sizes="(max-width: 767px) 100vw, 62vw" preload /></div>
    </section>
    <BrandStrip />
    <HomeQuickCategories categories={facets.categories} />
    <CategoryTiles images={categoryTileImages} jewelryHref={jewelryHref} />

    <section className="home-products home-new-products content-width" id="san-pham">
      <div className="section-heading home-section-heading"><div><span className="eyebrow">NEW ARRIVALS</span><h2>Sản phẩm mới nhất</h2></div><a href="/new-arrivals">Xem tất cả <Icon name="arrow" /></a></div>
      <HomeRailProducts kind="new" initial={newestProducts.data} promotions={promotionsResult.promotions} />
    </section>

    <HomeGreenEdit imageHref={jadeHref} images={greenEditImages} />
    <HomeShopByBudget />

    {homeFavorites.data && (
      <section className="home-products home-best-sellers content-width" aria-labelledby="home-featured-title">
        <div className="section-heading home-section-heading">
          <h2 id="home-featured-title">GEME gợi ý</h2>
        </div>
        <HomeSuggested initial={homeFavorites.data} promotions={promotionsResult.promotions} />
      </section>
    )}

    <Suspense fallback={null}><HomeGemstoneDiscovery categories={facets.categories} materials={facets.materials} /></Suspense>
    <HomeLifestyle categories={facets.categories} images={lifestyleImages} />
    <section className="home-story content-width" id="ve-geme">
      <div className="home-story-copy"><h2 data-geme-reveal>Từ thiên nhiên, qua đôi tay.</h2><a href="/ve-geme">Khám phá câu chuyện GEME <Icon name="arrow" /></a></div>
      <div className="home-story-photo" data-geme-reveal><img src={storyBanner} alt="Nghệ nhân kiểm tra chiếc nhẫn Opal trong quá trình chế tác" loading="lazy" decoding="async" /></div>
    </section>
    <Suspense fallback={null}><HomeJournal /></Suspense>
    <HomeAssurances />
    <Footer />
  </main>;
}
