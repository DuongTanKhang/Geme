import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { adminPageResult, parseAdminPage } from "./admin-pagination.js";
import type { Prisma } from "../generated/prisma/client.js";

const reviewStatuses = ["PENDING", "APPROVED", "REJECTED"] as const;

@Injectable()
export class ProductReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: Record<string, string>) {
    const status = String(query.status || "PENDING").toUpperCase();
    if (!reviewStatuses.includes(status as typeof reviewStatuses[number])) throw new BadRequestException("Bộ lọc trạng thái đánh giá không hợp lệ.");
    const search = String(query.search || "").normalize("NFKC").trim().slice(0, 120);
    const where = {
        status: status as typeof reviewStatuses[number],
        ...(search ? { OR: [
          { product: { name: { contains: search, mode: "insensitive" } } },
          { product: { sku: { contains: search, mode: "insensitive" } } },
          { customer: { name: { contains: search, mode: "insensitive" } } },
          { content: { contains: search, mode: "insensitive" } },
          { orderItem: { productSku: { contains: search, mode: "insensitive" } } },
        ] } : {}),
      } satisfies Prisma.ProductReviewWhereInput;
    const pagination = query.page !== undefined ? parseAdminPage(query) : null;
    const [rows, total] = await Promise.all([this.prisma.productReview.findMany({
      where,
      select: {
        id: true, rating: true, title: true, content: true, status: true, createdAt: true,
        orderItemId: true,
        product: { select: { id: true, name: true, sku: true } },
        customer: { select: { id: true, name: true, email: true } },
        orderItem: { select: { productName: true, productSku: true, order: { select: { code: true, placedAt: true } } } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: pagination?.skip ?? 0, take: pagination?.take ?? 300,
    }), pagination ? this.prisma.productReview.count({ where }) : Promise.resolve(0)]);
    return pagination ? adminPageResult(rows, total, pagination.page, pagination.pageSize) : rows;
  }

  async moderate(id: string, input: Record<string, unknown>, actor: AdminIdentity) {
    const status = String(input.status || "").toUpperCase();
    if (!["APPROVED", "REJECTED"].includes(status)) throw new BadRequestException("Chọn duyệt hoặc từ chối đánh giá.");
    const moderationNote = typeof input.moderationNote === "string" ? input.moderationNote.trim().slice(0, 500) : "";
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.productReview.findUnique({ where: { id }, select: { id: true, status: true, productId: true, customerId: true, orderItemId: true, rating: true } });
      if (!current) throw new NotFoundException("Không tìm thấy đánh giá.");
      const updated = await tx.productReview.update({ where: { id }, data: { status: status as "APPROVED" | "REJECTED" }, select: { id: true, status: true, productId: true, customerId: true, orderItemId: true, rating: true } });
      await tx.auditLog.create({ data: {
        adminId: actor.id, correlationId: actor.correlationId,
        action: status === "APPROVED" ? "PRODUCT_REVIEW_APPROVED" : "PRODUCT_REVIEW_REJECTED",
        entityType: "PRODUCT_REVIEW", entityId: id,
        before: { status: current.status }, after: { status: updated.status, moderationNote, customerId: current.customerId, productId: current.productId, verifiedPurchase: Boolean(current.orderItemId) },
      } });
      return updated;
    });
  }
}
