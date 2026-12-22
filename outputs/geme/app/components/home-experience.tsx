import Image from "next/image";
import { getStoreBlogJournalPage, getStoreCatalogPage, type StoreCategory, type StoreMaterial } from "../lib/store-api";
import { gemstoneChoices } from "../lib/gemstone-choices";
import { isStoreMediaProxyUrl, storeMediaDeliveryUrl } from "../lib/store-media";

function HomeEditorialImage({ src, sizes }: { src: string; sizes: string }) {
  const source = storeMediaDeliveryUrl(src) || src;
  const external = /^https?:\/\//i.test(source);
  return <Image src={source} alt="" fill sizes={sizes} unoptimized={external || isStoreMediaProxyUrl(source)} />;
}

export function HomeQuickCategories({ categories }: { categories: StoreCategory[] }) {
  const definitions = [
    ["Nhẫn", /^nhẫn$/i], ["Vòng tay", /^vòng tay$/i], ["Dây chuyền", /^dây chuyền$/i],
    ["Charm", /^charm$/i], ["Khuyên tai", /^(khuyên tai|bông tai|hoa tai)$/i],
  ] as const;
  const items: { label: string; href: string }[] = definitions.flatMap(([label, match]) => {
    const category = categories.filter(c => c.status === "ACTIVE" && c.kind === "JEWELRY" &&
      c.usage === "PRODUCT_CATEGORY" && match.test(c.name.trim())).sort((a, b) => a.level - b.level || a.sortOrder - b.sortOrder)[0];
    return category ? [{ label, href: "/san-pham?danh-muc=" + encodeURIComponent(category.slug) }] : [];
  });
  items.push({ label: "Đá quý tự nhiên", href: "/da-quy" });
  return <nav className="home-quick-nav content-width" aria-label="Danh mục mua sắm nhanh">
    {items.map(item => <a key={item.href} href={item.href}>{item.label}<span aria-hidden="true">↗</span></a>)}
  </nav>;
}

const budgetRanges = [
  ["under1", "Dưới 1 triệu", "Nhẹ nhàng cho mỗi ngày"],
  ["1to2", "1–2 triệu", "Dấu ấn riêng"],
  ["2to5", "2–5 triệu", "Một lựa chọn đặc biệt"],
  ["over5", "Trên 5 triệu", "Thiết kế nổi bật"],
] as const;

export function HomeShopByBudget() {
  return <section className="home-budget content-width" aria-labelledby="home-budget-title">
    <h2 id="home-budget-title">Tìm món trang sức phù hợp</h2>
    <p>Khám phá theo mức ngân sách của bạn.</p>
    <div className="home-budget-grid">{budgetRanges.map(([key, label, detail]) =>
      <a key={key} href={"/san-pham?gia=" + key}><span>{detail}</span><strong>{label}</strong><span aria-hidden="true">Khám phá ↗</span></a>)}</div>
  </section>;
}

export async function HomeGemstoneDiscovery({ categories, materials }: { categories: StoreCategory[]; materials: StoreMaterial[] }) {
  const catalog = await getStoreCatalogPage({ kind: "GEMSTONE", facetsOnly: true }).catch(() => null);
  if (!catalog?.connected) return null;
  const slugs = new Set(catalog.facets.stones.filter(s => s.count > 0).map(s => s.slug));
  const choices = catalog.connected ? gemstoneChoices(categories, materials, slugs).slice(0, 8) : [];
  return <section className="home-gemstones content-width" id="da-quy" aria-labelledby="home-gemstones-title">
    <div className="section-heading gemstone-heading"><div><span className="eyebrow">KHÁM PHÁ ĐÁ QUÝ</span><h2 id="home-gemstones-title">Tìm viên đá của bạn</h2></div><a href="/da-quy">Xem tất cả ↗</a></div>
    {choices.length > 0 && <div className="home-gemstone-discovery">{choices.map(item =>
      <a key={item.slug} href={"/da-quy?loai=" + encodeURIComponent(item.slug)}>
        <span className="home-gemstone-discovery-photo">{item.image
          ? <HomeEditorialImage src={item.image} sizes="(max-width: 767px) 42vw, 13vw" />
          : <span>{item.name}</span>}</span><strong>{item.name}</strong>
      </a>)}</div>}
  </section>;
}

export async function HomeJournal() {
  const journal = await getStoreBlogJournalPage({ limit: 3, offset: 0 }).catch(() => null);
  if (!journal?.connected || !journal.posts.length) return null;
  return <section className="home-journal content-width" aria-labelledby="home-journal-title">
    <div className="section-heading"><h2 id="home-journal-title">GEME Journal</h2><a href="/blog">Xem tất cả ↗</a></div>
    <div className="home-journal-grid">{journal.posts.slice(0, 3).map(post =>
      <article key={post.id}><a href={"/blog/" + encodeURIComponent(post.slug)}>
        <div className="home-journal-photo">{post.coverImageUrl && <HomeEditorialImage src={post.coverImageUrl} sizes="(max-width: 767px) 100vw, 33vw" />}</div>
        {post.category && <span>{post.category}</span>}<h3>{post.title}</h3>
        {post.summary && <p>{post.summary}</p>}<span>Đọc câu chuyện ↗</span>
      </a></article>)}</div>
  </section>;
}
