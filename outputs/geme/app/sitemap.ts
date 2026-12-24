import type { MetadataRoute } from "next";
import { getStoreSitemapBlogPosts, getStoreSitemapProducts, requireStoreApi } from "./lib/store-api.ts";
import { buildStoreSitemap } from "./lib/sitemap-entries.ts";
import { collectionFetch, type CollectionSummary } from "./lib/collections-api.ts";

export const dynamic = "force-dynamic";
const PAGE_SIZE = 500;
const MAX_URLS_PER_SITEMAP = 50_000;

async function allPublicProducts() {
  const products: Array<{ slug: string; createdAt?: string; updatedAt?: string }> = [];
  for (let offset = 0; offset < MAX_URLS_PER_SITEMAP; offset += PAGE_SIZE) {
    const result = requireStoreApi(await getStoreSitemapProducts(PAGE_SIZE, offset), "danh sách sản phẩm cho sitemap");
    const entries = result.data || [];
    products.push(...entries);
    if (entries.length < PAGE_SIZE) return products;
  }
  throw new Error("Sitemap sản phẩm đã chạm giới hạn 50.000 URL; cần chia thành nhiều sitemap trước khi có thêm sản phẩm.");
}

async function allPublishedArticles() {
  const posts: Array<{ slug: string; createdAt?: string; updatedAt?: string; publishedAt?: string | null }> = [];
  for (let offset = 0; offset < MAX_URLS_PER_SITEMAP; offset += PAGE_SIZE) {
    const result = requireStoreApi(await getStoreSitemapBlogPosts(PAGE_SIZE, offset), "danh sách bài viết cho sitemap");
    const entries = result.data || [];
    posts.push(...entries);
    if (entries.length < PAGE_SIZE) return posts;
  }
  throw new Error("Sitemap bài viết đã chạm giới hạn 50.000 URL; cần chia thành nhiều sitemap trước khi có thêm bài viết.");
}

async function allPublishedCollections() {
  const items: CollectionSummary[] = [];
  for (let page=1; page<=500; page++) {
    const result=await collectionFetch<{items:CollectionSummary[];nextPage:number|null}>("?page="+page);
    if (!result) return items;
    items.push(...result.items);
    if (!result.nextPage) return items;
  }
  throw new Error("Sitemap bộ sưu tập vượt giới hạn 50.000 URL.");
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, posts, collections, menu] = await Promise.all([allPublicProducts(), allPublishedArticles(), allPublishedCollections(), collectionFetch<{available:boolean}>("/menu-status")]);
  return buildStoreSitemap(products, posts, collections, Boolean(menu?.available));
}
