import assert from "node:assert/strict";
import { test } from "node:test";
import { createSiteStructuredData } from "../app/lib/site-schema.ts";
import { createProductStructuredData } from "../app/lib/product-schema.ts";

process.env.GEME_SITE_URL = "https://geme.vn";

test("site graph uses public contact data and filters invalid social links", () => {
  const graph = createSiteStructuredData({ footerContent: {
    email: "support@geme.vn", phone: "0943100586", logoImageUrl: "/geme-favicon-transparent.png",
    socialLinks: [{ href: "https://facebook.com/geme" }, { href: "javascript:alert(1)" }],
    taxId: "private",
  } })["@graph"];
  assert.equal(graph[0]["@type"], "OnlineStore");
  assert.deepEqual(graph[0].sameAs, ["https://facebook.com/geme"]);
  assert.equal(graph[1].publisher["@id"], graph[0]["@id"]);
  assert.equal(JSON.stringify(graph).includes("private"), false);
});

test("product ratings use only valid published review values", () => {
  const product = { id: "1", sku: "ABC", name: "Nhẫn", slug: "nhan", kind: "JEWELRY",
    price: 100000, stock: 2, images: [], variants: [], reviews: [{ rating: 5 }, { rating: 3 }, { rating: 0 }] };
  const schema = createProductStructuredData(product);
  assert.equal(schema.aggregateRating.ratingValue, 4);
  assert.equal(schema.aggregateRating.reviewCount, 2);
  assert.equal(schema.offers.availability, "https://schema.org/InStock");
  assert.equal(createProductStructuredData({ ...product, reviews: [] }).aggregateRating, undefined);
});
