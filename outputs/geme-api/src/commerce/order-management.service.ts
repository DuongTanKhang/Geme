import { BadRequestException, ConflictException, Logger, NotFoundException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { variantDisplayLabel, enumValue } from "./commerce-helpers.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { Pos365Service } from "../pos365/pos365.service.js";
import { ensureCustomerForPaidOrder } from "./customer-profile.js";
import { calculateCheckoutPrice, getCheckoutPromotionValue, loadActiveStorePromotions, type CheckoutPromotion } from "./checkout-pricing.js";
import { canTransitionOrder } from "./order-state.js";
import { getOrderPaymentFlags } from "./order-payment-mode.js";
import { adminOrderQrSnapshot } from "./admin-order-qr.js";
import { getInventoryReservationExpiry, getQrPaymentWindow } from "./reservation-expiry.js";
import { physicalSphereInventoryMatches } from "./stock-reconciliation.js";
import { parseVietnamDeliveryArea } from "./delivery-geography.js";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { CatalogReadService } from "./catalog-read.service.js";
import type { AegisCustomerIdentity } from "../auth/aegis-customer.guard.js";

type Input = Record<string, any>;

const maxSerializationAttempts = 3;
const isRetryableSerializationConflict = (error: any) => [
  error?.code,
  error?.cause?.code,
  error?.meta?.code,
  error?.meta?.driverAdapterError?.cause?.code,
  error?.meta?.driverAdapterError?.cause?.originalCode,
].some((code) => ["P2034", "40001", "40P01"].includes(String(code || "")));
export async function retrySerializationConflict<T>(operation: () => Promise<T>, maxAttempts = maxSerializationAttempts): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableSerializationConflict(error)) throw error;
      if (attempt >= Math.max(1, Math.min(10, maxAttempts))) {
        throw new ConflictException("Không thể hoàn tất vì dữ liệu liên tục được cập nhật đồng thời. Giao dịch đã được hủy an toàn; tải lại rồi thử lại.");
      }
      // The callers use row locks and idempotency/state guards, so retrying a
      // serialization/deadlock abort is safe; network/provider work is outside
      // these transactions and will not be repeated.
      await new Promise((resolve) => setTimeout(resolve, attempt * 25));
    }
  }
}
export const selectAdminOrder = {
  id: true, code: true, status: true, customerId: true, customerName: true, customerEmail: true, customerPhone: true,
  salesChannel: true, salesChannelBuyerRef: true, buyerTypeAtCheckout: true,
  shippingAddress: true, shippingMethod: true, trackingCode: true, shippingProvider: true,
  shippingServiceCode: true, carrierShipmentStatus: true, carrierShipmentError: true,
  carrierFreightPayment: true, carrierCodAmount: true, carrierStatusCode: true,
  carrierStatusName: true, carrierStatusAt: true, carrierLocation: true, carrierFee: true,
  subtotal: true, discountAmount: true, loyaltyPointsRedeemed: true, loyaltyDiscountAmount: true, shippingFee: true, totalAmount: true, note: true,
  pos365SyncStatus: true, pos365SyncError: true, placedAt: true,
  qrPaymentStartedAt: true, qrPaymentExpiresAt: true,
  customer: { select: { name: true, phone: true, email: true } },
  items: {
    select: {
      id: true, productName: true, productSku: true, quality: true, shape: true, beadSize: true,
      quantity: true, unitPrice: true, lineTotal: true,
      product: { select: { weightGrams: true, images: { orderBy: { sortOrder: "asc" as const }, take: 1, select: { url: true } } } },
    },
  },
  payments: {
    select: {
      id: true, method: true, status: true, amount: true, providerRef: true, paidAt: true, createdAt: true,
      recordedByAdminId: true, recordingNote: true,
      refunds: { select: { amount: true, createdAt: true } },
    },
    orderBy: { createdAt: "asc" as const },
  },
  emailOutbox: { where: { eventType: "ORDER_CONFIRMATION" }, select: { status: true, attemptCount: true, lastError: true, nextAttemptAt: true, acceptedAt: true }, take: 1 },
} satisfies Prisma.OrderSelect;


export class OrderManagementService {
  private readonly logger = new Logger(OrderManagementService.name);
  private orderEmailOutboxRunning = false;
  private reservationExpiryRunning = false;
  private pos365PaymentReconcileRunning = false;
  private pos365PaymentReconcileOffset = 0;
  private lastPos365PaymentReconcileWarningAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly pos365: Pos365Service,
    private readonly loyalty: LoyaltyService,
    private readonly catalogReads: CatalogReadService,
    private readonly hooks: {
      publishCatalogChange(entity: string, action: string, id?: string): void;
      queueProductStockSync(client: any, productIds: Iterable<string>): Promise<void>;
    },
  ) {}

  private publishCatalogChange(entity: string, action: string, id?: string) {
    this.hooks.publishCatalogChange(entity, action, id);
  }

  private queueProductStockSync(client: any, productIds: Iterable<string>) {
    return this.hooks.queueProductStockSync(client, productIds);
  }

  private storefrontProductVisibilityWhere() {
    return this.catalogReads.storefrontProductVisibilityWhere();
  }

  async publicOrderPaymentStatus(codeInput: string, idempotencyKeyInput?: string) {
    const code = String(codeInput || "").trim();
    const idempotencyKey = String(idempotencyKeyInput || "").trim();
    if (!code || code.length > 40 || !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) {
      throw new NotFoundException("Không tìm thấy trạng thái thanh toán.");
    }
    const order = await this.prisma.order.findFirst({
      where: { code, idempotencyKey },
      select: {
        status: true,
        totalAmount: true,
        qrPaymentExpiresAt: true,
        payments: {
          select: { method: true, status: true, amount: true, refunds: { select: { amount: true } } },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    if (!order || !order.payments.some((payment) => payment.method === "BANK_TRANSFER")) {
      throw new NotFoundException("Không tìm thấy trạng thái thanh toán.");
    }
    const captured = order.payments
      .filter((payment) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status))
      .reduce((sum, payment) => sum + Number(payment.amount), 0);
    const refunded = order.payments.reduce((sum, payment) => sum + payment.refunds.reduce((refundSum, refund) => refundSum + Number(refund.amount), 0), 0);
    const total = Number(order.totalAmount);
    const paymentStatus = captured >= total
      ? refunded >= captured ? "REFUNDED" : refunded > 0 ? "PARTIALLY_REFUNDED" : "PAID"
      : captured > 0 ? "PARTIALLY_PAID" : order.payments.some((payment) => payment.status === "FAILED") ? "FAILED" : "PENDING";
    return {
      orderStatus: order.status,
      paymentStatus,
      paymentBalance: Math.max(0, total - captured),
      paymentExpiresAt: order.qrPaymentExpiresAt,
    };
  }

  async adminOrderPaymentQr(id: string) {
    const order = await this.prisma.order.findUnique({
      where: { id },
      select: {
        id: true, code: true, status: true, totalAmount: true, qrPaymentExpiresAt: true,
        payments: { select: { id: true, method: true, status: true, amount: true, providerRef: true, paidAt: true, recordedByAdminId: true, recordingNote: true, refunds: { select: { amount: true } } } },
      },
    });
    if (!order) throw new NotFoundException("Không tìm thấy đơn hàng.");
    return adminOrderQrSnapshot(order);
  }

  orders(query: Record<string, string> = {}) {
    const where = query.code ? { code: String(query.code).slice(0, 40) } : undefined;
    const take = Math.min(Math.max(Number(query.limit) || 500, 1), 500);
    if (query.view === "admin-summary") return this.prisma.order.findMany({
      select: {
        id: true, code: true, customerName: true, customerPhone: true, customerEmail: true,
        salesChannel: true, salesChannelBuyerRef: true, buyerTypeAtCheckout: true,
        shippingMethod: true, status: true, totalAmount: true, placedAt: true,
        qrPaymentStartedAt: true, qrPaymentExpiresAt: true,
        customer: { select: { name: true, phone: true, email: true } },
        items: {
          select: {
            id: true, productName: true, productSku: true, quality: true, shape: true, beadSize: true,
            quantity: true, unitPrice: true, lineTotal: true,
            product: { select: { weightGrams: true, images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } },
          },
        },
        payments: { select: { method: true, status: true, amount: true, paidAt: true, refunds: { select: { amount: true } } }, orderBy: { createdAt: "asc" } },
      },
      where, orderBy: { placedAt: "desc" }, take,
    });
    return this.prisma.order.findMany({ where, select: selectAdminOrder, orderBy: { placedAt: "desc" }, take });
  }

  async shippingDeliveryMap() {
    const deliveryRows = await this.prisma.$queryRaw<Array<{ code: string; address: string; latitude: number; longitude: number; paidAmount: unknown }>>`
      WITH captured_by_order AS (
        SELECT order_id, SUM(amount)::numeric AS captured_amount
        FROM payments
        WHERE paid_at IS NOT NULL AND status::text IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
        GROUP BY order_id
      ), refunds_by_order AS (
        SELECT payment.order_id, SUM(refund.amount)::numeric AS refunded_amount
        FROM payment_refunds refund
        JOIN payments payment ON payment.id = refund.payment_id
        GROUP BY payment.order_id
      )
      SELECT "order".id::text AS id,
             "order".code,
             "order".shipping_address AS address,
             "order".shipping_latitude AS latitude,
             "order".shipping_longitude AS longitude,
             GREATEST(COALESCE(captured.captured_amount, 0) - COALESCE(refunds.refunded_amount, 0), 0)::numeric AS "paidAmount"
      FROM orders "order"
      LEFT JOIN captured_by_order captured ON captured.order_id = "order".id
      LEFT JOIN refunds_by_order refunds ON refunds.order_id = "order".id
      WHERE "order".status::text IN ('PENDING_CONFIRMATION', 'PROCESSING', 'SHIPPING', 'DELIVERED')
        AND "order".shipping_method IS DISTINCT FROM 'Bán trực tiếp tại cửa hàng'
        AND COALESCE("order".sales_channel, '') NOT IN ('STORE', 'DIRECT')
        AND "order".total_amount > 0
        AND "order".shipping_address IS NOT NULL
        AND "order".shipping_latitude IS NOT NULL
        AND "order".shipping_longitude IS NOT NULL
        AND "order".shipping_latitude BETWEEN 8 AND 24
        AND "order".shipping_longitude BETWEEN 102 AND 110
      ORDER BY "order".placed_at DESC
    `;

    const districts = new Map<string, { key: string; name: string; orderCount: number; paidAmount: number; latitudeTotal: number; longitudeTotal: number; wards: Map<string, { key: string; name: string; orderCount: number; paidAmount: number }> }>();
    let eligiblePaidAmount = 0;
    let hcmcOrders = 0;
    let hcmcPaidAmount = 0;
    let unknownDistrictOrders = 0;
    let unknownWardOrders = 0;
    let unclassifiedOrders = 0;
    let mappedOrders = 0;
    const deliveryPoints = deliveryRows.flatMap((row) => {
      const latitude = Number(row.latitude);
      const longitude = Number(row.longitude);
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return [];
      const paidAmount = Number(row.paidAmount) || 0;
      const area = parseVietnamDeliveryArea(row.address, latitude, longitude);
      eligiblePaidAmount += paidAmount;
      if (area.isHcmc) { hcmcOrders += 1; hcmcPaidAmount += paidAmount; }
      const districtUnknown = area.districtLabel.startsWith("Khu vực ") || area.districtLabel === "Chưa xác định khu vực";
      const wardUnknown = area.wardLabel === "Chưa rõ phường/xã";
      if (districtUnknown) unknownDistrictOrders += 1;
      if (districtUnknown || wardUnknown) unclassifiedOrders += 1;
      const district = districts.get(area.districtKey) || { key: area.districtKey, name: area.districtLabel, orderCount: 0, paidAmount: 0, latitudeTotal: 0, longitudeTotal: 0, wards: new Map() };
      district.orderCount += 1;
      district.paidAmount += paidAmount;
      district.latitudeTotal += latitude;
      district.longitudeTotal += longitude;
      const ward = district.wards.get(area.wardKey) || { key: area.wardKey, name: area.wardLabel, orderCount: 0, paidAmount: 0 };
      ward.orderCount += 1;
      ward.paidAmount += paidAmount;
      district.wards.set(ward.key, ward);
      if (wardUnknown) unknownWardOrders += 1;
      else mappedOrders += 1;
      districts.set(district.key, district);
      return [{ code: row.code, latitude, longitude, districtKey: area.districtKey }];
    });
    const rankedDistricts = [...districts.values()]
      .map((district) => ({
        key: district.key,
        name: district.name,
        orderCount: district.orderCount,
        paidAmount: district.paidAmount,
        latitude: district.latitudeTotal / district.orderCount,
        longitude: district.longitudeTotal / district.orderCount,
        wards: [...district.wards.values()].sort((a, b) => b.orderCount - a.orderCount || a.name.localeCompare(b.name, "vi")),
      }))
      .sort((a, b) => b.orderCount - a.orderCount || a.name.localeCompare(b.name, "vi"));

    return {
      generatedAt: new Date().toISOString(),
      basis: "Tất cả đơn chưa hủy, không phải mua tại cửa hàng và đã xác nhận tọa độ giao hàng. Số tiền thu ròng được thống kê riêng.",
      summary: {
        eligibleOrders: deliveryPoints.length,
        eligiblePaidAmount,
        hcmcOrders,
        hcmcPaidAmount,
        mappedOrders,
        unknownDistrictOrders,
        unknownWardOrders,
        unclassifiedOrders,
        outsideHcmcOrders: deliveryPoints.length - hcmcOrders,
        outsideHcmcPaidAmount: Math.max(0, eligiblePaidAmount - hcmcPaidAmount),
        coordinateConfirmedOrders: deliveryPoints.length,
      },
      districts: rankedDistricts,
      deliveryPoints,
      deliveryPointsLimited: false,
      unclassified: { hcmcOrders, hcmcPaidAmount, unknownDistrictOrders, unknownWardOrders, outsideHcmcOrders: deliveryPoints.length - hcmcOrders, outsideHcmcPaidAmount: Math.max(0, eligiblePaidAmount - hcmcPaidAmount) },
    };
  }

  private async releaseOrderReservation(tx: any, order: Input, changedProductIds: Set<string>, reason = "ORDER_CANCELLED") {
    for (const item of order.items as any[]) {
      if (!item.productId) continue;
      if (item.sphereItemId) {
        const sphere = await tx.productSphereItem.findFirst({ where: { id: item.sphereItemId, productId: item.productId }, select: { id: true, weightKg: true, status: true } });
        if (!sphere || sphere.status !== "RESERVED") continue;
        const releasedSphere = await tx.productSphereItem.updateMany({ where: { id: sphere.id, productId: item.productId, status: "RESERVED" }, data: { status: "AVAILABLE" } });
        if (releasedSphere.count !== 1) continue;
        const weightKg = Number(item.quantityKg ?? sphere.weightKg) || 0;
        const before = await tx.product.findUnique({ where: { id: item.productId }, select: { stock: true, stockKg: true } });
        if (!before || weightKg <= 0) throw new ConflictException(`Không thể hoàn tồn cho ${item.productName}: thiếu khối lượng quả.`);
        const after = await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: 1 }, stockKg: { increment: weightKg }, soldOutAt: null }, select: { stock: true, stockKg: true } });
        await tx.inventoryMovement.create({ data: {
          productId: item.productId, sphereItemId: sphere.id, productName: item.productName, productSku: item.productSku,
          variantLabel: `${weightKg} kg`, type: "IN", quantity: 1, quantityKg: weightKg,
          stockBefore: before.stock, stockAfter: after.stock,
          stockBeforeKg: Number(before.stockKg), stockAfterKg: Number(after.stockKg),
          reference: order.code, note: "Hoàn lại quả và khối lượng do hủy đơn trước khi xuất hàng",
        } });
        changedProductIds.add(item.productId);
        continue;
      }
      if (item.variantId) {
        const variant = await tx.productPriceVariant.findFirst({ where: { id: item.variantId, productId: item.productId }, select: { stock: true } });
        if (!variant) continue;
        await tx.productPriceVariant.update({ where: { id: item.variantId }, data: { stock: { increment: item.quantity } } });
        const currentVariant = await tx.productPriceVariant.findUniqueOrThrow({ where: { id: item.variantId }, select: { stock: true } });
        await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity }, soldOutAt: null } });
        await tx.inventoryMovement.create({ data: {
          productId: item.productId, variantId: item.variantId, productName: item.productName, productSku: item.productSku,
          variantLabel: variantDisplayLabel(item), type: "IN", quantity: item.quantity,
          stockBefore: currentVariant.stock - item.quantity, stockAfter: currentVariant.stock,
          reference: order.code, note: "Hoàn tồn kho do hủy đơn trước khi xuất hàng",
        } });
      } else {
        const product = await tx.product.findUnique({ where: { id: item.productId }, select: { stock: true } });
        if (!product) continue;
        await tx.product.update({ where: { id: item.productId }, data: { stock: { increment: item.quantity }, soldOutAt: null } });
        const currentProduct = await tx.product.findUniqueOrThrow({ where: { id: item.productId }, select: { stock: true } });
        await tx.inventoryMovement.create({ data: {
          productId: item.productId, variantId: null, productName: item.productName, productSku: item.productSku,
          variantLabel: null, type: "IN", quantity: item.quantity,
          stockBefore: currentProduct.stock - item.quantity, stockAfter: currentProduct.stock,
          reference: order.code, note: "Hoàn tồn kho do hủy đơn trước khi xuất hàng",
        } });
      }
      changedProductIds.add(item.productId);
    }
    await tx.inventoryReservation.updateMany({
      where: { orderId: order.id, status: "ACTIVE" },
      data: { status: reason === "RESERVATION_EXPIRED" ? "EXPIRED" : "RELEASED", releasedAt: new Date(), releaseReason: reason, expiresAt: null },
    });
  }

  async expireOrderReservations() {
    if (this.reservationExpiryRunning) return;
    this.reservationExpiryRunning = true;
    try {
      const now = new Date();
      const expired = await this.prisma.order.findMany({
        where: {
          status: "PENDING_PAYMENT",
          inventoryReservedAt: { not: null },
          inventoryCommittedAt: null,
          inventoryReleasedAt: null,
          inventoryReservationExpiresAt: { lte: now },
          payments: { none: { status: "PAID" } },
        },
        include: { items: true },
        orderBy: { inventoryReservationExpiresAt: "asc" },
        take: 100,
      });
      for (const candidate of expired) {
        const changedProductIds = new Set<string>();
        try {
          const released = await this.prisma.$transaction(async (tx) => {
            const claimed = await tx.order.updateMany({
              where: {
                id: candidate.id,
                status: "PENDING_PAYMENT",
                inventoryReservedAt: { not: null },
                inventoryCommittedAt: null,
                inventoryReleasedAt: null,
                inventoryReservationExpiresAt: { lte: now },
                payments: { none: { status: "PAID" } },
              },
              data: { status: "CANCELLED", inventoryReleasedAt: now, inventoryReservationExpiresAt: null },
            });
            if (claimed.count !== 1) return false;
            await this.releaseOrderReservation(tx, candidate, changedProductIds, "RESERVATION_EXPIRED");
            await this.loyalty.releaseReservation(tx, candidate.id);
            await this.queueProductStockSync(tx, changedProductIds);
            await tx.auditLog.create({ data: {
              action: "ORDER_RESERVATION_EXPIRED",
              entityType: "ORDER",
              entityId: candidate.id,
              before: { status: candidate.status, reservationExpiresAt: candidate.inventoryReservationExpiresAt?.toISOString() },
              after: { status: "CANCELLED", releasedAt: now.toISOString() },
            } });
            await tx.adminNotification.create({ data: {
              type: "ORDER_STATUS_CHANGED",
              title: "Đơn hàng tự hủy do hết thời gian giữ hàng",
              message: `Đơn ${candidate.code} của ${candidate.customerName} đã được hủy và hoàn tồn kho tự động.`,
              entityType: "ORDER",
              entityId: candidate.id,
            } });
            return true;
          });
          if (released) {
            for (const productId of changedProductIds) this.publishCatalogChange("product", "updated", productId);
            if (this.pos365.isSyncEnabled()) void this.pos365.queueOrderSync(candidate.id).catch(() => undefined);
          }
        } catch (error) {
          this.logger.warn(`Không thể giải phóng reservation của đơn ${candidate.code}.`, error);
        }
      }
    } finally {
      this.reservationExpiryRunning = false;
    }
  }

  async updateOrderStatus(id: string, statusInput: unknown, actor?: { id: string; correlationId?: string }, reasonInput?: unknown) {
    const status = enumValue(statusInput, ["PENDING_PAYMENT", "PENDING_CONFIRMATION", "PROCESSING", "SHIPPING", "DELIVERED", "CANCELLED"], "");
    if (!status) throw new BadRequestException("Trạng thái đơn hàng không hợp lệ.");
    const reason = typeof reasonInput === "string" ? reasonInput.trim().slice(0, 1000) : "";
    if (status === "CANCELLED" && reason.length < 5) throw new BadRequestException("Vui lòng ghi lý do hủy đơn tối thiểu 5 ký tự.");
    const changedProductIds = new Set<string>();
    let noOp = false;
    try {
      const order = await retrySerializationConflict(() => this.prisma.$transaction(async (tx) => {
        changedProductIds.clear();
        noOp = false;
        await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${id}::uuid FOR UPDATE`;
        const current = await tx.order.findUnique({ where: { id }, include: { payments: true, items: true } });
        if (!current) throw new NotFoundException("Không tìm thấy đơn hàng.");
        if (current.status === status) { noOp = true; return current; }
        if (!canTransitionOrder(current.status, status)) throw new BadRequestException(`Không thể chuyển đơn từ ${current.status} sang ${status}. Tải lại đơn và chọn bước kế tiếp hợp lệ.`);
        if (current.status === "PENDING_PAYMENT" && status === "PENDING_CONFIRMATION") {
          const captured = current.payments
            .filter((payment: any) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status))
            .reduce((sum: number, payment: any) => sum + Number(payment.amount), 0);
          if (captured < Number(current.totalAmount)) throw new BadRequestException("Đơn chưa được thanh toán đủ. Chỉ chuyển sang Chờ xác nhận sau khi POS365 xác nhận đủ tổng tiền.");
        }
        if (status === "CANCELLED" && (current.inventoryCommittedAt || current.payments.some((payment: any) => payment.status === "PAID" || payment.status === "PARTIALLY_REFUNDED"))) {
          throw new BadRequestException("Đơn đã xuất hàng hoặc còn tiền chưa hoàn hết. Hoàn tiền thực tế và ghi nhận đầy đủ trước khi hủy đơn.");
        }
        if (current.shippingProvider === "VIETTEL_POST" && status === "SHIPPING" && current.carrierShipmentStatus !== "IN_TRANSIT") {
          throw new BadRequestException("Chỉ chuyển đơn Viettel Post sang Đang giao khi hãng đã xác nhận nhận kiện.");
        }
        if (current.shippingProvider === "VIETTEL_POST" && status === "DELIVERED" && current.carrierShipmentStatus !== "DELIVERED") {
          throw new BadRequestException("Viettel Post chưa xác nhận giao thành công cho đơn này.");
        }
        if (current.shippingProvider === "VIETTEL_POST" && status === "CANCELLED" && current.trackingCode && !["CANCELLED", "RETURNING", "EXCEPTION"].includes(String(current.carrierShipmentStatus || ""))) {
          throw new BadRequestException("Vui lòng hủy hoặc xử lý hoàn vận đơn trên Viettel Post trước khi hủy đơn GEME.");
        }

        let inventoryReleasedAt: Date | undefined;
        let inventoryCommittedAt: Date | undefined;
        if (status === "CANCELLED" && current.inventoryReservedAt && !current.inventoryCommittedAt && !current.inventoryReleasedAt
          && ["PENDING_PAYMENT", "PENDING_CONFIRMATION", "PROCESSING"].includes(current.status)) {
          const releasedAt = new Date();
          await this.releaseOrderReservation(tx, current, changedProductIds);
          inventoryReleasedAt = releasedAt;
        }
        if (status === "CANCELLED") await this.loyalty.releaseReservation(tx, id);
        // Stock is reduced when the order reserves it. At carrier handoff the
        // reservation stops being on-hand stock; never decrement stock twice.
        if ((status === "SHIPPING" || status === "DELIVERED") && current.inventoryReservedAt && !current.inventoryReleasedAt && !current.inventoryCommittedAt) {
          inventoryCommittedAt = new Date();
        }
        const updated = await tx.order.updateMany({
          where: {
            id, status: current.status, updatedAt: current.updatedAt,
            ...(inventoryReleasedAt || inventoryCommittedAt ? { inventoryReservedAt: { not: null }, inventoryReleasedAt: null, inventoryCommittedAt: null } : {}),
          },
          data: {
            status: status as any,
            ...(status === "DELIVERED" ? { deliveredAt: current.deliveredAt || new Date() } : {}),
            ...(inventoryReleasedAt ? { inventoryReleasedAt } : {}),
            ...(inventoryCommittedAt ? { inventoryCommittedAt } : {}),
            ...(inventoryReleasedAt || inventoryCommittedAt || status === "PROCESSING" ? { inventoryReservationExpiresAt: null } : {}),
            ...(this.pos365.isSyncEnabled() ? { pos365SyncStatus: "PENDING", pos365SyncNextAttemptAt: new Date(), pos365SyncError: null } : {}),
          },
        });
        if (updated.count !== 1) throw new ConflictException("Đơn vừa được cập nhật bởi người khác. Tải lại thông tin rồi thử lại.");
        if (inventoryCommittedAt) await tx.inventoryReservation.updateMany({
          where: { orderId: id, status: "ACTIVE" },
          data: { status: "COMMITTED", committedAt: inventoryCommittedAt, expiresAt: null },
        });
        if (inventoryCommittedAt) {
          const reservedSpheres = await tx.inventoryReservation.findMany({ where: { orderId: id, status: "COMMITTED", sphereItemId: { not: null } }, select: { sphereItemId: true } });
          const sphereItemIds = reservedSpheres.map((reservation: any) => reservation.sphereItemId).filter(Boolean);
          if (sphereItemIds.length) await tx.productSphereItem.updateMany({ where: { id: { in: sphereItemIds }, status: "RESERVED" }, data: { status: "SOLD" } });
        }
        if (status === "PROCESSING") await tx.inventoryReservation.updateMany({
          where: { orderId: id, status: "ACTIVE" },
          data: { expiresAt: null },
        });
        const updatedOrder = await tx.order.findUnique({ where: { id }, select: selectAdminOrder });
        if (!updatedOrder) throw new NotFoundException("Không tìm thấy đơn hàng sau khi cập nhật.");
        if (status === "DELIVERED") await this.loyalty.awardIfFullyPaid(tx, updatedOrder);
        await tx.auditLog.create({ data: {
          adminId: actor?.id || null,
          correlationId: actor?.correlationId,
          action: status === "CANCELLED" ? "ORDER_CANCELLED" : "ORDER_STATUS_CHANGED",
          entityType: "ORDER",
          entityId: id,
          before: { status: current.status, inventoryCommittedAt: current.inventoryCommittedAt?.toISOString() || null },
          after: { status, reason: reason || null, inventoryCommittedAt: inventoryCommittedAt?.toISOString() || current.inventoryCommittedAt?.toISOString() || null },
        } });
        const statusLabels: Record<string, string> = {
          PENDING_PAYMENT: "Chờ thanh toán",
          PENDING_CONFIRMATION: "Chờ xác nhận", PROCESSING: "Đang xử lý", SHIPPING: "Đang giao",
          DELIVERED: "Đã giao", CANCELLED: "Đã hủy",
        };
        await tx.adminNotification.create({ data: {
          type: "ORDER_STATUS_CHANGED",
          title: "Trạng thái đơn hàng đã thay đổi",
          message: `Đơn ${current.code}: ${statusLabels[current.status] || current.status} → ${statusLabels[status] || status}.`,
          entityType: "ORDER",
          entityId: current.id,
        } });
        return updatedOrder;
      }));
      if (changedProductIds.size) {
        await this.queueProductStockSync(this.prisma, changedProductIds).catch(() => undefined);
        for (const productId of changedProductIds) this.publishCatalogChange("product", "updated", productId);
      }
      if (!noOp && this.pos365.isSyncEnabled()) void this.pos365.queueOrderSync(order.id).catch((error) => this.logger.warn(`Không thể đánh thức hàng đợi POS365 cho đơn ${order.code}.`, error));
      const response = await this.prisma.order.findUnique({ where: { id }, select: selectAdminOrder });
      if (!response) throw new NotFoundException("Không tìm thấy đơn hàng sau khi cập nhật.");
      return response;
    }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy đơn hàng."); throw error; }
  }

  async markOrderPaid(id: string, statusInput: unknown) {
    if (String(statusInput || "").toUpperCase() !== "PAID") throw new BadRequestException("Chỉ được ghi nhận trạng thái đã thanh toán.");
    throw new BadRequestException("Không còn hỗ trợ đánh dấu PAID toàn bộ. Ghi nhận từng khoản thu bằng POST /orders/:id/payments với số tiền, phương thức, mã giao dịch và Idempotency-Key.");
  }

  async reconcilePendingPos365Payments() {
    if (!this.pos365.isSyncEnabled() || this.pos365PaymentReconcileRunning) return;
    this.pos365PaymentReconcileRunning = true;
    try {
      const where = {
        status: "PENDING_PAYMENT" as const,
        pos365SyncStatus: "SYNCED",
        payments: { some: { method: "BANK_TRANSFER" as const, status: "PENDING" as const } },
      };
      const pendingCount = await this.prisma.order.count({ where });
      if (!pendingCount) {
        this.pos365PaymentReconcileOffset = 0;
        return;
      }

      // Keep POS API load bounded and rotate the window so old unpaid orders
      // cannot starve newer ones. POS requests are serialized globally.
      const batchSize = Math.min(5, pendingCount);
      const start = this.pos365PaymentReconcileOffset % pendingCount;
      const first = await this.prisma.order.findMany({
        where,
        select: { id: true },
        orderBy: [{ placedAt: "asc" }, { id: "asc" }],
        skip: start,
        take: Math.min(batchSize, pendingCount - start),
      });
      const wrapped = first.length < batchSize
        ? await this.prisma.order.findMany({
          where,
          select: { id: true },
          orderBy: [{ placedAt: "asc" }, { id: "asc" }],
          take: batchSize - first.length,
        })
        : [];
      const candidates = [...first, ...wrapped];
      this.pos365PaymentReconcileOffset = (start + candidates.length) % Math.max(1, pendingCount);

      for (const candidate of candidates) {
        const idempotencyKey = `POS365_AUTO:${candidate.id}:PAID`;
        try {
          const order = await this.confirmBankTransferFromPos365(
            candidate.id,
            { id: null, correlationId: `pos365-auto:${candidate.id}` },
            idempotencyKey,
            "AUTO",
          );
          if (order?.status === "PENDING_CONFIRMATION") {
            this.logger.log(`POS365 đã xác nhận thanh toán đơn ${order.code}; GEME đã chuyển đơn sang chờ Admin xác nhận.`);
          }
        } catch (error) {
          // An order that has not been paid yet is a normal polling result.
          // Stop the batch on provider/network failures to avoid amplifying an outage.
          if (error instanceof ConflictException || error instanceof NotFoundException || error instanceof BadRequestException) continue;
          const now = Date.now();
          if (now - this.lastPos365PaymentReconcileWarningAt >= 5 * 60_000) {
            this.lastPos365PaymentReconcileWarningAt = now;
            this.logger.warn("Chưa truy vấn được trạng thái thanh toán POS365; GEME sẽ tự thử lại ở lượt tiếp theo.");
          }
          break;
        }
      }
    } catch {
      const now = Date.now();
      if (now - this.lastPos365PaymentReconcileWarningAt >= 5 * 60_000) {
        this.lastPos365PaymentReconcileWarningAt = now;
        this.logger.warn("Không thể tải các đơn đang chờ thanh toán để đối soát POS365; GEME sẽ tự thử lại ở lượt tiếp theo.");
      }
    } finally {
      this.pos365PaymentReconcileRunning = false;
    }
  }

  async confirmBankTransferFromPos365(
    id: string,
    actor: { id: string | null; correlationId?: string },
    idempotencyHeader?: string,
    source: "ADMIN" | "AUTO" = "ADMIN",
  ) {
    const idempotencyKey = String(idempotencyHeader || "").trim();
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) throw new BadRequestException("Thiếu Idempotency-Key hợp lệ cho đối soát POS365.");
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { payments: { include: { refunds: true }, orderBy: { createdAt: "asc" } } },
    });
    if (!order) throw new NotFoundException("Không tìm thấy đơn hàng.");
    if (order.status === "CANCELLED") throw new ConflictException("Đơn đã hủy; không thể xác nhận thanh toán để xử lý tiếp.");
    const paymentMethod = order.payments[0]?.method;
    if (paymentMethod !== "BANK_TRANSFER") throw new BadRequestException("Đơn này không được đặt bằng chuyển khoản.");
    const replay = await this.prisma.payment.findUnique({ where: { idempotencyKey } });
    if (replay) {
      if (replay.orderId !== id || replay.method !== "BANK_TRANSFER" || replay.providerRef?.startsWith("POS365:") !== true || Number(replay.amount) !== Number(order.totalAmount)) {
        throw new ConflictException("Idempotency-Key đã được dùng cho một khoản thu khác.");
      }
      return this.prisma.order.findUniqueOrThrow({ where: { id }, include: { items: true, payments: { include: { refunds: true }, orderBy: { createdAt: "asc" } }, customer: true } });
    }
    const captured = order.payments
      .filter((payment: any) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status))
      .reduce((sum: number, payment: any) => sum + Math.max(0, Number(payment.amount) - payment.refunds.reduce((refundSum: number, refund: any) => refundSum + Number(refund.amount), 0)), 0);
    const expectedAmount = Number(order.totalAmount);
    if (captured > 0) throw new ConflictException("Đơn đã có khoản thu được ghi nhận. Hãy kiểm tra sổ thanh toán trước khi đối soát lại.");
    if (!Number.isSafeInteger(expectedAmount) || expectedAmount <= 0) throw new BadRequestException("Tổng tiền đơn không hợp lệ.");

    // POS365 is the source of truth: only record a bank transfer after the
    // matching POS order reports the exact full amount received.
    const verified = await this.pos365.verifyOrderPayment(order.code, expectedAmount);
    return this.recordOrderPayment(id, actor, {
      amount: verified.receivedAmount,
      method: "BANK_TRANSFER",
      providerRef: `POS365:${verified.remoteOrderId}`,
      note: source === "AUTO"
        ? `POS365 tự ghi nhận đã nhận đúng tổng đơn ${verified.receivedAmount.toLocaleString("vi-VN")} ₫; GEME tự đối soát.`
        : `POS365 xác nhận đã nhận đúng tổng đơn ${verified.receivedAmount.toLocaleString("vi-VN")} ₫.`,
      idempotencyKey,
    }, idempotencyKey, "POS365");
  }

  async recordOrderPayment(
    id: string,
    actor: { id: string | null; correlationId?: string },
    input: Input,
    idempotencyHeader?: string,
    verifiedBy: "MANUAL" | "POS365" | "SEPAY" = "MANUAL",
    providerOccurredAt?: Date | null,
  ) {
    const amount = Number(input.amount);
    const method = enumValue(input.method, ["BANK_TRANSFER", "MOMO", "CREDIT_CARD", "OTHER"], "");
    const providerRef = typeof input.providerRef === "string" ? input.providerRef.trim() : "";
    const note = typeof input.note === "string" ? input.note.trim() : "";
    const idempotencyKey = String(idempotencyHeader || input.idempotencyKey || "").trim();
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException("Số tiền thu phải là số nguyên đồng lớn hơn 0.");
    if (!method) throw new BadRequestException("Chọn phương thức thu tiền hợp lệ; COD được đối soát riêng.");
    if (providerRef.length < 4 || providerRef.length > 160) throw new BadRequestException("Cần mã giao dịch hoặc chứng từ thu thực tế từ 4 đến 160 ký tự.");
    if (note.length < 5 || note.length > 1000) throw new BadRequestException("Ghi chú khoản thu cần từ 5 đến 1.000 ký tự.");
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) throw new BadRequestException("Thiếu Idempotency-Key hợp lệ cho khoản thu.");
    try {
      const order = await retrySerializationConflict(() => this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${id}::uuid FOR UPDATE`;
        const current = await tx.order.findUnique({ where: { id }, include: { payments: { orderBy: { createdAt: "asc" } } } });
        if (!current) throw new NotFoundException("Không tìm thấy đơn hàng.");
        if (current.qrPaymentExpiresAt && verifiedBy === "SEPAY") {
          const occurredAt = providerOccurredAt instanceof Date && Number.isFinite(providerOccurredAt.getTime()) ? providerOccurredAt : null;
          if (!occurredAt || !current.qrPaymentStartedAt || occurredAt < current.qrPaymentStartedAt || occurredAt > current.qrPaymentExpiresAt) {
            throw new ConflictException("Giao dịch QR nằm ngoài thời hạn thanh toán 15 phút; GEME chưa tự xác nhận và cần kiểm tra thủ công.");
          }
        }
        if (current.qrPaymentExpiresAt && verifiedBy === "POS365" && current.qrPaymentExpiresAt <= new Date()) {
          throw new ConflictException("Đã hết 15 phút thanh toán QR; POS365 chưa được dùng để tự xác nhận đơn này.");
        }
        if (method === "BANK_TRANSFER" && current.status !== "CANCELLED" && verifiedBy === "MANUAL") {
          throw new BadRequestException("Chuyển khoản chỉ được xác nhận sau khi POS365 ghi nhận đúng mã đơn và đủ tổng tiền. Hãy dùng nút “Kiểm tra POS365 & xác nhận”.");
        }
        const replay = await tx.payment.findUnique({ where: { idempotencyKey } });
        if (replay) {
          if (replay.orderId !== id || Number(replay.amount) !== amount || replay.method !== method || replay.providerRef !== providerRef || replay.recordingNote !== note) {
            throw new ConflictException("Idempotency-Key đã được dùng cho một khoản thu khác.");
          }
          return tx.order.findUniqueOrThrow({ where: { id }, include: { items: true, payments: { include: { refunds: true }, orderBy: { createdAt: "asc" } }, customer: true } });
        }
        if (current.shippingProvider === "VIETTEL_POST" && ["IN_TRANSIT", "DELIVERED", "RETURNING"].includes(String(current.carrierShipmentStatus || "")) && method === "COD") {
          throw new BadRequestException("Khoản COD do hãng thu phải được ghi nhận qua bảng kê đối soát.");
        }
        const captured = current.payments
          .filter((payment: any) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status))
          .reduce((sum: number, payment: any) => sum + Number(payment.amount), 0);
        const remaining = Math.max(0, Number(current.totalAmount) - captured);
        if (amount > remaining) throw new ConflictException(`Khoản thu vượt số dư còn lại ${remaining} ₫.`);
        if (!remaining) throw new ConflictException("Đơn đã thu đủ tiền.");

        const now = new Date();
        const pending = current.payments.find((payment: any) => payment.status === "PENDING");
        const shared = { orderId: id, idempotencyKey, method: method as any, status: "PAID" as any, amount, providerRef, paidAt: now, recordedByAdminId: actor.id || null, recordingNote: note };
        if (pending && Number(pending.amount) < amount) throw new ConflictException("Số dư trên giao dịch chờ không khớp với số dư đơn. Hãy kiểm tra sổ thanh toán trước khi ghi thêm.");
        if (pending && Number(pending.amount) === amount) {
          await tx.payment.update({ where: { id: pending.id }, data: { ...shared } });
        } else {
          if (pending) await tx.payment.update({ where: { id: pending.id }, data: { amount: Number(pending.amount) - amount, ...(current.status === "CANCELLED" ? { status: "FAILED" as any } : {}) } });
          await tx.payment.create({ data: shared });
        }
        // A late transfer for an expired/cancelled order is recorded for finance
        // follow-up only. The released stock is never reserved again.
        if (current.status !== "CANCELLED") {
          await tx.order.update({ where: { id }, data: { inventoryReservationExpiresAt: null } });
          await tx.inventoryReservation.updateMany({ where: { orderId: id, status: "ACTIVE" }, data: { expiresAt: null } });
        }
        const totalCapturedAfter = captured + amount;
        const customer = current.status !== "CANCELLED" && totalCapturedAfter >= Number(current.totalAmount)
          ? await ensureCustomerForPaidOrder(tx, current)
          : null;
        const paymentCompleted = current.status === "PENDING_PAYMENT" && totalCapturedAfter >= Number(current.totalAmount);
        const result = await tx.order.update({
          where: { id },
          data: {
            ...(paymentCompleted ? { status: "PENDING_CONFIRMATION" as any } : {}),
            ...(customer && !current.customerId ? { customer: { connect: { id: customer.id } } } : {}),
            ...(customer && this.pos365.isSyncEnabled() && verifiedBy !== "POS365" ? { pos365SyncStatus: "PENDING", pos365SyncNextAttemptAt: now, pos365SyncError: null } : {}),
          },
          include: { items: true, payments: { include: { refunds: true }, orderBy: { createdAt: "asc" } }, customer: true },
        });
        if (current.status !== "CANCELLED" && totalCapturedAfter >= Number(current.totalAmount)) {
          await this.loyalty.settleReservation(tx, id);
          await this.loyalty.awardIfFullyPaid(tx, result);
        }
        await tx.auditLog.create({ data: {
          adminId: actor.id || null,
          correlationId: actor.correlationId,
          action: current.status === "CANCELLED" ? "LATE_PAYMENT_RECORDED_FOR_REFUND" : "ORDER_PAYMENT_RECORDED",
          entityType: "ORDER", entityId: id,
          before: { capturedAmount: captured, remainingAmount: remaining, status: current.status },
          after: { amount, method, providerRef, idempotencyKey, note, capturedAmount: totalCapturedAfter, remainingAmount: remaining - amount, latePayment: current.status === "CANCELLED", ...(paymentCompleted ? { orderStatus: "PENDING_CONFIRMATION" } : {}) },
        } });
        if (paymentCompleted) await tx.adminNotification.create({ data: {
          type: "ORDER_STATUS_CHANGED",
          title: "Đơn hàng đã thanh toán",
          message: `Đơn ${current.code} đã nhận đủ ${Number(current.totalAmount).toLocaleString("vi-VN")} ₫ và đang chờ Admin xác nhận.`,
          entityType: "ORDER",
          entityId: current.id,
        } });
        return result;
      }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 }));
      if (verifiedBy !== "POS365" && order.status !== "CANCELLED" && this.pos365.isSyncEnabled() && Number(order.payments.filter((payment: any) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status)).reduce((sum: number, payment: any) => sum + Number(payment.amount), 0)) >= Number(order.totalAmount)) {
        void this.pos365.queueOrderSync(order.id).catch((error) => this.logger.warn(`Không thể đánh thức hàng đợi POS365 cho đơn ${order.code}.`, error));
      }
      return order;
    } catch (error: any) {
      if (error?.code === "P2002") {
        const prior = await this.prisma.payment.findUnique({ where: { idempotencyKey } });
        if (prior && prior.orderId === id && Number(prior.amount) === amount && prior.method === method && prior.providerRef === providerRef && prior.recordingNote === note) return this.prisma.order.findUnique({ where: { id }, include: { items: true, payments: { include: { refunds: true }, orderBy: { createdAt: "asc" } }, customer: true } });
        if (prior) throw new ConflictException("Idempotency-Key đã được dùng cho một khoản thu khác.");
      }
      if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy đơn hàng.");
      throw error;
    }
  }

  private async activeStorePromotions(client: any, now = new Date()): Promise<CheckoutPromotion[]> {
    return loadActiveStorePromotions(client, now);
  }

  async quoteOrder(input: Input, authenticatedCustomerId?: string) {
    const items = Array.isArray(input.items) ? input.items : [];
    if (!items.length) throw new BadRequestException("Đơn hàng cần ít nhất một sản phẩm.");
    const visibility = await this.storefrontProductVisibilityWhere();
    return this.prisma.$transaction(async (tx) => {
      const promotions = await this.activeStorePromotions(tx);
      const requestedStock = new Map<string, number>();
      const requestedSphereByProduct = new Map<string, { count: number; kg: number; availableCount: number; availableKg: number }>();
      const quotedItems: Array<Record<string, unknown>> = [];
      let subtotal = 0;
      let discountAmount = 0;
      for (const line of items) {
        const product = await tx.product.findFirst({
          where: {
            OR: [{ id: String(line.productId || "") }, { sku: String(line.sku || "") }],
            status: "ACTIVE",
            AND: visibility.AND,
          },
          include: {
            category: true,
            variants: { orderBy: { sortOrder: "asc" } },
            sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, weightKg: true, price: true, imageUrls: true, status: true } },
            _count: { select: { sphereItems: true } },
          },
        });
        if (!product) throw new BadRequestException("Một sản phẩm trong giỏ không còn khả dụng.");
        if (product.kind === "GEMSTONE" && product.isPremiumGemstone) throw new BadRequestException(`Sản phẩm đá quý cao cấp ${product.name} chỉ nhận yêu cầu tư vấn, không đặt trực tiếp qua giỏ hàng.`);
        const variant = line.variantId ? product.variants.find((item: any) => item.id === String(line.variantId)) : null;
        if (line.variantId && !variant) throw new BadRequestException(`Phiên bản của ${product.name} không còn khả dụng.`);
        if (product.variants.length && !variant) throw new BadRequestException(`Chọn phiên bản cụ thể cho ${product.name}.`);
        const hasWeightItems = Number(product._count?.sphereItems) > 0;
        if (hasWeightItems && !physicalSphereInventoryMatches(product)) throw new ConflictException(`Tồn số lượng và kg của ${product.name} chưa khớp danh sách từng món. GEME cần kiểm tra kho trước khi nhận đơn.`);
        const sphereItem = line.sphereItemId ? product.sphereItems.find((item: any) => item.id === String(line.sphereItemId)) : null;
        if (hasWeightItems && !line.sphereItemId) throw new BadRequestException(`Chọn quả cụ thể theo khối lượng cho ${product.name}.`);
        if (line.sphereItemId && !sphereItem) throw new BadRequestException(`Quả đã chọn của ${product.name} không còn tồn kho.`);
        if (sphereItem && (Number(sphereItem.weightKg) <= 0 || Number(sphereItem.price) <= 0 || !sphereItem.imageUrls?.length)) throw new BadRequestException(`Quả ${product.name} chưa đủ kg, giá hoặc ảnh để bán.`);
        const quantity = Number(line.quantity);
        if (sphereItem && quantity !== 1) throw new BadRequestException(`Mỗi quả ${product.name} chỉ được đặt một lần.`);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new BadRequestException("Số lượng mỗi dòng phải từ 1 đến 99.");
        const requestedWeight = line.quantityKg == null ? null : Number(line.quantityKg);
        if (sphereItem && requestedWeight != null && Math.abs(requestedWeight - Number(sphereItem.weightKg)) > 0.0005) throw new BadRequestException(`Khối lượng quả ${product.name} vừa thay đổi. Hãy tải lại trang.`);
        if (sphereItem && (product.stock < 1 || Number(product.stockKg) < Number(sphereItem.weightKg))) throw new BadRequestException(`Tồn số lượng hoặc tổng kg của ${product.name} không khớp. Vui lòng liên hệ GEME.`);
        const stockKey = sphereItem ? `${product.id}:sphere:${sphereItem.id}` : `${product.id}:${variant?.id || "base"}`;
        const requested = (requestedStock.get(stockKey) || 0) + quantity;
        const available = sphereItem ? 1 : variant ? variant.stock : product.stock;
        if (requested > available) throw new BadRequestException(`Không đủ tồn kho cho ${product.name}${variant ? ` (${variantDisplayLabel(variant)})` : ""}.`);
        requestedStock.set(stockKey, requested);
        if (sphereItem) {
          const aggregate = requestedSphereByProduct.get(product.id) || { count: 0, kg: 0, availableCount: product.stock, availableKg: Number(product.stockKg) || 0 };
          aggregate.count += quantity;
          aggregate.kg += Number(sphereItem.weightKg) * quantity;
          requestedSphereByProduct.set(product.id, aggregate);
        }
        const priceProduct = sphereItem ? { ...product, price: sphereItem.price, originalPrice: null } : product;
        const pricing = calculateCheckoutPrice(priceProduct, variant, getCheckoutPromotionValue(product, promotions));
        if (pricing.listedUnitPrice <= 0) throw new BadRequestException(`Sản phẩm ${product.name} chưa có giá bán.`);
        const lineTotal = pricing.saleUnitPrice * quantity;
        const lineDiscount = pricing.promotionDiscountPerUnit * quantity;
        subtotal += pricing.listedUnitPrice * quantity;
        discountAmount += lineDiscount;
        quotedItems.push({
          productId: product.id,
          variantId: variant?.id || null,
          sphereItemId: sphereItem?.id || null,
          quantityKg: sphereItem ? Number(sphereItem.weightKg) : null,
          weightKg: sphereItem ? Number(sphereItem.weightKg) : null,
          productName: product.name,
          productSku: variant?.sku || product.sku,
          quality: variant?.quality || null,
          beadSize: variant?.beadSize || null,
          carat: variant?.carat == null ? null : Number(variant.carat),
          gemstoneQuality: variant?.gemstoneQuality || null,
          quantity,
          unitPrice: pricing.listedUnitPrice,
          saleUnitPrice: pricing.saleUnitPrice,
          lineDiscount,
          lineTotal,
          stock: available,
        });
      }
      for (const [productId, requested] of requestedSphereByProduct) {
        if (requested.count > requested.availableCount || requested.kg - requested.availableKg > 0.0005) {
          const product = await tx.product.findUnique({ where: { id: productId }, select: { name: true } });
          throw new BadRequestException(`Không đủ số quả hoặc kg tồn kho của ${product?.name || "sản phẩm"}.`);
        }
      }
      const shippingFee = Math.max(0, Number(input.shippingFee) || 0);
      const loyalty = await this.loyalty.preview(tx, authenticatedCustomerId, subtotal - discountAmount, input.loyaltyPointsToRedeem);
      return { subtotal, discountAmount, loyaltyPointsRedeemed: loyalty.pointsToRedeem, loyaltyDiscountAmount: loyalty.discountAmount, loyalty, shippingFee, totalAmount: subtotal - discountAmount - loyalty.discountAmount + shippingFee, items: quotedItems };
    });
  }

  async startCustomerQrPayment(customerIdInput: string, codeInput: string) {
    const customerId = String(customerIdInput || "").trim();
    const code = String(codeInput || "").trim();
    if (!customerId || !code || code.length > 40) throw new BadRequestException("Mã đơn thanh toán không hợp lệ.");
    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "code" = ${code} AND "customer_id" = ${customerId}::uuid FOR UPDATE`;
      const order = await tx.order.findFirst({
        where: { code, customerId },
        include: { payments: { orderBy: { createdAt: "asc" } } },
      });
      if (!order) throw new NotFoundException("Không tìm thấy đơn hàng.");
      if (order.status !== "PENDING_PAYMENT") throw new ConflictException("Đơn này không còn ở trạng thái chờ thanh toán.");
      if (order.payments[0]?.method !== "BANK_TRANSFER") throw new BadRequestException("Đơn này không dùng chuyển khoản ngân hàng.");
      if (order.payments.some((payment) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status))) {
        throw new ConflictException("Đơn đã có thanh toán được ghi nhận.");
      }
      if (order.qrPaymentExpiresAt) {
        if (order.qrPaymentExpiresAt <= now) throw new ConflictException("Đã hết 15 phút thanh toán QR; đơn đang được tự hủy.");
        return { orderCode: order.code, paymentStartedAt: order.qrPaymentStartedAt, paymentExpiresAt: order.qrPaymentExpiresAt, serverNow: now };
      }
      if (order.inventoryReservationExpiresAt && order.inventoryReservationExpiresAt <= now) {
        throw new ConflictException("Thời gian giữ hàng đã hết; đơn đang được tự hủy.");
      }

      const window = getQrPaymentWindow(now);
      await tx.order.update({
        where: { id: order.id },
        data: {
          qrPaymentStartedAt: window.startedAt,
          qrPaymentExpiresAt: window.expiresAt,
          inventoryReservationExpiresAt: window.expiresAt,
        },
      });
      await tx.inventoryReservation.updateMany({
        where: { orderId: order.id, status: "ACTIVE" },
        data: { expiresAt: window.expiresAt },
      });
      await tx.auditLog.create({ data: {
        action: "ORDER_QR_PAYMENT_STARTED",
        entityType: "ORDER",
        entityId: order.id,
        before: { inventoryReservationExpiresAt: order.inventoryReservationExpiresAt?.toISOString() ?? null },
        after: { paymentStartedAt: window.startedAt.toISOString(), paymentExpiresAt: window.expiresAt.toISOString(), durationMinutes: 15 },
      } });
      return { orderCode: order.code, paymentStartedAt: window.startedAt, paymentExpiresAt: window.expiresAt, serverNow: now };
    }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 30_000 });
  }

  private async ensureOrderCustomerForIdentity(tx: any, identity: AegisCustomerIdentity) {
    const email = identity.email.trim().toLowerCase();
    const linked = await tx.customer.findUnique({ where: { authSubjectId: identity.id } });
    if (linked) return linked;
    const byEmail = email ? await tx.customer.findUnique({ where: { email } }) : null;
    if (byEmail) {
      if (byEmail.authSubjectId && byEmail.authSubjectId !== identity.id) {
        throw new ConflictException("Email tài khoản đã được liên kết với hồ sơ khách hàng khác.");
      }
      const updated = await tx.customer.updateMany({
        where: { id: byEmail.id, authSubjectId: null },
        data: { authSubjectId: identity.id, name: identity.name },
      });
      if (updated.count !== 1) {
        const current = await tx.customer.findUnique({ where: { id: byEmail.id } });
        if (current?.authSubjectId === identity.id) return current;
        throw new ConflictException("Email tài khoản đã được liên kết với hồ sơ khách hàng khác.");
      }
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: byEmail.id } });
      await tx.adminNotification.create({ data: {
        type: "CUSTOMER_REGISTERED", title: "Khách hàng mới đăng ký",
        message: `${customer.name} (${customer.email || email}) vừa liên kết tài khoản GEME.`,
        entityType: "CUSTOMER", entityId: customer.id,
      } });
      return customer;
    }
    const customer = await tx.customer.create({ data: {
      authSubjectId: identity.id, name: identity.name, email: email || null, status: "ACTIVE",
    } });
    await tx.adminNotification.create({ data: {
      type: "CUSTOMER_REGISTERED", title: "Khách hàng mới đăng ký",
      message: `${customer.name} (${customer.email || "tài khoản GEME"}) vừa tạo hồ sơ.`,
      entityType: "CUSTOMER", entityId: customer.id,
    } });
    return customer;
  }

  private async hasRegisteredCustomerContact(tx: any, phone: string | null, email: string | null) {
    const digits = String(phone || "").replace(/\D/g, "");
    const normalizedPhone = digits.startsWith("0084") && digits.length === 13
      ? `0${digits.slice(4)}`
      : digits.startsWith("84") && digits.length === 11
        ? `0${digits.slice(2)}`
        : digits || null;
    const normalizedEmail = String(email || "").trim().toLowerCase() || null;
    if (!normalizedPhone && !normalizedEmail) return false;
    const rows = await tx.$queryRaw<Array<{ matched: boolean }>>`
      SELECT EXISTS (
        SELECT 1
        FROM customers c
        WHERE c.auth_subject_id IS NOT NULL
          AND (
            (${normalizedPhone}::text IS NOT NULL AND
              CASE
                WHEN REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') ~ '^0084[0-9]{9}$' THEN '0' || SUBSTRING(REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') FROM 5)
                WHEN REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') ~ '^84[0-9]{9}$' THEN '0' || SUBSTRING(REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g') FROM 3)
                ELSE REGEXP_REPLACE(COALESCE(c.phone, ''), '[^0-9]', '', 'g')
              END = ${normalizedPhone})
            OR (${normalizedEmail}::text IS NOT NULL AND LOWER(BTRIM(COALESCE(c.email, ''))) = ${normalizedEmail})
          )
      ) AS matched
    `;
    return rows[0]?.matched === true;
  }

  async createOrder(input: Input, authenticatedCustomerId?: string, trustedStoreSale = false, idempotencyKeyInput?: string, authenticatedIdentity?: AegisCustomerIdentity) {
    const items = Array.isArray(input.items) ? input.items : [];
    if (!items.length) throw new BadRequestException("Đơn hàng cần ít nhất một sản phẩm.");
    const requestedChannel = String(input.salesChannel || input.channel || "").trim().toUpperCase();
    const salesChannel = !trustedStoreSale
      ? "WEBSITE"
      : requestedChannel === "STORE" || requestedChannel === "DIRECT" || !requestedChannel
        ? "DIRECT"
        : /^[A-Z0-9_-]{2,40}$/.test(requestedChannel) ? requestedChannel : "DIRECT";
    const storeSale = salesChannel === "DIRECT";
    const method = enumValue(input.paymentMethod, ["COD", "BANK_TRANSFER", "MOMO", "CREDIT_CARD", "OTHER"], "COD");
    const { qrPayment, paid } = getOrderPaymentFlags({
      storeSale,
      method,
      requestedQrPayment: input.qrPayment === true,
      requestedPaid: input.paid === true,
    });
    const offlineClientOrderId = trustedStoreSale ? String(input.offlineClientOrderId || "").trim().toLowerCase() : "";
    const offlineCreatedAtInput = trustedStoreSale && offlineClientOrderId ? new Date(String(input.offlineCreatedAt || "")) : null;
    const isOfflineQueuedOrder = Boolean(offlineClientOrderId && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(offlineClientOrderId));
    if (offlineClientOrderId && !isOfflineQueuedOrder) throw new BadRequestException("Mã đơn POS offline không hợp lệ.");
    if (isOfflineQueuedOrder && (!offlineCreatedAtInput || !Number.isFinite(offlineCreatedAtInput.getTime()) || offlineCreatedAtInput.getTime() > Date.now() + 5 * 60_000)) throw new BadRequestException("Thời điểm tạo đơn POS offline không hợp lệ.");
    const orderStartedAt = isOfflineQueuedOrder ? offlineCreatedAtInput! : new Date();
    const qrPaymentWindow = qrPayment ? getQrPaymentWindow(orderStartedAt) : null;
    const inventoryReservationExpiresAt = qrPaymentWindow?.expiresAt ?? getInventoryReservationExpiry(method, paid, orderStartedAt);
    const code = isOfflineQueuedOrder ? `OFF-${offlineClientOrderId.replace(/-/g, "").toUpperCase()}` : `GME-${orderStartedAt.getTime().toString(36).toUpperCase()}-${randomUUID().slice(0, 5).toUpperCase()}`;
    const customerId = String(authenticatedCustomerId || input.customerId || "");
    const idempotencyKey = String(idempotencyKeyInput || "").trim();
    if (!idempotencyKey) throw new BadRequestException("Thiếu mã chống tạo đơn trùng. Hãy tải lại màn hình rồi thử lại.");
    if (idempotencyKey && !/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) throw new BadRequestException("Mã chống tạo đơn trùng không hợp lệ.");
    const idempotencyRequestHash = idempotencyKey ? createHash("sha256").update(JSON.stringify({
      customerId: authenticatedIdentity?.id || customerId,
      customerName: input.customerName,
      phone: input.phone,
      email: input.email,
      shippingAddress: input.shippingAddress,
      shippingLatitude: input.shippingLatitude ?? null,
      shippingLongitude: input.shippingLongitude ?? null,
      note: input.note,
      paymentMethod: method,
      qrPayment,
      salesChannel,
      paid: input.paid === true,
      loyaltyPointsToRedeem: input.loyaltyPointsToRedeem ?? 0,
      discountAmount: input.discountAmount ?? null,
      shippingFee: input.shippingFee ?? null,
      shippingMethod: input.shippingMethod ?? null,
      expectedTotalAmount: input.expectedTotalAmount,
      items: items.map((line: Input) => ({ productId: line.productId, variantId: line.variantId, sphereItemId: line.sphereItemId || null, quantityKg: line.quantityKg ?? null, sku: line.sku, quantity: line.quantity })),
    })).digest("hex") : null;
    const findIdempotentOrder = async (client: any) => idempotencyKey
      ? client.order.findUnique({ where: { idempotencyKey }, include: { items: true, payments: true, customer: true } })
      : null;
    const verifyIdempotentOrder = (existing: any) => {
      if (existing && existing.idempotencyRequestHash !== idempotencyRequestHash) {
        throw new ConflictException("Mã yêu cầu đã được dùng cho một nội dung đặt hàng khác. Tải lại trang để tạo mã mới.");
      }
      return existing;
    };
    const priorOrder = verifyIdempotentOrder(await findIdempotentOrder(this.prisma));
    if (priorOrder) return priorOrder;
    const changedProductIds = new Set<string>();
    let created = false;
    let order: any;
    try {
    order = await this.prisma.$transaction(async (tx) => {
      const existing = verifyIdempotentOrder(await findIdempotentOrder(tx));
      if (existing) return existing;
      const customer = customerId
        ? await tx.customer.findUnique({ where: { id: customerId } })
        : authenticatedIdentity
          ? await this.ensureOrderCustomerForIdentity(tx, authenticatedIdentity)
          : null;
      if (customerId && !customer) throw new BadRequestException("Không tìm thấy hồ sơ khách hàng đã chọn.");
      const marketingSession = !storeSale && typeof input.marketingSessionId === "string"
        ? await tx.marketingSession.findUnique({ where: { id: input.marketingSessionId }, select: { id: true } })
        : null;
      const loyaltyPointsToRedeem = storeSale ? 0 : Number(input.loyaltyPointsToRedeem) || 0;
      if (loyaltyPointsToRedeem > 0) {
        if (!customer) throw new BadRequestException("Đăng nhập GEME để sử dụng điểm thưởng.");
        await tx.$queryRaw`SELECT "id" FROM "customers" WHERE "id" = ${customer.id}::uuid FOR UPDATE`;
      }
      const promotions = storeSale ? [] : await this.activeStorePromotions(tx);
      const orderVisibility = storeSale ? null : await this.storefrontProductVisibilityWhere();
      const offlineReserveSetting = storeSale ? null : await tx.siteSetting.findUnique({ where: { key: "pos.offlineStockReserves" }, select: { value: true } });
      const offlineReserves = ((offlineReserveSetting?.value as any)?.reserves || {}) as Record<string, unknown>;
      const reserveForSku = (sku: string | null | undefined) => Math.max(0, Math.floor(Number(sku ? offlineReserves[sku] : 0) || 0));
      const placedItems: Array<{ productId: string; variantId: string | null; sphereItemId: string | null; productName: string; productSku: string; shape: string | null; quality: string | null; beadSize: string | null; carat: number | null; gemstoneQuality: string | null; quantity: number; quantityKg: number | null; unitPrice: number; lineTotal: number }> = [];
      const outboundItems = new Map<string, {
        productId: string;
        variantId: string | null;
        productName: string;
        productSku: string;
        variantLabel: string | null;
        categoryName: string | null;
        stoneName: string | null;
        kind: string;
        quantity: number;
        sphereItemId: string | null;
        quantityKg: number | null;
        unitPrice: number;
        lineTotal: number;
      }>();
      for (const line of items) {
        const product = await tx.product.findFirst({
          where: {
            OR: [{ id: String(line.productId || "") }, { sku: String(line.sku || "") }],
            status: storeSale ? { not: "ARCHIVED" } : "ACTIVE",
            ...(orderVisibility ? { AND: orderVisibility.AND } : {}),
          },
          include: {
            category: true, materialOption: true, gemstoneType: true,
            variants: { orderBy: { sortOrder: "asc" } },
            sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, weightKg: true, price: true, imageUrls: true, status: true } },
            _count: { select: { sphereItems: true } },
          },
        });
        if (!product) throw new BadRequestException("Một sản phẩm trong giỏ không còn khả dụng.");
        if (product.kind === "GEMSTONE" && product.isPremiumGemstone && !storeSale) throw new BadRequestException(`Sản phẩm đá quý cao cấp ${product.name} chỉ nhận yêu cầu tư vấn, không đặt trực tiếp qua giỏ hàng.`);
        const variant = line.variantId ? product.variants.find((item: any) => item.id === String(line.variantId)) : null;
        if (line.variantId && !variant) throw new BadRequestException(`Phiên bản của ${product.name} không còn khả dụng.`);
        if (product.variants.length && !variant) throw new BadRequestException(`Chọn phiên bản cụ thể cho ${product.name}.`);
        const hasWeightItems = Number(product._count?.sphereItems) > 0;
        if (hasWeightItems && !physicalSphereInventoryMatches(product)) throw new ConflictException(`Tồn số lượng và kg của ${product.name} chưa khớp danh sách từng món. GEME cần kiểm tra kho trước khi nhận đơn.`);
        const sphereItem = line.sphereItemId ? product.sphereItems.find((item: any) => item.id === String(line.sphereItemId)) : null;
        if (hasWeightItems && !line.sphereItemId) throw new BadRequestException(`Chọn quả cụ thể theo khối lượng cho ${product.name}.`);
        if (line.sphereItemId && !sphereItem) throw new BadRequestException(`Quả đã chọn của ${product.name} không còn tồn kho.`);
        if (sphereItem && (Number(sphereItem.weightKg) <= 0 || Number(sphereItem.price) <= 0 || !sphereItem.imageUrls?.length)) throw new BadRequestException(`Quả ${product.name} chưa đủ kg, giá hoặc ảnh để bán.`);
        const quantity = Number(line.quantity);
        if (sphereItem && quantity !== 1) throw new BadRequestException(`Mỗi quả ${product.name} chỉ được đặt một lần.`);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new BadRequestException("Số lượng mỗi dòng phải từ 1 đến 99.");
        if (!storeSale) {
          if (sphereItem) {
            const reserveCount = reserveForSku(product.sku);
            const heldItems = reserveCount ? product.sphereItems.slice(-reserveCount) : [];
            if (heldItems.some((item: any) => item.id === sphereItem.id)) throw new ConflictException(`Món ${product.name} được giữ riêng cho POS offline.`);
            if (product.sphereItems.length - reserveCount < 1) throw new ConflictException(`Tồn ${product.name} đang được giữ cho POS offline.`);
          } else if (variant) {
            const variantReserve = reserveForSku(variant.sku);
            const productReserve = product.variants.reduce((sum: number, row: any) => sum + reserveForSku(row.sku), 0);
            if (variant.stock < variantReserve + quantity || product.stock < productReserve + quantity) {
              throw new ConflictException(`Tồn SKU ${variant.sku || product.sku} có phần dự phòng cho POS offline; vui lòng giảm số lượng.`);
            }
          } else {
            const reserve = reserveForSku(product.sku);
            if (product.stock < reserve + quantity) throw new ConflictException(`Tồn SKU ${product.sku} có ${reserve} sản phẩm dự phòng cho POS offline; vui lòng giảm số lượng.`);
          }
        }
        const weightKg = sphereItem ? Number(sphereItem.weightKg) : null;
        const requestedWeightKg = line.quantityKg == null ? null : Number(line.quantityKg);
        if (sphereItem && requestedWeightKg != null && Math.abs(requestedWeightKg - weightKg!) > 0.0005) throw new BadRequestException(`Khối lượng quả ${product.name} vừa thay đổi. Hãy tải lại trang.`);
        if (sphereItem && (product.stock < 1 || Number(product.stockKg) < weightKg!)) throw new BadRequestException(`Tồn số lượng hoặc tổng kg của ${product.name} không khớp. Vui lòng liên hệ GEME.`);
        const promotionValue = storeSale ? 0 : getCheckoutPromotionValue(product, promotions);
        const priceProduct = sphereItem ? { ...product, price: sphereItem.price, originalPrice: null } : product;
        const pricing = calculateCheckoutPrice(priceProduct, variant, promotionValue);
        const unitPrice = pricing.listedUnitPrice;
        const lineTotal = pricing.saleUnitPrice * quantity;
        if (!unitPrice) throw new BadRequestException(`Sản phẩm ${product.name} chưa có giá bán.`);
        const variantLabel = sphereItem ? `${product.sphereQuality || "Vật phẩm"} · ${weightKg} kg` : variantDisplayLabel(variant);
        // Hold stock for unpaid counter orders too. Payment and inventory issue
        // are separate events; a later payment must not be the first stock check.
        const shouldReserveInventory = true;
        if (shouldReserveInventory) {
          let stockBefore: number;
          let stockAfter: number;
          let stockBeforeKg: number | null = null;
          let stockAfterKg: number | null = null;
          if (sphereItem) {
            const claimed = await tx.productSphereItem.updateMany({ where: { id: sphereItem.id, productId: product.id, status: "AVAILABLE" }, data: { status: paid ? "SOLD" : "RESERVED" } });
            if (claimed.count !== 1) throw new BadRequestException(`Quả ${weightKg} kg của ${product.name} vừa được người khác mua.`);
            const updatedProduct = await tx.product.updateMany({ where: { id: product.id, stock: { gte: 1 }, stockKg: { gte: weightKg! } }, data: { stock: { decrement: 1 }, stockKg: { decrement: weightKg! } } });
            if (updatedProduct.count !== 1) throw new BadRequestException(`Tồn số lượng hoặc tổng kg của ${product.name} vừa thay đổi. Tải lại và thử lại.`);
            const freshProduct = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true, stockKg: true } });
            stockAfter = freshProduct.stock;
            stockBefore = stockAfter + 1;
            stockAfterKg = Number(freshProduct.stockKg);
            stockBeforeKg = stockAfterKg + weightKg!;
            await tx.product.update({ where: { id: product.id }, data: { soldOutAt: stockAfter > 0 && stockAfterKg > 0 ? null : product.soldOutAt ?? new Date() } });
          } else if (variant) {
            const variantReserve = storeSale ? 0 : reserveForSku(variant.sku);
            const productReserve = storeSale ? 0 : product.variants.reduce((sum: number, row: any) => sum + reserveForSku(row.sku), 0);
            const updatedVariant = await tx.productPriceVariant.updateMany({ where: { id: variant.id, productId: product.id, stock: { gte: quantity + variantReserve } }, data: { stock: { decrement: quantity } } });
            if (updatedVariant.count !== 1) throw new BadRequestException(`Tồn kho ${product.name} (${variantLabel}) vừa thay đổi hoặc không đủ. Tải lại và thử lại.`);
            const freshVariant = await tx.productPriceVariant.findUniqueOrThrow({ where: { id: variant.id }, select: { stock: true } });
            stockAfter = freshVariant.stock;
            stockBefore = stockAfter + quantity;
            const updatedProduct = await tx.product.updateMany({ where: { id: product.id, stock: { gte: quantity + productReserve } }, data: { stock: { decrement: quantity } } });
            if (updatedProduct.count !== 1) throw new BadRequestException(`Tồn kho tổng của ${product.name} vừa thay đổi hoặc không đủ. Tải lại và thử lại.`);
          } else {
            const productReserve = storeSale ? 0 : reserveForSku(product.sku);
            const updatedProduct = await tx.product.updateMany({ where: { id: product.id, stock: { gte: quantity + productReserve } }, data: { stock: { decrement: quantity } } });
            if (updatedProduct.count !== 1) throw new BadRequestException(`Tồn kho ${product.name} vừa thay đổi hoặc không đủ. Tải lại và thử lại.`);
            const freshProduct = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true } });
            stockAfter = freshProduct.stock;
            stockBefore = stockAfter + quantity;
          }
          if (!sphereItem) {
            await tx.product.updateMany({ where: { id: product.id, stock: 0 }, data: { soldOutAt: product.soldOutAt ?? new Date() } });
            await tx.product.updateMany({ where: { id: product.id, stock: { gt: 0 } }, data: { soldOutAt: null } });
          }
          await tx.inventoryMovement.create({ data: {
            productId: product.id, variantId: variant?.id || null, sphereItemId: sphereItem?.id || null, productName: product.name, productSku: variant?.sku || product.sku,
            variantLabel, type: "OUT", quantity, quantityKg: weightKg, stockBefore, stockAfter, stockBeforeKg, stockAfterKg, reference: code,
            note: paid ? "Đơn hàng đã thanh toán" : storeSale ? "Giữ tồn kho cho đơn tại cửa hàng" : "Giữ tồn kho cho đơn online",
          } });
          changedProductIds.add(product.id);
        }
        if (storeSale && paid) {
          const issueKey = sphereItem ? `${product.id}:sphere:${sphereItem.id}` : `${product.id}:${variant?.id || "base"}`;
          const issueLine = outboundItems.get(issueKey);
          if (issueLine) {
            issueLine.quantity += quantity;
            issueLine.quantityKg = (issueLine.quantityKg || 0) + (weightKg || 0);
            issueLine.lineTotal += unitPrice * quantity;
          } else {
            outboundItems.set(issueKey, {
              productId: product.id, variantId: variant?.id || null,
              sphereItemId: sphereItem?.id || null,
              productName: product.name, productSku: variant?.sku || product.sku, variantLabel,
              categoryName: product.category?.name || null,
              stoneName: product.kind === "GEMSTONE" ? product.gemstoneType?.name || product.materialOption?.name || null : product.materialOption?.name || null,
              kind: product.kind, quantity, quantityKg: weightKg, unitPrice, lineTotal: unitPrice * quantity,
            });
          }
        }
        placedItems.push({ productId: product.id, variantId: variant?.id || null, sphereItemId: sphereItem?.id || null, productName: product.name, productSku: variant?.sku || product.sku, shape: variant?.shape || null, quality: variant?.quality || product.sphereQuality || null, beadSize: variant?.beadSize || null, carat: variant?.carat == null ? null : Number(variant.carat), gemstoneQuality: variant?.gemstoneQuality || null, quantity, quantityKg: weightKg, unitPrice, lineTotal });
      }
      const subtotal = placedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
      const promotionDiscount = placedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity - item.lineTotal, 0);
      const discountAmount = Math.min(subtotal, Math.max(0, storeSale ? Number(input.discountAmount) || 0 : promotionDiscount));
      const loyalty = await this.loyalty.preview(tx, customer?.id, subtotal - discountAmount, loyaltyPointsToRedeem);
      const loyaltyDiscountAmount = loyalty.discountAmount;
      const shippingFee = Math.max(0, Number(input.shippingFee) || 0);
      const totalAmount = subtotal - discountAmount - loyaltyDiscountAmount + shippingFee;
      if (input.expectedTotalAmount != null && Number(input.expectedTotalAmount) !== totalAmount) {
        throw new ConflictException("Giá sản phẩm hoặc khuyến mãi vừa thay đổi. Hãy kiểm tra lại giỏ hàng trước khi đặt.");
      }
      const customerName = String(input.customerName || input.name || "").trim() || customer?.name || "";
      if (!customerName && !storeSale) throw new BadRequestException("Nhập tên khách hàng hoặc chọn hồ sơ khách hàng.");
      const customerPhone = String(input.phone || "").trim() || customer?.phone || null;
      const customerEmail = (input.email ? String(input.email).trim().toLowerCase() : "") || customer?.email || null;
      const hasRegisteredAccount = Boolean(customer?.authSubjectId)
        || await this.hasRegisteredCustomerContact(tx, customerPhone, customerEmail);
      const buyerTypeAtCheckout = authenticatedIdentity || hasRegisteredAccount
        ? "MEMBER"
        : customerPhone || customerEmail || input.salesChannelBuyerRef ? "GUEST" : "UNKNOWN";
      const orderCustomer = paid ? await ensureCustomerForPaidOrder(tx, {
        customerId: customer?.id || null,
        customerName,
        customerPhone,
        customerEmail,
        shippingAddress: String(input.shippingAddress || input.address || "").trim(),
      }) : customer;
      if (paid) {
        const issuedAt = new Date();
        const dateKey = `${issuedAt.getUTCFullYear()}${String(issuedAt.getUTCMonth() + 1).padStart(2, "0")}${String(issuedAt.getUTCDate()).padStart(2, "0")}`;
        const issueId = randomUUID();
        const issueNo = `PX${dateKey}-${issueId.slice(0, 6).toUpperCase()}`;
        const issueLines = [...outboundItems.values()];
        const totalQuantity = issueLines.reduce((sum, item) => sum + item.quantity, 0);
        const totalQuantityKg = issueLines.reduce((sum, item) => sum + (item.quantityKg || 0), 0);
        const issueTotal = issueLines.reduce((sum, item) => sum + item.lineTotal, 0);
        await tx.inventoryIssue.create({ data: {
          id: issueId, issueNo, issuedAt, reason: "ORDER", recipient: customerName || null,
          warehouseName: "Kho chính", status: "COMPLETED", note: `Mã đơn hàng: ${code}`,
          totalQuantity, totalQuantityKg, totalAmount: issueTotal,
          items: { create: issueLines },
        } });
      }
      const savedOrder = await tx.order.create({ data: {
        code,
        ...(idempotencyKey ? { idempotencyKey, idempotencyRequestHash } : {}),
        customerName, customerEmail, customerPhone,
        salesChannel,
        ...(trustedStoreSale && typeof input.salesChannelBuyerRef === "string" && input.salesChannelBuyerRef.trim()
          ? { salesChannelBuyerRef: input.salesChannelBuyerRef.trim().slice(0, 160) }
          : {}),
        buyerTypeAtCheckout,
        ...(marketingSession ? { marketingSession: { connect: { id: marketingSession.id } } } : {}),
        shippingAddress: String(input.shippingAddress || input.address || "").trim(),
        shippingLatitude: Number.isFinite(Number(input.shippingLatitude)) ? Number(input.shippingLatitude) : null,
        shippingLongitude: Number.isFinite(Number(input.shippingLongitude)) ? Number(input.shippingLongitude) : null,
        shippingMethod: storeSale ? "Bán trực tiếp tại cửa hàng" : input.shippingMethod || null,
        note: input.note || null, subtotal, discountAmount, loyaltyPointsRedeemed: loyalty.pointsToRedeem, loyaltyDiscountAmount, shippingFee, totalAmount,
        status: paid ? "DELIVERED" as any : method !== "COD" ? "PENDING_PAYMENT" as any : "PENDING_CONFIRMATION" as any,
        ...(paid ? { deliveredAt: orderStartedAt } : {}),
        ...(!paid ? { inventoryReservedAt: orderStartedAt } : {}),
        ...(!paid && inventoryReservationExpiresAt ? { inventoryReservationExpiresAt } : {}),
        ...(qrPaymentWindow ? { qrPaymentStartedAt: qrPaymentWindow.startedAt, qrPaymentExpiresAt: qrPaymentWindow.expiresAt } : {}),
        ...(paid ? { inventoryCommittedAt: new Date() } : {}),
        ...(this.pos365.isSyncEnabled() ? { pos365SyncStatus: "PENDING", pos365SyncNextAttemptAt: new Date() } : {}),
        ...(orderCustomer ? { customer: { connect: { id: orderCustomer.id } } } : {}),
        items: { create: placedItems },
        payments: { create: { method: method as any, amount: totalAmount, status: paid ? "PAID" as any : "PENDING" as any, ...(paid ? { paidAt: new Date() } : {}) } },
      }, include: { items: true, payments: true, customer: true } });
      await this.loyalty.reserve(tx, orderCustomer?.id || customer?.id || null, savedOrder.id, loyalty.pointsToRedeem, loyaltyDiscountAmount);
      if (paid) await this.loyalty.awardIfFullyPaid(tx, savedOrder);
      if (!storeSale) {
        await tx.adminNotification.create({ data: {
          type: "ORDER_CREATED",
          title: "Có đơn hàng mới",
          message: `Đơn ${savedOrder.code} từ ${savedOrder.customerName}, tổng ${Number(savedOrder.totalAmount).toLocaleString("vi-VN")} ₫.`,
          entityType: "ORDER",
          entityId: savedOrder.id,
        } });
      }
      if (!paid) {
        await tx.inventoryReservation.createMany({
          data: savedOrder.items.filter((item: any) => item.productId).map((item: any) => ({
            orderId: savedOrder.id,
            orderItemId: item.id,
            productId: item.productId,
            variantId: item.variantId,
            sphereItemId: item.sphereItemId,
            quantity: item.quantity,
            quantityKg: item.quantityKg,
            status: "ACTIVE",
            expiresAt: inventoryReservationExpiresAt,
          })),
        });
      }
      if (!storeSale && savedOrder.customerEmail) {
        await tx.orderEmailOutbox.create({ data: {
          orderId: savedOrder.id,
          eventType: "ORDER_CONFIRMATION",
          idempotencyKey: `order-confirmation:${savedOrder.id}`,
          recipient: savedOrder.customerEmail.trim().toLowerCase(),
          payload: this.orderConfirmationPayload(savedOrder),
        } });
      }
      await this.queueProductStockSync(tx, changedProductIds);
      created = true;
      return savedOrder;
    });
    } catch (error: any) {
      if (idempotencyKey) {
        const existing = verifyIdempotentOrder(await findIdempotentOrder(this.prisma));
        if (existing) return existing;
      }
      throw error;
    }
    if (!created) return order;
    for (const id of changedProductIds) this.publishCatalogChange("product", "updated", id);
    if (this.pos365.isSyncEnabled()) void this.pos365.queueOrderSync(order.id).catch((error) => this.logger.warn(`Không thể đánh thức hàng đợi POS365 cho đơn ${order.code}.`, error));
    if (!storeSale) void this.processOrderEmailOutbox();
    return order;
  }

  private orderConfirmationPayload(order: any) {
    const recipient = typeof order.customerEmail === "string" ? order.customerEmail.trim().toLowerCase() : "";
    const payment = order.payments?.[0];
    return {
      recipient,
      customerName: order.customerName || null,
      orderCode: order.code,
      placedAt: order.placedAt,
      status: order.status,
      paymentMethod: payment?.method || "OTHER",
      paymentStatus: payment?.status || null,
      shippingAddress: order.shippingAddress,
      customerPhone: order.customerPhone,
      subtotal: Number(order.subtotal),
      discountAmount: Number(order.discountAmount),
      loyaltyPointsRedeemed: Number(order.loyaltyPointsRedeemed || 0),
      loyaltyDiscountAmount: Number(order.loyaltyDiscountAmount || 0),
      shippingFee: Number(order.shippingFee),
      totalAmount: Number(order.totalAmount),
      note: order.note,
      items: order.items.map((item: any) => ({
        productName: item.productName,
        productSku: item.productSku,
        quality: item.quality,
        beadSize: item.beadSize,
        carat: item.carat,
        gemstoneQuality: item.gemstoneQuality,
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        lineTotal: Number(item.lineTotal),
      })),
    };
  }

  async processOrderEmailOutbox() {
    if (this.orderEmailOutboxRunning) return;
    this.orderEmailOutboxRunning = true;
    try {
      const now = new Date();
      const staleProcessingBefore = new Date(now.getTime() - 2 * 60_000);
      // A timeout/crash after Aegis accepted a request has an ambiguous result.
      // Stop automatic resend; an operator must verify or explicitly retry.
      await this.prisma.orderEmailOutbox.updateMany({
        where: { status: "PROCESSING", updatedAt: { lte: staleProcessingBefore } },
        data: { status: "UNKNOWN", lastError: "AEGIS_RESULT_UNKNOWN" },
      });
      const candidates = await this.prisma.orderEmailOutbox.findMany({
        where: { status: { in: ["PENDING", "FAILED"] }, nextAttemptAt: { lte: now } },
        orderBy: [{ nextAttemptAt: "asc" }, { createdAt: "asc" }],
        take: 20,
      });
      for (const candidate of candidates) await this.deliverOrderEmailOutbox(candidate);
    } finally {
      this.orderEmailOutboxRunning = false;
    }
  }

  private async deliverOrderEmailOutbox(candidate: any) {
    const claimed = await this.prisma.orderEmailOutbox.updateMany({
      where: { id: candidate.id, status: candidate.status, updatedAt: candidate.updatedAt },
      data: { status: "PROCESSING", attemptCount: { increment: 1 }, lastError: null },
    });
    if (claimed.count !== 1) return;
    const attempt = Number(candidate.attemptCount || 0) + 1;
    const apiKey = process.env.GEME_ORDER_EMAIL_API_KEY?.trim();
    if (!apiKey) {
      await this.failOrderEmailOutbox(candidate.id, attempt, "EMAIL_SERVICE_NOT_CONFIGURED");
      return;
    }
    const baseUrl = (process.env.AEGIS_ORDER_EMAIL_URL || process.env.AEGIS_AUTH_API_URL || "http://127.0.0.1:5130").trim().replace(/\/+$/, "");
    try {
      const response = await fetch(`${baseUrl}/internal/email/order-confirmation`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-GEME-Internal-Key": apiKey,
          "Idempotency-Key": candidate.idempotencyKey,
        },
        body: JSON.stringify(candidate.payload),
        signal: AbortSignal.timeout(5_000),
      });
      if (response.ok) {
        await this.prisma.orderEmailOutbox.updateMany({ where: { id: candidate.id, status: "PROCESSING" }, data: { status: "ACCEPTED", acceptedAt: new Date(), lastError: null } });
        return;
      }
      if (response.status >= 500) {
        await this.prisma.orderEmailOutbox.updateMany({ where: { id: candidate.id, status: "PROCESSING" }, data: { status: "UNKNOWN", lastError: `AEGIS_HTTP_${response.status}_RESULT_UNKNOWN` } });
        return;
      }
      await this.failOrderEmailOutbox(candidate.id, attempt, `AEGIS_HTTP_${response.status}`);
    } catch (error: any) {
      await this.prisma.orderEmailOutbox.updateMany({
        where: { id: candidate.id, status: "PROCESSING" },
        data: { status: "UNKNOWN", lastError: error?.name === "TimeoutError" || error?.name === "AbortError" ? "AEGIS_TIMEOUT_RESULT_UNKNOWN" : "AEGIS_CONNECTION_RESULT_UNKNOWN" },
      });
    }
  }

  private async failOrderEmailOutbox(id: string, attempt: number, code: string) {
    const delayMs = Math.min(60 * 60_000, 5_000 * 2 ** Math.min(Math.max(attempt - 1, 0), 10));
    await this.prisma.orderEmailOutbox.updateMany({
      where: { id, status: "PROCESSING" },
      data: { status: "FAILED", lastError: code, nextAttemptAt: new Date(Date.now() + delayMs) },
    });
  }

  async retryOrderConfirmationEmail(orderId: string) {
    const entry = await this.prisma.orderEmailOutbox.findUnique({ where: { orderId_eventType: { orderId, eventType: "ORDER_CONFIRMATION" } } });
    if (!entry) throw new NotFoundException("Không có email xác nhận đã lưu cho đơn này.");
    if (entry.status === "ACCEPTED") return entry;
    if (entry.status === "UNKNOWN") {
      const apiKey = process.env.GEME_ORDER_EMAIL_API_KEY?.trim();
      const baseUrl = (process.env.AEGIS_ORDER_EMAIL_URL || process.env.AEGIS_AUTH_API_URL || "http://127.0.0.1:5130").trim().replace(/\/+$/, "");
      if (!apiKey) throw new ConflictException("Chưa cấu hình khóa để kiểm tra trạng thái email tại Aegis; chưa gửi lại để tránh email trùng.");
      let response: Response;
      try {
        response = await fetch(`${baseUrl}/internal/email/order-confirmation/${encodeURIComponent(entry.idempotencyKey)}`, {
          headers: { "X-GEME-Internal-Key": apiKey },
          signal: AbortSignal.timeout(5_000),
        });
      } catch {
        throw new ConflictException("Chưa kiểm tra được trạng thái tại Aegis. Email chưa được gửi lại để tránh tạo bản trùng.");
      }
      if (response.ok) {
        const result = await response.json() as { status?: string };
        if (result.status === "SENT") {
          await this.prisma.orderEmailOutbox.updateMany({ where: { id: entry.id, status: "UNKNOWN" }, data: { status: "ACCEPTED", acceptedAt: new Date(), lastError: null } });
          return this.prisma.orderEmailOutbox.findUnique({ where: { id: entry.id } });
        }
        if (result.status === "UNKNOWN") throw new ConflictException("Aegis cũng đang ghi nhận kết quả chưa rõ. Cần kiểm tra trạng thái gửi ở máy chủ email trước khi thử lại.");
        throw new ConflictException("Aegis đang xử lý yêu cầu này. Email chưa được gửi lại để tránh tạo bản trùng.");
      }
      if (response.status !== 404) throw new ConflictException(`Aegis chưa xác nhận email chưa gửi (HTTP ${response.status}); chưa thử gửi lại.`);
    }
    await this.prisma.orderEmailOutbox.updateMany({ where: { id: entry.id, status: { in: ["FAILED", "PENDING", "UNKNOWN"] } }, data: { status: "PENDING", nextAttemptAt: new Date(), lastError: null } });
    void this.processOrderEmailOutbox();
    return this.prisma.orderEmailOutbox.findUnique({ where: { id: entry.id } });
  }

}
