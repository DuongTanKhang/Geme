import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { AdminPermissionService } from "../admin-auth/admin-permissions.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";

@Injectable()
export class AdminGlobalSearchService {
  constructor(private readonly prisma: PrismaService, private readonly permissions: AdminPermissionService) {}

  async search(identity: AdminIdentity, input: unknown) {
    const q = typeof input === "string" ? input.normalize("NFKC").trim().slice(0, 80) : "";
    if (q.length < 2) return [];
    const allowed = new Set(await this.permissions.getEffectivePermissions(identity));
    const contains = { contains: q, mode: "insensitive" as const };
    const hasCatalogPages = allowed.has("catalog.products.read") || allowed.has("catalog.accessories.read");
    const productsAllowed = hasCatalogPages ? allowed.has("catalog.products.read") : allowed.has("catalog.read");
    const accessoriesAllowed = hasCatalogPages ? allowed.has("catalog.accessories.read") : allowed.has("catalog.read");
    const [products, orders, customers] = await Promise.all([
      allowed.has("catalog.read") && (productsAllowed || accessoriesAllowed) ? this.prisma.product.findMany({
        where: { status: { not: "ARCHIVED" }, kind: { in: [...(productsAllowed ? ["JEWELRY" as const, "GEMSTONE" as const] : []), ...(accessoriesAllowed ? ["OTHER" as const] : [])] }, OR: [{ name: contains }, { sku: contains }, { variants: { some: { sku: contains } } }] },
        select: { id: true, sku: true, name: true, kind: true }, take: 8, orderBy: { name: "asc" },
      }) : [],
      allowed.has("orders.read") ? this.prisma.order.findMany({
        where: { OR: [{ code: contains }, { customerName: contains }, { customerPhone: contains }, { customerEmail: contains }] },
        select: { id: true, code: true, customerName: true, status: true }, take: 8, orderBy: { placedAt: "desc" },
      }) : [],
      allowed.has("customers.read") ? this.prisma.customer.findMany({
        where: { OR: [{ name: contains }, { code: contains }, { email: contains }, { phone: contains }] },
        select: { id: true, name: true, code: true, phone: true, email: true }, take: 8, orderBy: { name: "asc" },
      }) : [],
    ]);
    return [
      ...products.map(p => ({ type: "product" as const, id: p.id, key: p.sku, title: p.name, subtitle: p.sku, kind: p.kind })),
      ...orders.map(o => ({ type: "order" as const, id: o.id, key: o.code, title: o.code, subtitle: o.customerName })),
      ...customers.map(c => ({ type: "customer" as const, id: c.id, key: c.id, title: c.name, subtitle: c.phone || c.email || c.code || "" })),
    ];
  }
}
