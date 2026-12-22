import type { MetadataRoute } from "next";
import { getStoreSitemapBlogPosts, getStoreSitemapProducts, requireStoreApi } from "./lib/store-api.ts";
import { buildStoreSitemap } from "./lib/sitemap-entries.ts";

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

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [products, posts] = await Promise.all([allPublicProducts(), allPublishedArticles()]);
  return buildStoreSitemap(products, posts);
}
