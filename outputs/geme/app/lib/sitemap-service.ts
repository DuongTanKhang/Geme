import {
  groupCount, itemEntry, parseSitemapFile, renderSitemapIndex, renderUrlset, sitemapFiles,
  sitemapUrl, staticEntries, SITEMAP_SHARD_SIZE, type SitemapEntry, type SitemapGroup,
  type SitemapItem, type SitemapManifest,
} from "./sitemap-entries.ts";

type ManifestData = Omit<SitemapManifest, "collectionLanding">;
export type SitemapSources = {
  manifest: () => Promise<ManifestData>;
  collectionLanding: () => Promise<boolean>;
  items: (group: "products" | "blog" | "collections", limit: number, offset: number) => Promise<SitemapItem[]>;
};
type Cached<T> = { value: T; stale: boolean };

export function createSitemapService(sources: SitemapSources, now = Date.now) {
  const values = new Map<string, { value: unknown; at: number }>();
  const pending = new Map<string, Promise<unknown>>();
  const failedAt = new Map<string, number>();
  const ttl = 5 * 60_000, maxAge = 24 * 60 * 60_000;
  async function cached<T>(key: string, load: () => Promise<T>): Promise<Cached<T>> {
    const previous = values.get(key);
    if (previous && now() - previous.at < ttl) return { value: previous.value as T, stale: false };
    if (previous && now() - (failedAt.get(key) ?? -Infinity) < 30_000 && now() - previous.at < maxAge) {
      return { value: previous.value as T, stale: true };
    }
    let work = pending.get(key) as Promise<T> | undefined;
    if (!work) {
      work = load().then(value => {
        if (values.size >= 128 && !values.has(key)) values.delete(values.keys().next().value!);
        values.set(key, { value, at: now() });
        failedAt.delete(key);
        return value;
      }).catch(error => {
        if (previous) failedAt.set(key, now());
        throw error;
      }).finally(() => pending.delete(key));
      pending.set(key, work);
    }
    try { return { value: await work, stale: false }; }
    catch (error) {
      if (previous && now() - previous.at < maxAge) return { value: previous.value as T, stale: true };
      throw error;
    }
  }
  function manifest() {
    return cached("manifest", async (): Promise<SitemapManifest> => {
      const [data, collectionLanding] = await Promise.all([sources.manifest(), sources.collectionLanding()]);
      if (![data.products, data.blog, data.collections].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 500_000_000)
        || !Array.isArray(data.publishedPolicies) || typeof collectionLanding !== "boolean") throw new Error("Invalid sitemap manifest");
      return { ...data, collectionLanding };
    });
  }
  async function child(group: SitemapGroup, shard: number, data: SitemapManifest) {
    return cached(`${group}:${shard}:${groupCount(group, data)}:${group === "collections" && data.collectionLanding}:${group === "pages" ? data.publishedPolicies.join(",") : ""}`, async () => {
      let entries: SitemapEntry[] = [];
      if (group === "categories" || group === "pages") entries = staticEntries(group, data);
      else {
        const start = (shard - 1) * SITEMAP_SHARD_SIZE;
        const end = Math.min(start + SITEMAP_SHARD_SIZE, groupCount(group, data));
        const landing = group === "collections" && data.collectionLanding;
        if (landing && start === 0) entries.push({ url: sitemapUrl("/collections") });
        const offset = Math.max(0, start - (landing ? 1 : 0));
        const count = end - start - entries.length;
        for (let base = 0; base < count; base += 2000) {
          const batches = Array.from({ length: Math.min(4, Math.ceil((count - base) / 500)) }, (_, i) => {
            const at = base + i * 500, size = Math.min(500, count - at);
            return { at, size };
          });
          const results = await Promise.all(batches.map(b => sources.items(group, b.size, offset + b.at)));
          results.forEach((rows, i) => {
            if (!Array.isArray(rows) || rows.length !== batches[i].size) throw new Error("Incomplete sitemap data");
            entries.push(...rows.map(row => itemEntry(group, row)));
          });
        }
      }
      return renderUrlset(entries);
    });
  }
  return {
    async response(file: string) {
      if (file !== "sitemap.xml" && !/^sitemap-(products|categories|collections|blog|pages)(?:-[1-9]\d*)?\.xml$/.test(file)) {
        return new Response(null, { status: 404 });
      }
      try {
        const current = await manifest();
        let xml: string, stale = current.stale;
        if (file === "sitemap.xml") xml = renderSitemapIndex(sitemapFiles(current.value));
        else {
          const parsed = parseSitemapFile(file, current.value);
          if (!parsed) return new Response(null, { status: 404 });
          const result = await child(parsed.group, parsed.shard, current.value);
          xml = result.value;
          stale ||= result.stale;
        }
        return new Response(xml, { headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Cache-Control": stale ? "no-store" : "public, max-age=0, s-maxage=300, stale-if-error=86400",
        } });
      } catch {
        console.warn("[sitemap] Unable to load", file);
        return new Response("Sitemap temporarily unavailable", { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "60" } });
      }
    },
  };
}
