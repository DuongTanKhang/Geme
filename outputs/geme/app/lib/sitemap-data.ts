import { collectionFetch } from "./collections-api.ts";
import {
  getStoreSitemapCollections, getStoreSitemapManifest, getStoreSitemapProducts,
  getStoreSitemapBlogPosts, requireStoreApi,
} from "./store-api.ts";
import { createSitemapService } from "./sitemap-service.ts";

export const sitemapService = createSitemapService({
  async manifest() {
    const result = requireStoreApi(await getStoreSitemapManifest(), "sitemap manifest");
    if (!result.data) throw new Error("Missing sitemap manifest");
    return result.data;
  },
  async collectionLanding() {
    const result = await collectionFetch<{ available: boolean }>("/menu-status");
    if (!result || typeof result.available !== "boolean") throw new Error("Missing collection status");
    return result.available;
  },
  async items(group, limit, offset) {
    const result = requireStoreApi(await (group === "products" ? getStoreSitemapProducts(limit, offset)
      : group === "blog" ? getStoreSitemapBlogPosts(limit, offset) : getStoreSitemapCollections(limit, offset)), "sitemap entries");
    if (!Array.isArray(result.data)) throw new Error("Invalid sitemap entries");
    return result.data;
  },
});
