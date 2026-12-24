import { randomUUID } from "node:crypto";
import { blockTypes, createBlock, emptyDocument, validateDocument, validatePublish } from "../dist/collections/collection-contract.js";

// Called only by the isolated E2E server after its database guard.
export async function seedCollectionFixtures(db, databaseUrl) {
  const url = new URL(databaseUrl);
  if (process.env.RUN_POSTGRES_INTEGRATION_TESTS !== "1" || !["127.0.0.1", "localhost"].includes(url.hostname) || url.pathname !== "/geme_e2e_ci") {
    throw new Error("Dedicated E2E database required.");
  }
  const productId = "00000000-0000-4000-8000-000000000001";
  const collectionId = randomUUID();
  const media = { desktopUrl: "/images/home/geme/01-hero-opal.webp", alt: "Ảnh thử nghiệm", fit: "cover", focusX: 50, focusY: 50, aspect: "landscape" };
  const detail = emptyDocument();
  Object.assign(detail, { name: "Bộ sưu tập thử nghiệm", slug: "bo-suu-tap-e2e", showFilters: true });
  detail.membership.productIds = [productId];
  const heading = createBlock("page-heading", randomUUID()); heading.config.title = detail.name;
  const grid = createBlock("product-grid", randomUUID()); grid.config.source = { mode: "current-collection", sort: "curated", limit: 24 };
  detail.layout.blocks = [heading, grid];
  await db.collection.create({ data: { id: collectionId, slug: detail.slug, draft: detail, status: "PUBLISHED", publishedVersion: 1,
    products: { create: { productId, sortOrder: 0 } }, revisions: { create: { version: 1, snapshot: detail } } } });
  await db.collection.create({ data: { slug: "bo-suu-tap-an-e2e", draft: { ...detail, slug: "bo-suu-tap-an-e2e" }, status: "HIDDEN" } });

  const landing = emptyDocument(); landing.name = "Collections"; landing.slug = "collections";
  landing.layout.blocks = blockTypes.map(type => {
    const block = createBlock(type, randomUUID());
    const c = block.config;
    if (type === "page-heading") c.title = "Collections";
    if (type === "rich-text") c.description = "Nội dung thử nghiệm";
    if (type === "collection-grid" || type === "related-collections") c.collectionIds = [collectionId];
    if (["collection-banner", "collection-feature", "shop-the-look", "product-spotlight", "image-text"].includes(type)) c.media = media;
    if ("source" in c) c.source = { mode: "manual", productIds: [productId] };
    if (type === "product-spotlight") c.productId = productId;
    if (type === "shop-the-look") c.hotspots = [{ productId, x: 50, y: 50 }];
    if (type === "editorial-mosaic") c.items = [{ media }, { media }];
    if (type === "video") { c.url = "/collection-e2e-video.mp4"; c.poster = media; }
    return block;
  });
  const error = validateDocument(landing, true) || validatePublish(landing);
  if (error) throw new Error(error);
  await db.collectionLanding.update({ where: { key: "collections" }, data: { draft: landing, publishedVersion: 1,
    revisions: { create: { version: 1, snapshot: landing } } } });
}
