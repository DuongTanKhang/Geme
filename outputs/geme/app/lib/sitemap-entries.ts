import { absoluteSiteUrl, getPublicSiteUrl, validDate } from "./seo.ts";

export const SITEMAP_GROUPS = ["products", "categories", "collections", "blog", "pages"] as const;
export type SitemapGroup = typeof SITEMAP_GROUPS[number];
export type SitemapItem = { slug: string; createdAt?: string | Date; updatedAt?: string | Date; publishedAt?: string | Date | null };
export type SitemapEntry = { url: string; lastModified?: string | Date };
export type SitemapManifest = {
  products: number; blog: number; collections: number; collectionLanding: boolean; publishedPolicies: string[];
};

export const SITEMAP_SHARD_SIZE = 10_000;
export const SITEMAP_MAX_BYTES = 50 * 1024 * 1024;
const policies = new Set(["mua-hang", "doi-tra", "bao-hanh", "bao-mat", "khieu-nai", "dieu-khoan-su-dung"]);
const pages = ["/", "/new-arrivals", "/blog", "/ve-geme", "/lien-he"];
const namespace = "http://www.sitemaps.org/schemas/sitemap/0.9";
const declaration = '<?xml version="1.0" encoding="UTF-8"?>';

function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

export function sitemapUrl(path: string) {
  if (!path.startsWith("/") || path.startsWith("//") || /[?#\\]/.test(path)) throw new Error("Invalid sitemap path");
  const url = new URL(absoluteSiteUrl(path));
  if (url.origin !== getPublicSiteUrl().origin || url.protocol !== "https:" || url.href.length > 2048) throw new Error("Invalid sitemap URL");
  return url.href;
}

export function itemEntry(group: "products" | "blog" | "collections", item: SitemapItem): SitemapEntry {
  const slug = item.slug?.trim();
  if (!slug || /[/?#\\]/.test(slug) || slug === "." || slug === "..") throw new Error("Invalid sitemap slug");
  const encoded = encodeURIComponent(slug).replace(/[!'()*]/g, ch => "%" + ch.charCodeAt(0).toString(16).toUpperCase());
  const prefix = group === "products" ? "/san-pham/" : group === "blog" ? "/blog/" : "/collections/";
  const date = group === "collections" ? validDate(item.publishedAt) : validDate(item.updatedAt) || validDate(item.publishedAt) || validDate(item.createdAt);
  return { url: sitemapUrl(prefix + encoded), ...(date ? { lastModified: date } : {}) };
}

export function staticEntries(group: "categories" | "pages", manifest: SitemapManifest): SitemapEntry[] {
  const paths = group === "categories" ? ["/san-pham", "/da-quy"] :
    [...pages, ...manifest.publishedPolicies.filter(slug => policies.has(slug)).map(slug => "/chinh-sach/" + slug)];
  return [...new Set(paths)].map(path => ({ url: sitemapUrl(path) }));
}

export function groupCount(group: SitemapGroup, manifest: SitemapManifest) {
  if (group === "categories" || group === "pages") return staticEntries(group, manifest).length;
  return manifest[group] + (group === "collections" && manifest.collectionLanding ? 1 : 0);
}

export function sitemapFiles(manifest: SitemapManifest) {
  return SITEMAP_GROUPS.flatMap(group => {
    const count = groupCount(group, manifest);
    if (!count) return [];
    const shards = Math.ceil(count / SITEMAP_SHARD_SIZE);
    return shards === 1 ? [`/sitemap-${group}.xml`] :
      Array.from({ length: shards }, (_, i) => `/sitemap-${group}-${i + 1}.xml`);
  });
}

export function parseSitemapFile(file: string, manifest: SitemapManifest): { group: SitemapGroup; shard: number } | null {
  const match = /^sitemap-(products|categories|collections|blog|pages)(?:-([1-9]\d*))?\.xml$/.exec(file);
  if (!match) return null;
  const group = match[1] as SitemapGroup, count = groupCount(group, manifest);
  const shards = Math.ceil(count / SITEMAP_SHARD_SIZE), shard = match[2] ? Number(match[2]) : 1;
  if (!shards || !Number.isSafeInteger(shard) || shard > shards || (shards === 1 && match[2]) || (shards > 1 && !match[2])) return null;
  return { group, shard };
}

function checkedXml(xml: string) {
  if (Buffer.byteLength(xml, "utf8") > SITEMAP_MAX_BYTES) throw new Error("Sitemap exceeds byte limit");
  return xml;
}

export function renderUrlset(entries: SitemapEntry[]) {
  const unique = [...new Map(entries.map(entry => [entry.url, entry])).values()];
  if (unique.length > SITEMAP_SHARD_SIZE) throw new Error("Sitemap exceeds shard size");
  const body = unique.map(({ url, lastModified }) => {
    const parsed = new URL(url);
    if (parsed.origin !== getPublicSiteUrl().origin || parsed.protocol !== "https:" || parsed.search || parsed.hash || url.length > 2048) throw new Error("Invalid sitemap URL");
    const date = validDate(lastModified);
    return "<url><loc>" + escapeXml(url) + "</loc>" + (date ? "<lastmod>" + date.toISOString() + "</lastmod>" : "") + "</url>";
  }).join("");
  return checkedXml(declaration + '<urlset xmlns="' + namespace + '">' + body + "</urlset>");
}

export function renderSitemapIndex(paths: string[]) {
  const unique = [...new Set(paths)];
  if (unique.length > 50_000) throw new Error("Sitemap index exceeds protocol limit");
  return checkedXml(declaration + '<sitemapindex xmlns="' + namespace + '">' +
    unique.map(path => "<sitemap><loc>" + escapeXml(sitemapUrl(path)) + "</loc></sitemap>").join("") + "</sitemapindex>");
}
