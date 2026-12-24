import { absoluteSiteUrl, validDate } from "./seo.ts";

type SitemapItem = { slug: string; createdAt?: string; updatedAt?: string; publishedAt?: string | null };

export function buildStoreSitemap(products: SitemapItem[], posts: SitemapItem[], collections: SitemapItem[] = [], landing = false) {
  const staticPaths = ["/", "/san-pham", "/da-quy", "/new-arrivals", "/blog", "/ve-geme", "/lien-he"];
  const entries: Array<{ url: string; lastModified?: Date }> = staticPaths.map((path) => ({ url: absoluteSiteUrl(path) }));
  if (landing) entries.push({ url: absoluteSiteUrl("/collections") });
  for (const collection of collections) {
    if (collection.slug?.trim()) entries.push({ url: absoluteSiteUrl("/collections/" + encodeURIComponent(collection.slug.trim())) });
  }
  for (const product of products) {
    if (product.slug?.trim()) entries.push({
      url: absoluteSiteUrl(`/san-pham/${encodeURIComponent(product.slug.trim())}`),
      lastModified: validDate(product.updatedAt || product.createdAt),
    });
  }
  for (const post of posts) {
    if (post.slug?.trim()) entries.push({
      url: absoluteSiteUrl(`/blog/${encodeURIComponent(post.slug.trim())}`),
      lastModified: validDate(post.updatedAt || post.publishedAt || post.createdAt),
    });
  }
  const unique = new Map(entries.map((entry) => [entry.url, entry]));
  if (unique.size > 50_000) throw new Error("Sitemap GEME vượt giới hạn 50.000 URL; hãy tách sitemap theo loại nội dung.");
  return [...unique.values()];
}
