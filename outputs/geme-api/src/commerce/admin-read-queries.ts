import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import type { PrismaService } from "../prisma/prisma.service.js";
import { adminPageResult, parseAdminPage, vietnamDayRange } from "./admin-pagination.js";
import { selectAdminProductList, selectAdminProductSummary } from "./product-read-queries.js";
import { selectAdminOrder } from "./order-management.service.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const customerListSelect = {
  id: true, code: true, name: true, email: true, phone: true, status: true,
  segment: true, avatarUrl: true, defaultAddress: true, note: true, createdAt: true,
  _count: { select: { orders: true, reviews: true } },
} satisfies Prisma.CustomerSelect;

export function normalizeAdminPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  return /^84\d{9}$/.test(digits) ? "0" + digits.slice(2) : digits;
}

export class AdminReadQueries {
  constructor(private readonly db: PrismaService) {}

  async promotions(query: Record<string, string>) {
    const { page, pageSize, skip, take, search } = parseAdminPage(query);
    const where: Prisma.PromotionWhereInput = {};
    const types = ["PERCENTAGE", "FIXED_AMOUNT", "FREE_SHIPPING", "GIFT", "POINTS"];
    const statuses = ["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "ENDED"];
    if (query.type && !types.includes(query.type)) throw new BadRequestException("Loại khuyến mãi không hợp lệ.");
    if (query.status && !statuses.includes(query.status)) throw new BadRequestException("Trạng thái khuyến mãi không hợp lệ.");
    if (query.type) where.type = query.type as Prisma.PromotionWhereInput["type"];
    if (query.status) where.status = query.status === "PAUSED" ? { in: ["PAUSED", "DRAFT"] } : query.status as Prisma.PromotionWhereInput["status"];
    if (search) where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { code: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
    ];
    const [rows, total, stats] = await Promise.all([
      this.db.promotion.findMany({ where, skip, take, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: { targets: { include: { category: true, product: true } }, _count: { select: { usages: true } } } }),
      this.db.promotion.count({ where }),
      this.db.promotion.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    const counts = Object.fromEntries(stats.map(row => [row.status, row._count._all]));
    return { ...adminPageResult(rows, total, page, pageSize), stats: {
      total: stats.reduce((sum, row) => sum + row._count._all, 0), live: counts.ACTIVE || 0,
      upcoming: counts.SCHEDULED || 0, ended: counts.ENDED || 0,
    } };
  }

  async customers(query: Record<string, string>) {
    const { page, pageSize, skip, take, search } = parseAdminPage(query);
    const where: Prisma.CustomerWhereInput = {};
    if (query.status && !["ACTIVE", "INACTIVE"].includes(query.status)) throw new BadRequestException("Trạng thái khách hàng không hợp lệ.");
    if (query.status) where.status = query.status as "ACTIVE" | "INACTIVE";
    if (query.segment) where.segment = query.segment.slice(0, 40);
    if (search) {
      const phone = /^[+\d\s().-]+$/.test(search) ? normalizeAdminPhone(search) : "";
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
        { code: { contains: search, mode: "insensitive" } },
        ...(phone ? [{ phone: { contains: phone } }] : []),
        ...(uuid.test(search) ? [{ id: search }] : []),
      ];
    }
    const [rows, total, active, inactive, newCustomers, returningRows] = await Promise.all([
      this.db.customer.findMany({ where, select: customerListSelect, skip, take, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }),
      this.db.customer.count({ where }),
      this.db.customer.count({ where: { status: "ACTIVE" } }),
      this.db.customer.count({ where: { status: "INACTIVE" } }),
      this.db.customer.count({ where: { segment: { in: ["Khách mới", "Mới"] } } }),
      this.db.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*)::bigint AS count FROM (
          SELECT customer_id FROM orders WHERE customer_id IS NOT NULL AND status::text <> 'CANCELLED'
          GROUP BY customer_id HAVING COUNT(*) > 1
        ) returning_customers
      `,
    ]);
    const ids = rows.map(row => row.id);
    const amounts = ids.length ? await this.db.$queryRaw<Array<{ id: string; net: unknown }>>`
      WITH captured AS (
        SELECT o.customer_id, SUM(p.amount) AS amount
        FROM orders o JOIN payments p ON p.order_id = o.id
        WHERE o.customer_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
          AND o.status::text <> 'CANCELLED' AND p.paid_at IS NOT NULL
          AND p.status::text IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
        GROUP BY o.customer_id
      ), refunded AS (
        SELECT o.customer_id, SUM(r.amount) AS amount
        FROM orders o JOIN payments p ON p.order_id = o.id JOIN payment_refunds r ON r.payment_id = p.id
        WHERE o.customer_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
          AND o.status::text <> 'CANCELLED' AND p.paid_at IS NOT NULL
          AND p.status::text IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
        GROUP BY o.customer_id
      )
      SELECT c.customer_id::text AS id, c.amount - COALESCE(r.amount, 0) AS net
      FROM captured c LEFT JOIN refunded r ON r.customer_id = c.customer_id
    ` : [];
    const net = new Map(amounts.map(row => [row.id, Number(row.net)]));
    return { ...adminPageResult(rows.map(row => ({ ...row, netCaptured: net.get(row.id) ?? 0 })), total, page, pageSize),
      stats: { total: active + inactive, inactive, newCustomers, returning: Number(returningRows[0]?.count || 0) } };
  }

  async customer(id: string) {
    if (!uuid.test(id)) throw new BadRequestException("Mã khách hàng không hợp lệ.");
    const row = await this.db.customer.findUnique({ where: { id }, select: customerListSelect });
    if (!row) throw new NotFoundException("Không tìm thấy khách hàng.");
    const page = await this.customers({ search: id, pageSize: "1" });
    return { ...row, netCaptured: page.items.find(item => item.id === id)?.netCaptured ?? 0 };
  }

  async order(id: string) {
    if (!uuid.test(id)) throw new BadRequestException("Mã đơn hàng không hợp lệ.");
    const row = await this.db.order.findUnique({ where: { id }, select: selectAdminOrder });
    if (!row) throw new NotFoundException("Không tìm thấy đơn hàng.");
    return row;
  }

  async orders(query: Record<string, string>, exportDetails = false) {
    const { page, pageSize, skip, take, search } = parseAdminPage(query);
    const where: Prisma.OrderWhereInput = {};
    if (query.customerId) {
      if (!uuid.test(query.customerId)) throw new BadRequestException("Mã khách hàng không hợp lệ.");
      where.customerId = query.customerId;
    }
    if (query.status) {
      if (!["PENDING_PAYMENT","PENDING_CONFIRMATION","PROCESSING","SHIPPING","DELIVERED","CANCELLED"].includes(query.status))
        throw new BadRequestException("Trạng thái đơn không hợp lệ.");
      where.status = query.status as Prisma.OrderWhereInput["status"];
    }
    if (query.salesChannel) where.salesChannel = query.salesChannel.slice(0, 40);
    if (query.shipping) where.shippingMethod = query.shipping.slice(0, 120);
    if (query.paymentMethod) {
      if (!["COD", "BANK_TRANSFER", "MOMO", "CREDIT_CARD", "OTHER"].includes(query.paymentMethod))
        throw new BadRequestException("Phương thức thanh toán không hợp lệ.");
      where.payments = { some: { method: query.paymentMethod as Prisma.PaymentWhereInput["method"] } };
    }
    if (query.payment) {
      const allowed = ["PAID", "PARTIALLY_PAID", "PARTIALLY_REFUNDED", "REFUNDED", "PENDING", "FAILED"];
      if (!allowed.includes(query.payment)) throw new BadRequestException("Trạng thái thanh toán không hợp lệ.");
      // Match the existing order mapper: captured payments less recorded refunds.
      const ids = await this.db.$queryRaw<Array<{ id: string }>>`
        WITH refunds AS (
          SELECT payment_id, SUM(amount) AS amount FROM payment_refunds GROUP BY payment_id
        ), totals AS (
          SELECT p.order_id,
            COALESCE(SUM(p.amount) FILTER (WHERE p.status::text IN ('PAID','PARTIALLY_REFUNDED','REFUNDED')), 0) AS captured,
            COALESCE(SUM(r.amount), 0) AS refunded,
            BOOL_OR(p.status::text = 'FAILED') AS failed,
            BOOL_OR(p.status::text = 'PENDING') AS pending
          FROM payments p LEFT JOIN refunds r ON r.payment_id = p.id GROUP BY p.order_id
        )
        SELECT o.id::text AS id FROM orders o LEFT JOIN totals t on t.order_id = o.id
        WHERE CASE
          WHEN t.captured > 0 AND t.refunded >= t.captured THEN 'REFUNDED'
          WHEN t.captured >= o.total_amount AND t.captured > 0 THEN
            CASE WHEN t.refunded > 0 THEN 'PARTIALLY_REFUNDED' ELSE 'PAID' END
          WHEN t.captured > 0 THEN 'PARTIALLY_PAID'
          WHEN t.failed AND NOT t.pending THEN 'FAILED'
          ELSE 'PENDING' END = ${query.payment}
      `;
      where.id = { in: ids.map(row => row.id) };
    }
    if (query.dateFrom || query.dateTo) {
      const start = query.dateFrom ? vietnamDayRange(query.dateFrom).start : undefined;
      const end = query.dateTo ? vietnamDayRange(query.dateTo).end : undefined;
      if (start && end && start >= end) throw new BadRequestException("Khoảng ngày không hợp lệ.");
      where.placedAt = { gte: start, lt: end };
    }
    if (search) {
      const phone = /^[+\d\s().-]+$/.test(search) ? normalizeAdminPhone(search) : "";
      where.OR = [
        { code: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerEmail: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: phone || search, mode: "insensitive" } },
        { items: { some: { productSku: { contains: search, mode: "insensitive" } } } },
      ];
    }
    const counterWhere = { ...where };
    delete counterWhere.status;
    const [items, total, counters] = await Promise.all([
      exportDetails ? this.db.order.findMany({ where, skip, take, orderBy: [{ placedAt: "desc" }, { id: "desc" }], select: selectAdminOrder }) : this.db.order.findMany({ where, skip, take, orderBy: [{ placedAt: "desc" }, { id: "desc" }],
        select: { id: true, code: true, customerName: true, customerPhone: true, customerEmail: true,
          salesChannel: true, status: true, totalAmount: true, placedAt: true, shippingMethod: true,
          items: { take: 1, select: { productName: true, productSku: true } },
          payments: { select: { method: true, status: true, amount: true, paidAt: true, refunds: { select: { amount: true } } } } } }),
      this.db.order.count({ where }),
      this.db.order.groupBy({ by: ["status"], where: counterWhere, _count: { _all: true } }),
    ]);
    return { ...adminPageResult(items, total, page, pageSize), counters };
  }

  async products(query: Record<string, string>) {
    const { page, pageSize, skip, take, search } = parseAdminPage(query);
    const where: Prisma.ProductWhereInput = { status: { not: "ARCHIVED" } };
    if (query.kind) {
      if (!["JEWELRY", "GEMSTONE", "OTHER"].includes(query.kind)) throw new BadRequestException("Loại sản phẩm không hợp lệ.");
      where.kind = query.kind as Prisma.ProductWhereInput["kind"];
    }
    if (query.status) {
      if (!["ACTIVE", "DRAFT", "HIDDEN"].includes(query.status)) throw new BadRequestException("Trạng thái sản phẩm không hợp lệ.");
      where.status = query.status as Prisma.ProductWhereInput["status"];
    }
    for (const field of ["categoryId", "gemstoneTypeId", "materialOptionId"] as const) {
      if (query[field] && !uuid.test(query[field])) throw new BadRequestException("Mã bộ lọc không hợp lệ.");
      if (query[field]) where[field] = query[field];
    }
    if (query.categoryId) {
      const categories = await this.db.category.findMany({ select: { id: true, parentId: true } });
      const descendants = new Set([query.categoryId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const category of categories) {
          if (category.parentId && descendants.has(category.parentId) && !descendants.has(category.id)) {
            descendants.add(category.id); changed = true;
          }
        }
      }
      where.categoryId = { in: [...descendants] };
    }
    if (query.new === "true") where.isNew = true;
    if (query.stock === "out") where.stock = 0;
    if (query.stock && query.stock !== "out") throw new BadRequestException("Bộ lọc tồn kho không hợp lệ.");
    if (query.sphereStoneTypeId) {
      if (!uuid.test(query.sphereStoneTypeId)) throw new BadRequestException("Mã loại đá không hợp lệ.");
      where.sphereStoneTypeId = query.sphereStoneTypeId;
    }
    if (query.content === "image") {
      where.images = { none: { url: { not: "" } } };
      where.variants = { none: { imageUrls: { isEmpty: false } } };
      where.sphereItems = { none: { imageUrls: { isEmpty: false } } };
      where.mediaAssets = { none: { tag: "PRODUCT_IMAGE" } };
    } else if (query.content === "price") {
      where.OR = [{ price: null }, { price: { lte: 0 } }];
      where.variants = { none: { price: { gt: 0 } } };
      where.sphereItems = { none: { price: { gt: 0 } } };
    } else if (query.content === "description") {
      const missing = await this.db.$queryRaw<Array<{ id: string }>>`
        SELECT id::text AS id FROM products
        WHERE btrim(regexp_replace(coalesce(description, ''), '<[^>]*>', '', 'g')) = ''
          AND btrim(regexp_replace(coalesce(full_description, ''), '<[^>]*>', '', 'g')) = ''`;
      where.id = { in: missing.map(row => row.id) };
    } else if (query.content) throw new BadRequestException("Bộ lọc nội dung không hợp lệ.");
    if (search) {
      const textMatch: Prisma.ProductWhereInput = { OR: [
      { name: { contains: search, mode: "insensitive" } }, { sku: { contains: search, mode: "insensitive" } },
      { variants: { some: { sku: { contains: search, mode: "insensitive" } } } },
      { category: { name: { contains: search, mode: "insensitive" } } },
      { gemstoneType: { name: { contains: search, mode: "insensitive" } } },
      { materialOption: { name: { contains: search, mode: "insensitive" } } },
      { sphereStoneType: { name: { contains: search, mode: "insensitive" } } },
      ] };
      where.AND = [textMatch];
    }
    const [items, total, counts, emptyCounts, types] = await Promise.all([
      this.db.product.findMany({ where, select: query.view === "export" ? selectAdminProductSummary : selectAdminProductList, skip, take,
        orderBy: [{ isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }] }),
      this.db.product.count({ where }),
      query.view === "export" ? Promise.resolve([]) : this.db.product.groupBy({ by: ["kind", "status"], where: { status: { not: "ARCHIVED" } }, _count: { _all: true } }),
      query.view === "export" ? Promise.resolve([]) : this.db.product.groupBy({ by: ["kind"], where: { status: { not: "ARCHIVED" }, stock: 0 }, _count: { _all: true } }),
      query.view === "export" ? Promise.resolve([]) : this.db.product.groupBy({ by: ["sphereStoneTypeId", "materialOptionId"], where: {
        status: { not: "ARCHIVED" }, ...(where.kind ? { kind: where.kind } : {}), ...(where.categoryId ? { categoryId: where.categoryId } : {})
      } }),
    ]);
    const typeRows = types as Array<{ sphereStoneTypeId: string | null; materialOptionId: string | null }>;
    const sphereIds = [...new Set(typeRows.flatMap(t => t.sphereStoneTypeId ? [t.sphereStoneTypeId] : []))];
    const materialIds = [...new Set(typeRows.flatMap(t => t.materialOptionId ? [t.materialOptionId] : []))];
    const [spheres, materials] = await Promise.all([
      sphereIds.length ? this.db.sphereStoneType.findMany({ where: { id: { in: sphereIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
      materialIds.length ? this.db.materialOption.findMany({ where: { id: { in: materialIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
    ]);
    const materialRows = materials as Array<{ id: string; name: string }>;
    return { ...adminPageResult(items.map(item => ({ ...item, adminSummary: true })), total, page, pageSize),
      counts, emptyCounts, types: [...spheres.map(s => ({ key: `sphere:${s.id}`, label: s.name })),
        ...materialRows.filter(m => !typeRows.some(t => t.materialOptionId === m.id && t.sphereStoneTypeId)).map(m => ({ key: `material:${m.id}`, label: m.name }))] };
  }
}
