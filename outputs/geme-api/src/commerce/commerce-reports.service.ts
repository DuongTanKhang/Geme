import { BadRequestException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { parseReportDate } from "./commerce-helpers.js";

export class CommerceReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async grossProfitReport(query: Record<string, string>) {
    const grains = new Set(["day", "week", "month", "quarter"]);
    const grain = String(query.grain || "month").toLowerCase();
    if (!grains.has(grain)) throw new BadRequestException("Kỳ báo cáo phải là day, week, month hoặc quarter.");
    const to = parseReportDate(query.to, new Date(), "end");
    const from = parseReportDate(query.from, new Date(to.getTime() - 30 * 86400000), "start");
    if (to <= from) throw new BadRequestException("Ngày kết thúc phải sau ngày bắt đầu.");
    if (to.getTime() - from.getTime() > 1095 * 86400000) throw new BadRequestException("Khoảng báo cáo tối đa là 3 năm.");

    const rows = await this.prisma.$queryRaw<Array<{
      bucket: string; revenue: unknown; cost: unknown; profit: unknown; soldQuantity: number;
      missingCostLines: number; missingCostRevenue: unknown; returnedQuantity: number;
    }>>`
      WITH sales_lines AS (
        SELECT o.id AS order_id, o.placed_at, i.id AS order_item_id, i.product_sku, i.quantity,
               i.line_total,
               (SELECT SUM(ri.unit_cost * ri.quantity) / NULLIF(SUM(ri.quantity), 0)
                FROM inventory_receipt_items ri
                JOIN inventory_receipts receipt ON receipt.id = ri.receipt_id
                WHERE UPPER(BTRIM(ri.product_sku)) = UPPER(BTRIM(i.product_sku))
                  AND ri.unit_cost > 0 AND receipt.status::text = 'COMPLETED'
                  AND receipt.received_at <= o.placed_at) AS average_unit_cost
        FROM orders o JOIN order_items i ON i.order_id = o.id
        WHERE o.placed_at >= ${from} AND o.placed_at <= ${to}
          AND o.status::text IN ('PROCESSING','SHIPPING','DELIVERED')
      ), sales_buckets AS (
        SELECT DATE_TRUNC(${grain}, s.placed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS bucket,
               SUM(s.line_total)::numeric AS revenue,
               ROUND(SUM(COALESCE(s.average_unit_cost, 0) * s.quantity))::numeric AS cost,
               SUM(s.quantity)::int AS sold_quantity,
               COUNT(*) FILTER (WHERE s.average_unit_cost IS NULL)::int AS missing_cost_lines,
               COALESCE(SUM(s.line_total) FILTER (WHERE s.average_unit_cost IS NULL), 0)::numeric AS missing_cost_revenue,
               0::int AS returned_quantity
        FROM sales_lines s GROUP BY 1
      ), returned_lines AS (
        SELECT r.id AS return_id, r.received_at, o.placed_at, oi.line_total, oi.quantity AS purchased_quantity,
               ri.quantity AS returned_quantity, ri.restock,
               COALESCE(SUM(ri.quantity) OVER (
                 PARTITION BY ri.order_item_id ORDER BY r.received_at, r.created_at, r.id
                 ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
               ), 0)::int AS quantity_before,
               (SELECT SUM(receipt_item.unit_cost * receipt_item.quantity) / NULLIF(SUM(receipt_item.quantity), 0)
                FROM inventory_receipt_items receipt_item
                JOIN inventory_receipts receipt ON receipt.id = receipt_item.receipt_id
                WHERE UPPER(BTRIM(receipt_item.product_sku)) = UPPER(BTRIM(oi.product_sku))
                  AND receipt_item.unit_cost > 0 AND receipt.status::text = 'COMPLETED'
                  AND receipt.received_at <= o.placed_at) AS average_unit_cost
        FROM order_returns r
        JOIN order_return_items ri ON ri.return_id = r.id
        JOIN order_items oi ON oi.id = ri.order_item_id
        JOIN orders o ON o.id = oi.order_id
        WHERE r.status::text IN ('RECEIVED','CLOSED') AND r.received_at >= ${from} AND r.received_at <= ${to}
      ), return_buckets AS (
        SELECT DATE_TRUNC(${grain}, r.received_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS bucket,
               -SUM(FLOOR(r.line_total * (r.quantity_before + r.returned_quantity) / NULLIF(r.purchased_quantity, 0))
                    - FLOOR(r.line_total * r.quantity_before / NULLIF(r.purchased_quantity, 0)))::numeric AS revenue,
               -ROUND(SUM(CASE WHEN r.restock THEN COALESCE(r.average_unit_cost, 0) * r.returned_quantity ELSE 0 END))::numeric AS cost,
               0::int AS sold_quantity, 0::int AS missing_cost_lines, 0::numeric AS missing_cost_revenue,
               SUM(r.returned_quantity)::int AS returned_quantity
        FROM returned_lines r GROUP BY 1
      ), standalone_refund_buckets AS (
        SELECT DATE_TRUNC(${grain}, refund.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS bucket,
               -SUM(refund.amount)::numeric AS revenue, 0::numeric AS cost, 0::int AS sold_quantity,
               0::int AS missing_cost_lines, 0::numeric AS missing_cost_revenue, 0::int AS returned_quantity
        FROM payment_refunds refund
        WHERE refund.return_id IS NULL AND refund.created_at >= ${from} AND refund.created_at <= ${to}
        GROUP BY 1
      ), movements AS (
        SELECT * FROM sales_buckets UNION ALL SELECT * FROM return_buckets UNION ALL SELECT * FROM standalone_refund_buckets
      )
      SELECT TO_CHAR(bucket, 'YYYY-MM-DD') AS bucket,
             SUM(revenue)::numeric AS revenue,
             SUM(cost)::numeric AS cost,
             (SUM(revenue) - SUM(cost))::numeric AS profit,
             SUM(sold_quantity)::int AS "soldQuantity",
             SUM(missing_cost_lines)::int AS "missingCostLines",
             SUM(missing_cost_revenue)::numeric AS "missingCostRevenue",
             SUM(returned_quantity)::int AS "returnedQuantity"
      FROM movements GROUP BY bucket ORDER BY bucket ASC
    `;
    const timeline = rows.map((row) => ({
      bucket: row.bucket,
      revenue: Number(row.revenue) || 0,
      cost: Number(row.cost) || 0,
      profit: Number(row.profit) || 0,
      soldQuantity: Number(row.soldQuantity) || 0,
      missingCostLines: Number(row.missingCostLines) || 0,
      missingCostRevenue: Number(row.missingCostRevenue) || 0,
      returnedQuantity: Number(row.returnedQuantity) || 0,
    }));
    return {
      from, to, grain,
      revenue: timeline.reduce((sum, row) => sum + row.revenue, 0),
      cost: timeline.reduce((sum, row) => sum + row.cost, 0),
      profit: timeline.reduce((sum, row) => sum + row.profit, 0),
      soldQuantity: timeline.reduce((sum, row) => sum + row.soldQuantity, 0),
      missingCostLines: timeline.reduce((sum, row) => sum + row.missingCostLines, 0),
      missingCostRevenue: timeline.reduce((sum, row) => sum + row.missingCostRevenue, 0),
      returnedQuantity: timeline.reduce((sum, row) => sum + row.returnedQuantity, 0),
      costMethod: "Giá nhập bình quân từ các phiếu nhập hoàn tất trước ngày bán; hàng trả chỉ hoàn lại giá vốn nếu được nhập lại kho.",
      timeline,
    };
  }

  // Shared materialized period rows avoid repeating six order-item scans for the same report window.
  private async productSalesBreakdown(from: Date, to: Date) {
    const [row] = await this.prisma.$queryRaw<Array<{ categories: unknown; products: unknown; product_kind_sales: unknown; top_products_by_kind: unknown; jewelry_stone_sales: unknown; top_selling_product_stone: unknown }>>`
      WITH period_lines AS MATERIALIZED (
        SELECT i.order_id, i.product_id, i.product_name AS item_product, i.product_sku AS item_sku, i.quantity, i.line_total
        FROM order_items i
        JOIN orders o ON o.id = i.order_id
        WHERE o.placed_at >= ${from} AND o.placed_at <= ${to}
          AND o.status::text IN ('PROCESSING','SHIPPING','DELIVERED')
      ), product_metadata AS MATERIALIZED (
        SELECT p.id AS product_id, p.kind::text AS kind, p.name AS catalog_product, p.sku AS catalog_sku,
               COALESCE(c.name, 'Không phân loại') AS category,
               CASE WHEN p.kind::text = 'GEMSTONE' THEN COALESCE(gemstone.name, c.name, material.name, 'Chưa gắn loại đá')
                    ELSE COALESCE(material.name, stone_group.name, 'Chưa gắn loại đá') END AS stone,
               COALESCE(image.url, '') AS image
        FROM products p
        LEFT JOIN categories c ON c.id = p.category_id
        LEFT JOIN categories gemstone ON gemstone.id = p.gemstone_type_id
        LEFT JOIN material_options material ON material.id = p.material_option_id
        LEFT JOIN jewelry_stone_groups stone_group ON stone_group.id = p.jewelry_stone_group_id
        LEFT JOIN LATERAL (
          SELECT pi.url FROM product_images pi
          WHERE pi.product_id = p.id
          ORDER BY pi.is_primary DESC, pi.sort_order ASC
          LIMIT 1
        ) image ON TRUE
        WHERE EXISTS (SELECT 1 FROM period_lines line WHERE line.product_id = p.id)
      ), snapshot_sales AS MATERIALIZED (
        SELECT line.product_id, line.item_product, line.item_sku, COALESCE(meta.category, 'Không phân loại') AS category,
               COALESCE(meta.image, '') AS image, SUM(line.quantity)::int AS sold, COALESCE(SUM(line.line_total), 0)::numeric AS revenue
        FROM period_lines line
        LEFT JOIN product_metadata meta ON meta.product_id = line.product_id
        GROUP BY line.product_id, line.item_product, line.item_sku, meta.category, meta.image
      ), catalog_product_sales AS MATERIALIZED (
        SELECT meta.product_id, meta.kind, meta.catalog_product AS product, meta.catalog_sku AS sku, meta.image, meta.category, meta.stone,
               SUM(line.quantity)::int AS sold, COALESCE(SUM(line.line_total), 0)::numeric AS revenue, COUNT(DISTINCT line.order_id)::int AS orders
        FROM period_lines line
        JOIN product_metadata meta ON meta.product_id = line.product_id
        GROUP BY meta.product_id, meta.kind, meta.catalog_product, meta.catalog_sku, meta.image, meta.category, meta.stone
      ), category_breakdown AS (
        SELECT category AS name, SUM(revenue)::numeric AS revenue FROM snapshot_sales GROUP BY category
      ), kind_breakdown AS (
        SELECT meta.kind AS kind, COALESCE(SUM(line.quantity), 0)::int AS sold, COALESCE(SUM(line.line_total), 0)::numeric AS revenue,
               COUNT(DISTINCT line.order_id)::int AS orders
        FROM period_lines line JOIN product_metadata meta ON meta.product_id = line.product_id
        GROUP BY meta.kind
      ), ranked_products AS (
        SELECT sales.*, ROW_NUMBER() OVER (PARTITION BY kind ORDER BY sold DESC, revenue DESC, sku ASC)::int AS rank
        FROM catalog_product_sales sales WHERE kind IN ('JEWELRY','GEMSTONE')
      ), jewelry_stones AS (
        SELECT meta.stone AS name, COALESCE(SUM(line.quantity), 0)::int AS sold, COALESCE(SUM(line.line_total), 0)::numeric AS revenue,
               COUNT(DISTINCT line.order_id)::int AS orders, COUNT(DISTINCT line.product_id)::int AS products
        FROM period_lines line JOIN product_metadata meta ON meta.product_id = line.product_id WHERE meta.kind = 'JEWELRY'
        GROUP BY meta.stone ORDER BY sold DESC, revenue DESC, name ASC LIMIT 20
      )
      SELECT
        COALESCE((SELECT jsonb_agg(jsonb_build_object('name', c.name, 'revenue', c.revenue) ORDER BY c.revenue DESC) FROM category_breakdown c), '[]'::jsonb) AS categories,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('product', p.item_product, 'sku', p.item_sku, 'image', p.image, 'sold', p.sold, 'revenue', p.revenue, 'category', p.category) ORDER BY p.revenue DESC)
                  FROM (SELECT * FROM snapshot_sales ORDER BY revenue DESC LIMIT 20) p),'[]'::jsonb) AS products,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', k.kind, 'sold', k.sold, 'revenue', k.revenue, 'orders', k.orders) ORDER BY k.sold DESC, k.revenue DESC) FROM kind_breakdown k), '[]'::jsonb) AS product_kind_sales,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', p.kind, 'rank', p.rank, 'product', p.product, 'sku', p.sku, 'image', p.image, 'category', p.category, 'stone', p.stone, 'sold', p.sold, 'revenue', p.revenue, 'orders', p.orders) ORDER BY p.kind ASC, p.rank ASC)
                  FROM ranked_products p WHERE p.rank <= 10), '[]'::jsonb) AS top_products_by_kind,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('name', s.name, 'sold', s.sold, 'revenue', s.revenue, 'orders', s.orders, 'products', s.products) ORDER BY s.sold DESC, s.revenue DESC, s.name ASC) FROM jewelry_stones s), '[]'::jsonb) AS jewelry_stone_sales,
        (SELECT jsonb_build_object('kind', p.kind, 'product', p.product, 'sku', p.sku, 'category', p.category, 'stone', p.stone, 'sold', p.sold, 'revenue', p.revenue)
         FROM catalog_product_sales p ORDER BY p.sold DESC, p.revenue DESC, p.sku ASC LIMIT 1) AS top_selling_product_stone
    `;
    return {
      categories: row?.categories ?? [],
      products: row?.products ?? [],
      productKindSales: row?.product_kind_sales ?? [],
      topProductsByKind: row?.top_products_by_kind ?? [],
      jewelryStoneSales: row?.jewelry_stone_sales ?? [],
      topSellingProductStone: row?.top_selling_product_stone ?? null,
    };
  }

  // Shared payment/refund rows drive totals, daily revenue, and payment-method breakdowns.
  private async paymentRevenueBreakdown(from: Date, to: Date) {
    const [row] = await this.prisma.$queryRaw<Array<{ captured: unknown; refunded: unknown; timeline: unknown; payments: unknown }>>`
      WITH captured_lines AS MATERIALIZED (
        SELECT p.method::text AS method, p.amount, (p.paid_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day
        FROM payments p
        WHERE p.paid_at >= ${from} AND p.paid_at <= ${to}
          AND p.status::text IN ('PAID','PARTIALLY_REFUNDED','REFUNDED')
      ), refund_lines AS MATERIALIZED (
        SELECT p.method::text AS method, r.amount, (r.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day
        FROM payment_refunds r JOIN payments p ON p.id = r.payment_id
        WHERE r.created_at >= ${from} AND r.created_at <= ${to}
      ), captured_by_day AS (
        SELECT day, SUM(amount) AS amount FROM captured_lines GROUP BY day
      ), refunds_by_day AS (
        SELECT day, SUM(amount) AS amount FROM refund_lines GROUP BY day
      ), daily_orders AS (
        SELECT (o.placed_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS day, COUNT(*)::int AS count
        FROM orders o WHERE o.placed_at >= ${from} AND o.placed_at <= ${to} AND o.status::text <> 'CANCELLED' GROUP BY 1
      ), daily_revenue AS (
        SELECT COALESCE(c.day, r.day, d.day) AS day,
               (COALESCE(c.amount, 0) - COALESCE(r.amount, 0))::numeric AS revenue, COALESCE(d.count, 0)::int AS orders
        FROM captured_by_day c FULL OUTER JOIN refunds_by_day r ON r.day = c.day
        FULL OUTER JOIN daily_orders d ON d.day = COALESCE(c.day, r.day)
      ), captured_by_method AS (
        SELECT method, SUM(amount) AS amount FROM captured_lines GROUP BY method
      ), refunds_by_method AS (
        SELECT method, SUM(amount) AS amount FROM refund_lines GROUP BY method
      ), method_revenue AS (
        SELECT COALESCE(c.method, r.method) AS method,
               (COALESCE(c.amount, 0) - COALESCE(r.amount, 0))::numeric AS amount
        FROM captured_by_method c FULL OUTER JOIN refunds_by_method r ON r.method = c.method
      )
      SELECT
        COALESCE((SELECT SUM(amount) FROM captured_lines), 0)::numeric AS captured,
        COALESCE((SELECT SUM(amount) FROM refund_lines), 0)::numeric AS refunded,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('date', TO_CHAR(day, 'YYYY-MM-DD'), 'revenue', revenue, 'orders', orders) ORDER BY day) FROM daily_revenue), '[]'::jsonb) AS timeline,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('method', method, 'amount', amount) ORDER BY amount DESC) FROM method_revenue), '[]'::jsonb) AS payments
    `;
    return { captured: row?.captured ?? 0, refunded: row?.refunded ?? 0, timeline: row?.timeline ?? [], payments: row?.payments ?? [] };
  }

  async report(query: Record<string, string>) {
    const from = parseReportDate(query.from, new Date(Date.now() - 30 * 86400000), "start");
    const to = parseReportDate(query.to, new Date(), "end");
    const orderWhere = { placedAt: { gte: from, lte: to }, status: { not: "CANCELLED" as const } };
    const [orderStats, customerCount, newCustomers, productCount, productsSold, paymentBreakdown, returnedGoodsStats, codUnreconciledStats, codRemittanceStats, salesBreakdown, salesChannels, promotionPerformance, topOrders, buyerGroups, orderStatusGroups, lifetimeValue] = await Promise.all([
      this.prisma.order.aggregate({ where: orderWhere, _sum: { totalAmount: true }, _count: { _all: true } }),
      this.prisma.customer.count({ where: { createdAt: { lte: to } } }),
      this.prisma.customer.count({ where: { authSubjectId: { not: null }, createdAt: { gte: from, lte: to } } }),
      this.prisma.product.count({ where: { status: { not: "ARCHIVED" } } }),
      this.prisma.$queryRaw<Array<{ count: number }>>`
        SELECT COALESCE(SUM(i.quantity), 0)::int AS count
        FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE o.placed_at >= ${from} AND o.placed_at <= ${to} AND o.status::text IN ('PROCESSING','SHIPPING','DELIVERED')
      `,
      this.paymentRevenueBreakdown(from, to),
      this.prisma.$queryRaw<Array<{ returned: unknown }>>`
        WITH returned_lines AS (
          SELECT r.id AS return_id, r.received_at, ri.order_item_id, oi.line_total, oi.quantity AS purchased_quantity,
                 ri.quantity AS returned_quantity,
                 COALESCE(SUM(ri.quantity) OVER (
                   PARTITION BY ri.order_item_id
                   ORDER BY r.received_at, r.created_at, r.id
                   ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
                 ), 0)::int AS quantity_before
          FROM order_returns r
          JOIN order_return_items ri ON ri.return_id = r.id
          JOIN order_items oi ON oi.id = ri.order_item_id
          WHERE r.status::text IN ('RECEIVED','CLOSED') AND r.received_at <= ${to}
        )
        SELECT COALESCE(SUM(
          FLOOR(line_total * (quantity_before + returned_quantity) / NULLIF(purchased_quantity, 0))
          - FLOOR(line_total * quantity_before / NULLIF(purchased_quantity, 0))
        ), 0)::numeric AS returned
        FROM returned_lines
        WHERE received_at >= ${from} AND received_at <= ${to}
      `,
      // Delivered COD without a non-reversed statement is unverified carrier
      // collection, not recognized cash.
      this.prisma.$queryRaw<Array<{ amount: unknown }>>`
        SELECT COALESCE(SUM(GREATEST(COALESCE(o.carrier_cod_amount, o.total_amount), 0)), 0)::numeric AS amount
        FROM orders o
        WHERE o.placed_at <= ${to}
          AND (o.status::text = 'DELIVERED' OR o.carrier_shipment_status = 'DELIVERED')
          AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.method::text = 'COD')
          AND NOT EXISTS (
            SELECT 1 FROM cod_reconciliation_items i
            JOIN cod_reconciliation_batches b ON b.id = i.batch_id
            WHERE i.order_id = o.id AND b.status::text <> 'REVERSED'
          )
      `,
      // A null remittance on a historical batch is unknown, never inferred as
      // zero or reconstructed from delivery status.
      this.prisma.$queryRaw<Array<{ outstanding: unknown; unverifiedLines: number }>>`
        SELECT COALESCE(SUM((i.received_amount - i.carrier_fee) - i.remitted_amount), 0)::numeric AS outstanding,
               COUNT(*) FILTER (WHERE i.remitted_amount IS NULL)::int AS "unverifiedLines"
        FROM cod_reconciliation_items i
        JOIN cod_reconciliation_batches b ON b.id = i.batch_id
        WHERE b.statement_date <= ${to}::date AND b.status::text <> 'REVERSED'
      `,
      this.productSalesBreakdown(from, to),
      this.prisma.$queryRaw<Array<{ channel: string; revenue: number; orders: number }>>`
        WITH captured AS (
          SELECT o.sales_channel AS channel,
                 SUM(p.amount) AS amount
          FROM payments p JOIN orders o ON o.id = p.order_id
          WHERE p.paid_at >= ${from} AND p.paid_at <= ${to} AND p.status::text IN ('PAID','PARTIALLY_REFUNDED','REFUNDED')
          GROUP BY 1
        ), refunded AS (
          SELECT o.sales_channel AS channel,
                 SUM(r.amount) AS amount
          FROM payment_refunds r JOIN payments p ON p.id = r.payment_id JOIN orders o ON o.id = p.order_id
          WHERE r.created_at >= ${from} AND r.created_at <= ${to} GROUP BY 1
        ), counts AS (
          SELECT o.sales_channel AS channel,
                 COUNT(*)::int AS orders
          FROM orders o WHERE o.placed_at >= ${from} AND o.placed_at <= ${to} AND o.status::text <> 'CANCELLED'
          GROUP BY 1
        )
        SELECT COALESCE(c.channel, r.channel, n.channel) AS channel,
               (COALESCE(c.amount, 0) - COALESCE(r.amount, 0))::numeric AS revenue,
               COALESCE(n.orders, 0)::int AS orders
        FROM captured c FULL OUTER JOIN refunded r ON r.channel = c.channel
        FULL OUTER JOIN counts n ON n.channel = COALESCE(c.channel, r.channel)
        ORDER BY revenue DESC
      `,
      this.prisma.$queryRaw<Array<{ name: string; code: string | null; orders: number; discount: number }>>`
        SELECT p.name, p.code, COUNT(*)::int AS orders,
               COALESCE(SUM(u.discount_amount), 0)::numeric AS discount
        FROM promotion_usages u
        JOIN promotions p ON p.id = u.promotion_id
        JOIN orders o ON o.id = u.order_id
        WHERE o.placed_at >= ${from} AND o.placed_at <= ${to} AND o.status::text IN ('PROCESSING','SHIPPING','DELIVERED')
        GROUP BY p.id, p.name, p.code
        ORDER BY orders DESC, discount DESC
      `,
      this.prisma.$queryRaw<Array<{ code: string; customer: string; total: number; placedAt: Date }>>`
        SELECT o.code, o.customer_name AS customer,
               o.total_amount::numeric AS total, o.placed_at AS "placedAt"
        FROM orders o
        WHERE o.placed_at >= ${from} AND o.placed_at <= ${to} AND o.status::text IN ('PROCESSING','SHIPPING','DELIVERED')
        ORDER BY o.total_amount DESC, o.placed_at DESC
        LIMIT 5
      `,
      this.prisma.$queryRaw<Array<{ firstTime: bigint; returning: bigint }>>`
        WITH eligible_orders AS (
          SELECT o.placed_at,
                 COALESCE(o.customer_id::text,
                   NULLIF(LOWER(BTRIM(o.customer_email)), ''),
                   NULLIF(REGEXP_REPLACE(COALESCE(o.customer_phone, ''), '[^0-9]', '', 'g'), '')) AS buyer_key
          FROM orders o
          WHERE o.placed_at <= ${to} AND o.status::text IN ('PROCESSING','SHIPPING','DELIVERED')
        ), identified_buyers AS (
          SELECT buyer_key, MIN(placed_at) AS first_purchase_at,
                 BOOL_OR(placed_at >= ${from} AND placed_at <= ${to}) AS purchased_in_period
          FROM eligible_orders WHERE buyer_key IS NOT NULL GROUP BY buyer_key
        )
        SELECT COUNT(*) FILTER (WHERE purchased_in_period AND first_purchase_at >= ${from})::bigint AS "firstTime",
               COUNT(*) FILTER (WHERE purchased_in_period AND first_purchase_at < ${from})::bigint AS returning
        FROM identified_buyers
      `,
      this.prisma.order.groupBy({ by: ["status"], where: { placedAt: { gte: from, lte: to } }, _count: { _all: true } }),
      this.prisma.$queryRaw<Array<{ buyerCount: bigint; averageLifetimeOrderValue: unknown; averageOrdersPerBuyer: unknown }>>`
        WITH buyer_orders AS (
          SELECT COALESCE(o.customer_id::text,
                   NULLIF(LOWER(BTRIM(o.customer_email)), ''),
                   NULLIF(REGEXP_REPLACE(COALESCE(o.customer_phone, ''), '[^0-9]', '', 'g'), '')) AS buyer_key,
                 SUM(o.total_amount)::numeric AS lifetime_order_value,
                 COUNT(*)::numeric AS order_count
          FROM orders o
          WHERE o.placed_at <= ${to} AND o.status::text IN ('PROCESSING','SHIPPING','DELIVERED')
          GROUP BY 1 HAVING COALESCE(o.customer_id::text,
                   NULLIF(LOWER(BTRIM(o.customer_email)), ''),
                   NULLIF(REGEXP_REPLACE(COALESCE(o.customer_phone, ''), '[^0-9]', '', 'g'), '')) IS NOT NULL
        )
        SELECT COUNT(*)::bigint AS "buyerCount",
               ROUND(AVG(lifetime_order_value))::numeric AS "averageLifetimeOrderValue",
               AVG(order_count)::numeric AS "averageOrdersPerBuyer"
        FROM buyer_orders
      `,
    ]);
    const grossOrderValue = Number(orderStats._sum.totalAmount) || 0;
    const capturedPayments = Number(paymentBreakdown.captured) || 0;
    const refundAmount = Number(paymentBreakdown.refunded) || 0;
    const revenue = capturedPayments - refundAmount;
    const orderCount = orderStats._count._all;
    const toAdminMoney = <T extends Record<string, any>>(rows: T[], keys: (keyof T)[]) => rows.map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, keys.includes(key as keyof T) && value != null ? Number(value) : value])) as T);
    const salesRows = (value: unknown) => Array.isArray(value) ? value as any[] : [];
    return {
      from, to, revenue, capturedPayments, refundAmount, grossOrderValue, orderCount, customerCount, newCustomers, productCount,
      returnedGoodsValue: Number(returnedGoodsStats[0]?.returned) || 0,
      buyerCounts: { firstTime: Number(buyerGroups[0]?.firstTime || 0), returning: Number(buyerGroups[0]?.returning || 0) },
      lifetimeCustomerValue: {
        buyers: Number(lifetimeValue[0]?.buyerCount || 0),
        averageOrderValue: Number(lifetimeValue[0]?.averageLifetimeOrderValue || 0),
        averageOrders: Number(lifetimeValue[0]?.averageOrdersPerBuyer || 0),
      },
      orderStatuses: orderStatusGroups.map((group) => ({ status: group.status, count: group._count._all })),
      codUnreconciled: Number(codUnreconciledStats[0]?.amount) || 0,
      codRemittanceOutstanding: Number(codRemittanceStats[0]?.outstanding) || 0,
      codUnverifiedRemittanceLines: Number(codRemittanceStats[0]?.unverifiedLines) || 0,
      productsSold: Number(productsSold[0]?.count) || 0,
      averageOrderValue: orderCount ? Math.round(grossOrderValue / orderCount) : 0,
      timeline: toAdminMoney(salesRows(paymentBreakdown.timeline), ["revenue"]),
      categories: toAdminMoney(salesRows(salesBreakdown.categories), ["revenue"]),
      products: toAdminMoney(salesRows(salesBreakdown.products), ["revenue"]),
      productKindSales: toAdminMoney(salesRows(salesBreakdown.productKindSales), ["revenue"]),
      topProductsByKind: toAdminMoney(salesRows(salesBreakdown.topProductsByKind), ["revenue"]),
      jewelryStoneSales: toAdminMoney(salesRows(salesBreakdown.jewelryStoneSales), ["revenue"]),
      topSellingProductStone: toAdminMoney(salesBreakdown.topSellingProductStone && typeof salesBreakdown.topSellingProductStone === "object" ? [salesBreakdown.topSellingProductStone as Record<string, any>] : [], ["revenue"])[0] || null,
      payments: toAdminMoney(salesRows(paymentBreakdown.payments), ["amount"]),
      salesChannels: toAdminMoney(salesChannels as any[], ["revenue"]),
      promotionPerformance: toAdminMoney(promotionPerformance as any[], ["discount"]),
      topOrders: toAdminMoney(topOrders as any[], ["total"]),
    };
  }

  async customerDetailReport(query: Record<string, string>) {
    const from = parseReportDate(query.from, new Date(Date.now() - 30 * 86400000), "start");
    const to = parseReportDate(query.to, new Date(), "end");
    const page = Math.max(1, Math.min(100_000, Math.floor(Number(query.page) || 1)));
    const pageSize = Math.max(10, Math.min(100, Math.floor(Number(query.pageSize) || 25)));
    const search = String(query.search || "").trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
    const offset = (page - 1) * pageSize;
    const [result] = await this.prisma.$queryRaw<Array<{ segments: unknown; anonymous: unknown; customers: unknown; customerTotal: number }>>`
      WITH registered_phone_keys AS (
        SELECT DISTINCT CASE
                 WHEN REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') ~ '^0084[0-9]{9}$' THEN '0' || SUBSTRING(REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') FROM 5)
                 WHEN REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') ~ '^84[0-9]{9}$' THEN '0' || SUBSTRING(REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') FROM 3)
                 ELSE NULLIF(REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g'), '')
               END AS phone_key
        FROM customers c
        WHERE c.auth_subject_id IS NOT NULL
      ), registered_email_keys AS (
        SELECT DISTINCT NULLIF(LOWER(BTRIM(COALESCE(c.email, ''))), '') AS email_key
        FROM customers c
        WHERE c.auth_subject_id IS NOT NULL AND NULLIF(LOWER(BTRIM(COALESCE(c.email, ''))), '') IS NOT NULL
      ), normalized_orders AS (
        SELECT o.id, o.code, o.customer_id, o.customer_name, o.customer_email, o.customer_phone,
               o.sales_channel_buyer_ref, o.buyer_type_at_checkout,
               CASE WHEN o.sales_channel IN ('STORE', 'DIRECT') THEN 'DIRECT'
                    WHEN o.sales_channel IN ('ONLINE', 'WEB') THEN 'WEBSITE'
                    ELSE COALESCE(NULLIF(UPPER(BTRIM(o.sales_channel)), ''), 'WEBSITE') END AS sales_channel,
               COALESCE(NULLIF(o.customer_phone, ''), c.phone, '') AS contact_phone,
               COALESCE(NULLIF(LOWER(BTRIM(o.customer_email)), ''), NULLIF(LOWER(BTRIM(c.email)), '')) AS contact_email,
               CASE
                 WHEN REGEXP_REPLACE(COALESCE(NULLIF(o.customer_phone, ''), c.phone, ''), '[^0-9]', '', 'g') ~ '^0084[0-9]{9}$' THEN '0' || SUBSTRING(REGEXP_REPLACE(COALESCE(NULLIF(o.customer_phone, ''), c.phone, ''), '[^0-9]', '', 'g') FROM 5)
                 WHEN REGEXP_REPLACE(COALESCE(NULLIF(o.customer_phone, ''), c.phone, ''), '[^0-9]', '', 'g') ~ '^84[0-9]{9}$' THEN '0' || SUBSTRING(REGEXP_REPLACE(COALESCE(NULLIF(o.customer_phone, ''), c.phone, ''), '[^0-9]', '', 'g') FROM 3)
                 ELSE NULLIF(REGEXP_REPLACE(COALESCE(NULLIF(o.customer_phone, ''), c.phone, ''), '[^0-9]', '', 'g'), '')
               END AS phone_key,
               NULLIF(LOWER(BTRIM(COALESCE(NULLIF(o.customer_email, ''), c.email, ''))), '') AS email_key,
               (c.auth_subject_id IS NOT NULL OR phone_account.phone_key IS NOT NULL OR email_account.email_key IS NOT NULL) AS has_web_account,
               CASE
                 WHEN o.buyer_type_at_checkout IN ('MEMBER', 'GUEST', 'UNKNOWN') THEN o.buyer_type_at_checkout
                 WHEN c.auth_subject_id IS NOT NULL OR phone_account.phone_key IS NOT NULL OR email_account.email_key IS NOT NULL THEN 'MEMBER'
                 WHEN NULLIF(COALESCE(NULLIF(o.customer_phone, ''), c.phone, ''), '') IS NOT NULL
                   OR NULLIF(LOWER(BTRIM(COALESCE(NULLIF(o.customer_email, ''), c.email, ''))), '') IS NOT NULL
                   OR NULLIF(o.sales_channel_buyer_ref, '') IS NOT NULL THEN 'GUEST'
                 ELSE 'UNKNOWN'
               END AS buyer_type,
               (o.buyer_type_at_checkout IS NULL) AS inferred_buyer_type
        FROM orders o
        LEFT JOIN customers c ON c.id = o.customer_id
        LEFT JOIN LATERAL (
          SELECT REGEXP_REPLACE(COALESCE(NULLIF(o.customer_phone, ''), c.phone, ''), '[^0-9]', '', 'g') AS digits
        ) phone ON TRUE
        LEFT JOIN registered_phone_keys phone_account ON phone_account.phone_key = CASE
          WHEN phone.digits ~ '^0084[0-9]{9}$' THEN '0' || SUBSTRING(phone.digits FROM 5)
          WHEN phone.digits ~ '^84[0-9]{9}$' THEN '0' || SUBSTRING(phone.digits FROM 3)
          ELSE NULLIF(phone.digits, '')
        END
        LEFT JOIN registered_email_keys email_account ON email_account.email_key = NULLIF(LOWER(BTRIM(COALESCE(NULLIF(o.customer_email, ''), c.email, ''))), '')
      ), payment_by_order AS (
        SELECT p.order_id,
               MIN(p.paid_at) AS first_paid_at,
               COALESCE(SUM(p.amount) FILTER (WHERE p.paid_at >= ${from} AND p.paid_at <= ${to}), 0)::numeric AS captured_period,
               COALESCE(SUM(p.amount), 0)::numeric AS captured_lifetime
        FROM payments p
        WHERE p.paid_at IS NOT NULL AND p.paid_at <= ${to}
          AND p.status::text IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
        GROUP BY p.order_id
      ), refund_by_order AS (
        SELECT p.order_id,
               COALESCE(SUM(r.amount) FILTER (WHERE r.created_at >= ${from} AND r.created_at <= ${to}), 0)::numeric AS refunded_period,
               COALESCE(SUM(r.amount), 0)::numeric AS refunded_lifetime
        FROM payment_refunds r
        JOIN payments p ON p.id = r.payment_id
        WHERE r.created_at <= ${to} AND p.status::text IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
        GROUP BY p.order_id
      ), paid_orders AS (
        SELECT n.id AS order_id, n.sales_channel, n.customer_name, n.contact_phone, n.contact_email,
               n.phone_key, n.email_key, n.customer_id, n.sales_channel_buyer_ref,
               n.has_web_account, n.buyer_type, n.inferred_buyer_type,
               p.first_paid_at, p.captured_period, p.captured_lifetime,
               COALESCE(r.refunded_period, 0)::numeric AS refunded_period,
               COALESCE(r.refunded_lifetime, 0)::numeric AS refunded_lifetime,
               COALESCE(n.phone_key, n.email_key,
                 CASE WHEN n.customer_id IS NOT NULL THEN 'CUSTOMER:' || n.customer_id::text END,
                 CASE WHEN n.sales_channel_buyer_ref IS NOT NULL AND BTRIM(n.sales_channel_buyer_ref) <> ''
                   THEN 'PLATFORM:' || n.sales_channel || ':' || BTRIM(n.sales_channel_buyer_ref) END) AS buyer_key
        FROM normalized_orders n
        JOIN payment_by_order p ON p.order_id = n.id
        LEFT JOIN refund_by_order r ON r.order_id = n.id
      ), buyer_first_purchase AS (
        SELECT buyer_key, MIN(first_paid_at) AS first_purchase_at
        FROM paid_orders WHERE buyer_key IS NOT NULL GROUP BY buyer_key
      ), buyer_channel_first AS (
        SELECT buyer_key, sales_channel,
               (ARRAY_AGG(buyer_type ORDER BY first_paid_at))[1] AS first_channel_buyer_type,
               BOOL_OR(has_web_account) AS has_web_account,
               BOOL_OR(inferred_buyer_type) AS inferred_buyer_type
        FROM paid_orders WHERE buyer_key IS NOT NULL
        GROUP BY buyer_key, sales_channel
      ), buyer_channel_activity AS (
        SELECT buyer_key, sales_channel,
               COUNT(*) FILTER (WHERE captured_period > 0)::int AS order_count,
               COALESCE(SUM(captured_period), 0)::double precision AS captured,
               COALESCE(SUM(refunded_period), 0)::double precision AS refunded,
               COALESCE(SUM(captured_period - refunded_period), 0)::double precision AS net_spend
        FROM paid_orders WHERE buyer_key IS NOT NULL
        GROUP BY buyer_key, sales_channel
        HAVING SUM(captured_period) > 0 OR SUM(refunded_period) > 0
      ), buyer_channel AS (
        SELECT a.*, f.first_channel_buyer_type, f.has_web_account, f.inferred_buyer_type,
               b.first_purchase_at,
               CASE WHEN b.first_purchase_at >= ${from} THEN 'NEW' ELSE 'RETURNING' END AS cohort,
               CASE
                 WHEN a.sales_channel = 'WEBSITE' AND b.first_purchase_at >= ${from} THEN COALESCE(f.first_channel_buyer_type, 'UNKNOWN')
                 WHEN a.sales_channel = 'DIRECT' AND b.first_purchase_at < ${from} THEN CASE WHEN f.has_web_account THEN 'MEMBER' ELSE 'GUEST' END
                 ELSE 'ALL'
               END AS detail_type
        FROM buyer_channel_activity a
        JOIN buyer_channel_first f USING (buyer_key, sales_channel)
        JOIN buyer_first_purchase b USING (buyer_key)
      ), segment_rows AS (
        SELECT sales_channel AS channel, cohort, detail_type AS "detailType",
               COUNT(*)::int AS customers,
               SUM(order_count)::int AS orders,
               SUM(captured)::double precision AS captured,
               SUM(refunded)::double precision AS refunded,
               SUM(net_spend)::double precision AS net_spend,
               COUNT(*) FILTER (WHERE inferred_buyer_type)::int AS inferred_customers
        FROM buyer_channel
        GROUP BY sales_channel, cohort, detail_type
      ), anonymous_rows AS (
        SELECT sales_channel AS channel,
               COUNT(*) FILTER (WHERE captured_period > 0)::int AS orders,
               COALESCE(SUM(captured_period), 0)::double precision AS captured,
               COALESCE(SUM(refunded_period), 0)::double precision AS refunded,
               COALESCE(SUM(captured_period - refunded_period), 0)::double precision AS net_spend
        FROM paid_orders WHERE buyer_key IS NULL
        GROUP BY sales_channel
        HAVING SUM(captured_period) > 0 OR SUM(refunded_period) > 0
      ), customer_lifetime AS (
        SELECT buyer_key, COALESCE(SUM(captured_lifetime - refunded_lifetime), 0)::double precision AS lifetime_spend
        FROM paid_orders WHERE buyer_key IS NOT NULL GROUP BY buyer_key
      ), buyer_identity AS (
        SELECT buyer_key,
               (ARRAY_AGG(NULLIF(BTRIM(customer_name), '') ORDER BY first_paid_at))[1] AS name,
               (ARRAY_AGG(NULLIF(BTRIM(contact_phone), '') ORDER BY first_paid_at))[1] AS phone,
               (ARRAY_AGG(NULLIF(BTRIM(contact_email), '') ORDER BY first_paid_at))[1] AS email
        FROM paid_orders WHERE buyer_key IS NOT NULL GROUP BY buyer_key
      ), customer_totals AS (
        SELECT b.buyer_key, i.name, i.phone, i.email,
               STRING_AGG(DISTINCT b.sales_channel, ', ' ORDER BY b.sales_channel) AS channels,
               BOOL_OR(b.has_web_account) AS has_web_account,
               MIN(b.first_purchase_at) AS first_purchase_at,
               CASE WHEN MIN(b.first_purchase_at) >= ${from} THEN 'NEW' ELSE 'RETURNING' END AS cohort,
               SUM(b.order_count)::int AS orders,
               SUM(b.captured)::double precision AS captured,
               SUM(b.refunded)::double precision AS refunded,
               SUM(b.net_spend)::double precision AS net_spend,
               MAX(l.lifetime_spend)::double precision AS lifetime_spend
        FROM buyer_channel b
        JOIN buyer_identity i USING (buyer_key)
        JOIN customer_lifetime l USING (buyer_key)
        GROUP BY b.buyer_key, i.name, i.phone, i.email
      ), filtered_customers AS (
        SELECT * FROM customer_totals
        WHERE ${search} = '' OR name ILIKE '%' || ${search} || '%' OR phone ILIKE '%' || ${search} || '%'
          OR email ILIKE '%' || ${search} || '%' OR channels ILIKE '%' || ${search} || '%'
      ), customer_page AS (
        SELECT * FROM filtered_customers
        ORDER BY net_spend DESC, name ASC NULLS LAST
        LIMIT ${pageSize} OFFSET ${offset}
      )
      SELECT
        COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
          'channel', channel, 'cohort', cohort, 'detailType', "detailType",
          'customers', customers, 'orders', orders, 'captured', captured, 'refunded', refunded,
          'netSpend', net_spend, 'inferredCustomers', inferred_customers
        ) ORDER BY channel, cohort, "detailType") FROM segment_rows), '[]'::jsonb) AS segments,
        COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
          'channel', channel, 'orders', orders, 'captured', captured, 'refunded', refunded, 'netSpend', net_spend
        ) ORDER BY channel) FROM anonymous_rows), '[]'::jsonb) AS anonymous,
        COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
          'name', name, 'phone', phone, 'email', email, 'channels', channels,
          'hasWebAccount', has_web_account, 'firstPurchaseAt', first_purchase_at, 'cohort', cohort,
          'orders', orders, 'captured', captured, 'refunded', refunded, 'netSpend', net_spend,
          'lifetimeSpend', lifetime_spend
        ) ORDER BY net_spend DESC, name ASC NULLS LAST) FROM customer_page), '[]'::jsonb) AS customers,
        (SELECT COUNT(*)::int FROM filtered_customers) AS "customerTotal"
    `;
    const asArray = (value: unknown): Array<Record<string, any>> => {
      if (Array.isArray(value)) return value as Array<Record<string, any>>;
      if (typeof value === "string") {
        try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : []; } catch { return []; }
      }
      return [];
    };
    const customers = asArray(result?.customers).map((row) => {
      const phone = typeof row.phone === "string" ? row.phone : "";
      const email = typeof row.email === "string" ? row.email : "";
      const digits = phone.replace(/\D/g, "");
      const maskedPhone = digits.length >= 6 ? `${digits.slice(0, 3)}••••${digits.slice(-2)}` : phone;
      const at = email.lastIndexOf("@");
      const maskedEmail = at > 1 ? `${email[0]}•••${email.slice(at)}` : email;
      return {
        ...row,
        contact: maskedPhone || maskedEmail || "Không có thông tin liên hệ",
        phone: undefined,
        email: undefined,
        orders: Number(row.orders) || 0,
        captured: Number(row.captured) || 0,
        refunded: Number(row.refunded) || 0,
        netSpend: Number(row.netSpend) || 0,
        lifetimeSpend: Number(row.lifetimeSpend) || 0,
      };
    });
    const segments = asArray(result?.segments).map((row) => ({
      ...row,
      customers: Number(row.customers) || 0,
      orders: Number(row.orders) || 0,
      captured: Number(row.captured) || 0,
      refunded: Number(row.refunded) || 0,
      netSpend: Number(row.netSpend) || 0,
      inferredCustomers: Number(row.inferredCustomers) || 0,
      averageSpend: Number(row.customers) ? Math.round(Number(row.netSpend) / Number(row.customers)) : 0,
    }));
    const anonymous = asArray(result?.anonymous).map((row) => ({
      ...row,
      orders: Number(row.orders) || 0,
      captured: Number(row.captured) || 0,
      refunded: Number(row.refunded) || 0,
      netSpend: Number(row.netSpend) || 0,
    }));
    return { from, to, page, pageSize, customerTotal: Number(result?.customerTotal) || 0, segments, anonymous, customers };
  }}
