import Image from "next/image";
import type { CSSProperties } from "react";
import { getStoreBlogJournalPage, getStoreCatalogPage, type StoreCategory, type StoreMaterial } from "../lib/store-api";
import { gemstoneChoices } from "../lib/gemstone-choices";
import { isStoreMediaProxyUrl, storeMediaDeliveryUrl } from "../lib/store-media";

function HomeEditorialImage({ src, sizes }: { src: string; sizes: string }) {
  const source = storeMediaDeliveryUrl(src) || src;
  const external = /^https?:\/\//i.test(source);
  return <Image src={source} alt="" fill sizes={sizes} unoptimized={external || isStoreMediaProxyUrl(source)} />;
}

export async function HomeGemstoneDiscovery({ categories, materials }: { categories: StoreCategory[]; materials: StoreMaterial[] }) {
  const catalog = await getStoreCatalogPage({ kind: "GEMSTONE", facetsOnly: true }).catch(() => null);
  if (!catalog?.connected) return null;
  const slugs = new Set(catalog.facets.stones.filter(s => s.count > 0).map(s => s.slug));
  const choices = gemstoneChoices(categories, materials, slugs).slice(0, 8);
  if (!choices.length) return null;
  return <section className="home-gemstones content-width" id="da-quy" aria-labelledby="home-gemstones-title">
    <div className="section-heading gemstone-heading"><div><span className="eyebrow">KHÁM PHÁ ĐÁ QUÝ</span><h2 id="home-gemstones-title">Tìm viên đá của bạn</h2></div><a href="/da-quy">Xem tất cả ↗</a></div>
    <div className="home-gemstone-discovery" style={{ "--stone-count": choices.length } as CSSProperties}>{choices.map(item =>
      <a key={item.slug} href={"/da-quy?loai=" + encodeURIComponent(item.slug)}>
        <span className="home-gemstone-discovery-photo">{item.image
          ? <HomeEditorialImage src={item.image} sizes="(max-width: 767px) 42vw, 13vw" />
          : <span>{item.name}</span>}</span><strong>{item.name}</strong>
      </a>)}</div>
  </section>;
}

export async function HomeJournal() {
  const journal = await getStoreBlogJournalPage({ limit: 3, offset: 0 }).catch(() => null);
  if (!journal?.connected || !journal.posts.length) return null;
  return <section className="home-journal content-width" aria-labelledby="home-journal-title">
    <div className="section-heading"><h2 id="home-journal-title">GEME Journal</h2><a href="/blog">Xem tất cả ↗</a></div>
    <div className="home-journal-grid">{journal.posts.slice(0, 3).map(post =>
      <article key={post.id}><a href={"/blog/" + encodeURIComponent(post.slug)}>
        {post.coverImageUrl && <div className="home-journal-photo"><HomeEditorialImage src={post.coverImageUrl} sizes="(max-width: 767px) 100vw, 33vw" /></div>}
        {post.category && <span className="home-journal-category">{post.category}</span>}<h3>{post.title}</h3>
        <span className="home-journal-read">Đọc câu chuyện ↗</span>
      </a></article>)}</div>
  </section>;
}
