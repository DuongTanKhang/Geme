import { getStoreCatalogPage, type StoreProduct } from "../../../lib/store-api";

const allowedKinds = new Set<StoreProduct["kind"]>(["JEWELRY", "GEMSTONE", "OTHER"]);

export async function GET(request: Request) {
  const searchParams = new URL(request.url).searchParams;
  const requestedKind = searchParams.get("kind") as StoreProduct["kind"] | null;
  const result = await getStoreCatalogPage({
    kind: requestedKind && allowedKinds.has(requestedKind) ? requestedKind : "JEWELRY",
    categoryIds: searchParams.getAll("categoryIds").slice(0, 80),
    stoneSlugs: searchParams.getAll("stoneSlugs").slice(0, 80),
    sizes: searchParams.getAll("sizes").slice(0, 80),
    priceRange: searchParams.get("priceRange") || "",
    search: searchParams.get("search") || "",
    sort: searchParams.get("sort") || "newest",
    page: Number(searchParams.get("page")) || 1,
    facetsOnly: searchParams.get("facetsOnly") === "true",
  });

  if (!result.connected) return Response.json({ message: "Chưa kết nối được danh mục sản phẩm GEME." }, { status: 503 });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
