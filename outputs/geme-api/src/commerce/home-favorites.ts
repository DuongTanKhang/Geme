import { Prisma } from "../generated/prisma/client.js";
import type { PrismaService } from "../prisma/prisma.service.js";

// RECEIVED is recorded after inspection. CLOSED can also mean a completed
// exchange, whose confirmation is recorded on the exchange instead.
export const HOME_FINAL_RETURN_STATUSES = ["RECEIVED", "CLOSED"] as const;
export type HomeRankRow = { productId: string; netUnits: bigint; latestSale: Date };
export type HomeFavoritesResult<T> = { mode: "ranked" | "suggested"; products: T[] } | { mode: "empty"; products: [] };

export function readHomeRankBatch(prisma: PrismaService, now: Date, statuses: readonly string[], size: number, offset: number, kind?: "JEWELRY" | "GEMSTONE") {
  if (!statuses.length) throw new Error("Home favorites: missing final return status mapping");
  const from = new Date(now.getTime() - 30 * 86400000);
  const kindFilter = kind ? Prisma.sql`AND EXISTS (SELECT 1 FROM products p WHERE p.id = i.product_id AND p.kind = CAST(${kind} AS product_kind))` : Prisma.empty;
  return prisma.$queryRaw<HomeRankRow[]>`
    WITH sold_lines AS (
      SELECT i.id, i.product_id, i.quantity, o.delivered_at
      FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE o.status = 'DELIVERED' AND o.delivered_at >= ${from}
        AND o.delivered_at <= ${now} AND i.product_id IS NOT NULL ${kindFilter}
    ), valid_returns AS (
      SELECT ri.order_item_id, SUM(ri.quantity)::bigint AS returned_units
      FROM order_return_items ri JOIN order_returns r ON r.id = ri.return_id
      JOIN sold_lines s ON s.id = ri.order_item_id
      WHERE r.status IN (${Prisma.join([...statuses])})
        AND ((r.request_type = 'RETURN' AND r.received_at IS NOT NULL AND r.received_at <= ${now})
          OR (r.request_type = 'EXCHANGE' AND EXISTS (
            SELECT 1 FROM order_return_exchanges e WHERE e.return_id = r.id
              AND e.status = 'COMPLETED' AND e.completed_at <= ${now}
          )))
      GROUP BY ri.order_item_id
    ), net_lines AS (
      SELECT s.product_id, s.delivered_at,
        GREATEST(s.quantity::bigint - COALESCE(r.returned_units, 0), 0) AS units
      FROM sold_lines s LEFT JOIN valid_returns r ON r.order_item_id = s.id
    )
    SELECT product_id AS "productId", SUM(units)::bigint AS "netUnits", MAX(delivered_at) AS "latestSale"
    FROM net_lines WHERE units > 0 GROUP BY product_id
    ORDER BY "netUnits" DESC, "latestSale" DESC, "productId" ASC LIMIT ${size} OFFSET ${offset}
  `;
}

export function vietnamDayKey(now: Date) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function readHomeSuggestionBatch(prisma: PrismaService, day: string, newIds: string[], size: number, offset: number, kind?: "JEWELRY" | "GEMSTONE") {
  const kindFilter = kind ? Prisma.sql`AND kind = CAST(${kind} AS product_kind)` : Prisma.empty;
  return prisma.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM products WHERE status = 'ACTIVE' ${kindFilter}
    ORDER BY CASE WHEN id = ANY(${newIds}::uuid[]) THEN 1 ELSE 0 END ASC,
      hashtextextended(CONCAT(${day}::text, ':', id::text), 0) ASC, id ASC
    LIMIT ${size} OFFSET ${offset}
  `;
}

// Hydration can omit hidden or unavailable products. Preserve candidate order
// and continue through subsequent batches before deciding there are no sales.
export async function collectHomeCards<T extends { id: string }>(
  readBatch: (offset: number, size: number) => Promise<string[]>,
  hydrate: (ids: string[]) => Promise<T[]>,
  canBuy: (product: T) => boolean,
  size = 64,
): Promise<T[]> {
  const cards: T[] = [];
  const seen = new Set<string>();
  for (let offset = 0; ; offset += size) {
    const ids = await readBatch(offset, size);
    if (!ids.length) break;
    const records = new Map((await hydrate(ids)).map(product => [product.id, product]));
    for (const id of ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const product = records.get(id);
      if (product && canBuy(product)) cards.push(product);
      if (cards.length === 8) return cards;
    }
    if (ids.length < size) break;
  }
  return cards;
}

export function canBuyHomeProduct(product: any) {
  if (product.kind === "GEMSTONE" && product.isPremiumGemstone) return false;
  const spheres = Array.isArray(product.sphereItems) ? product.sphereItems : [];
  if (Number(product._count?.sphereItems) > 0 || spheres.length) {
    const kg = spheres.reduce((sum: number, item: any) => sum + (Number(item.weightKg) || 0), 0);
    if (Number(product.stock) !== spheres.length || Math.abs(Number(product.stockKg || 0) - kg) >= 0.0005) return false;
    return spheres.some((item: any) => item.status === "AVAILABLE" && Number(item.weightKg) > 0 && Number(item.price) > 0 && Array.isArray(item.imageUrls) && item.imageUrls.some((url: unknown) => typeof url === "string" && url.trim()));
  }
  const variants = Array.isArray(product.variants) ? product.variants : [];
  return variants.length ? variants.some((variant: any) => Number(variant.stock) > 0) : Number(product.stock) > 0;
}
