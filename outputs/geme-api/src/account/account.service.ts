import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AegisCustomerIdentity } from "../auth/aegis-customer.guard.js";
import { MediaAssetsService } from "../media/media-assets.service.js";
import { LoyaltyService } from "../loyalty/loyalty.service.js";
import { normalizeVietnamesePhone } from "../commerce/contact-validation.js";

type Input = Record<string, unknown>;

function parseAvatarDataUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 3_000_000) {
    throw new BadRequestException("Ảnh đại diện không hợp lệ hoặc quá lớn.");
  }
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (!match) throw new BadRequestException("Ảnh đại diện chỉ nhận PNG, JPG hoặc WebP.");
  const mimeType = match[1].toLowerCase();
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) {
    throw new BadRequestException("Ảnh đại diện phải nhỏ hơn hoặc bằng 2 MB.");
  }
  const validSignature = mimeType === "image/png"
    ? bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : mimeType === "image/jpeg"
      ? bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      : bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (!validSignature) throw new BadRequestException("Định dạng nội dung ảnh không khớp với tệp đã chọn.");
  const extension = mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
  return { mimeType, bytes, extension };
}

@Injectable()
export class AccountService {
  private storefrontVisibilityCache: { expiresAt: number; where: Record<string, unknown> } | null = null;
  private storefrontVisibilityLoad: Promise<Record<string, unknown>> | null = null;

  constructor(private readonly prisma: PrismaService, private readonly mediaAssets: MediaAssetsService, private readonly loyalty: LoyaltyService) {}

  private async storefrontProductVisibilityWhere() {
    if (this.storefrontVisibilityCache && this.storefrontVisibilityCache.expiresAt > Date.now()) return this.storefrontVisibilityCache.where;
    if (this.storefrontVisibilityLoad) return this.storefrontVisibilityLoad;
    const load = this.prisma.category.findMany({ select: { id: true, parentId: true, name: true, kind: true, usage: true, level: true, status: true } }).then((categories) => {
      const byId = new Map(categories.map((category) => [category.id, category]));
      const visibleIds = new Set<string>();
      const isVisible = (category: typeof categories[number] | undefined, path = new Set<string>()): boolean => {
        if (!category || category.status !== "ACTIVE" || path.has(category.id)) return false;
        if (!category.parentId) return true;
        return isVisible(byId.get(category.parentId), new Set(path).add(category.id));
      };
      categories.forEach((category) => { if (isVisible(category)) visibleIds.add(category.id); });
      const hiddenCuts = categories.filter((category) => category.kind === "GEMSTONE" && category.usage === "PRODUCT_CATEGORY" && category.level === 3 && category.parentId && !visibleIds.has(category.id));
      const where = {
        AND: [
          { OR: [{ categoryId: null }, { categoryId: { in: [...visibleIds] } }] },
          { OR: [{ gemstoneTypeId: null }, { gemstoneTypeId: { in: [...visibleIds] } }] },
          { OR: [{ materialOptionId: null }, { materialOption: { active: true } }] },
          ...hiddenCuts.map((cut) => ({ NOT: { kind: "GEMSTONE", gemstoneTypeId: cut.parentId, variants: { some: { quality: cut.name } } } })),
        ],
      };
      this.storefrontVisibilityCache = { where, expiresAt: Date.now() + 2_000 };
      return where;
    }).finally(() => {
      if (this.storefrontVisibilityLoad === load) this.storefrontVisibilityLoad = null;
    });
    this.storefrontVisibilityLoad = load;
    return load;
  }

  private async attachVerifiedEmailOrders(customerId: string, verifiedEmail: string) {
    const email = verifiedEmail.trim().toLowerCase();
    if (!email) return;
    // Previous storefront checkouts could create guest orders even while the
    // customer was signed in. Claim only unowned orders matching the verified
    // account email so they appear in this customer's history.
    await this.prisma.order.updateMany({
      where: { customerId: null, customerEmail: email },
      data: { customerId },
    });
  }

  async customerId(identity: AegisCustomerIdentity) {
    const customer = await this.ensureCustomer(identity);
    return customer.id;
  }

  async loyaltySummary(customerId: string) {
    return this.loyalty.customerSummary(customerId);
  }

  async profile(identity: AegisCustomerIdentity) {
    const customer = await this.ensureCustomer(identity);
    await this.attachVerifiedEmailOrders(customer.id, identity.email);
    const visibility = await this.storefrontProductVisibilityWhere();
    const [orderCount, reviewCount, favoriteCount] = await Promise.all([
      this.prisma.order.count({ where: { customerId: customer.id } }),
      this.prisma.productReview.count({ where: { customerId: customer.id } }),
      this.prisma.customerFavorite.count({ where: { customerId: customer.id, product: { status: "ACTIVE", ...(visibility as any) } as any } }),
    ]);
    return {
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      defaultAddress: customer.defaultAddress,
      defaultAddressLatitude: customer.defaultAddressLatitude,
      defaultAddressLongitude: customer.defaultAddressLongitude,
      avatarUrl: customer.avatarUrl,
      createdAt: customer.createdAt,
      googleAdsConsent: Boolean(customer.googleAdsConsentAt && !customer.googleAdsConsentRevokedAt),
      orderCount,
      reviewCount,
      favoriteCount,
      loyaltyPoints: await this.loyalty.balance(customer.id),
    };
  }

  async setGoogleAdsConsent(identity: AegisCustomerIdentity, value: unknown) {
    if (typeof value !== "boolean") throw new BadRequestException("Vui lòng chọn đồng ý hoặc từ chối.");
    const customer = await this.ensureCustomer(identity);
    if (value && customer.email?.trim().toLowerCase() !== identity.email.trim().toLowerCase())
      throw new ConflictException("Email hồ sơ chưa khớp với email đã xác minh. Vui lòng liên hệ GEME.");
    if (value) {
      await this.prisma.customer.update({ where: { id: customer.id }, data: { googleAdsConsentAt: new Date(), googleAdsConsentRevokedAt: null } });
    } else {
      await this.prisma.$transaction(async tx => {
        await tx.customer.update({ where: { id: customer.id }, data: { googleAdsConsentRevokedAt: new Date() } });
        await tx.googleCustomerMatchMember.updateMany({ where: { customerId: customer.id, state: { in: ["ACTIVE", "ADD_PARTIAL", "ADD_UNKNOWN"] } },
          data: { state: "REMOVE_QUEUED", requestId: null, claimId: null, message: null } });
        await tx.googleCustomerMatchMember.deleteMany({ where: { customerId: customer.id, state: { in: ["ADD_QUEUED", "ADD_FAILED"] } } });
      });
    }
    return { googleAdsConsent: value };
  }

  async updateProfile(identity: AegisCustomerIdentity, input: Input) {
    const customer = await this.ensureCustomer(identity);
    const data: Input = {};
    if (Object.hasOwn(input, "phone")) {
      const rawPhone = String(input.phone ?? "").trim();
      const phone = rawPhone ? normalizeVietnamesePhone(rawPhone) : null;
      if (rawPhone && !phone) throw new BadRequestException("Số điện thoại phải đúng định dạng Việt Nam, ví dụ 0901234567 hoặc +84901234567.");
      data.phone = phone || null;
    }
    if (Object.hasOwn(input, "name")) {
      const name = String(input.name ?? "").trim();
      if (!name || name.length > 160) throw new ConflictException("Họ tên phải có từ 1 đến 160 ký tự.");
      data.name = name;
    }
    if (Object.hasOwn(input, "defaultAddress")) {
      const address = String(input.defaultAddress ?? "").trim();
      if (address.length > 2000) throw new ConflictException("Địa chỉ quá dài.");
      data.defaultAddress = address || null;
      if (!address) {
        data.defaultAddressLatitude = null;
        data.defaultAddressLongitude = null;
      } else if (Object.hasOwn(input, "defaultAddressLatitude") || Object.hasOwn(input, "defaultAddressLongitude")) {
        const latitude = Number(input.defaultAddressLatitude);
        const longitude = Number(input.defaultAddressLongitude);
        if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < 8.2 || latitude > 23.5 || longitude < 102 || longitude > 110) {
          throw new BadRequestException("Hãy chọn địa chỉ VietMap và xác nhận ghim nằm trong Việt Nam trước khi lưu.");
        }
        data.defaultAddressLatitude = latitude;
        data.defaultAddressLongitude = longitude;
      } else if (customer.defaultAddress !== address || customer.defaultAddressLatitude == null || customer.defaultAddressLongitude == null) {
        throw new BadRequestException("Hãy xác nhận địa chỉ giao hàng bằng VietMap trước khi lưu.");
      }
    }
    const avatar = Object.hasOwn(input, "avatarDataUrl") ? parseAvatarDataUrl(input.avatarDataUrl) : null;
    if (input.removeAvatar === true) data.avatarUrl = null;
    if (avatar) {
      const digest = createHash("sha256").update(avatar.bytes).digest("hex");
      const asset = await this.mediaAssets.save({
        filename: `avatar-${digest.slice(0, 16)}.${avatar.extension}`,
        sourceKey: `customer-avatars/${customer.id}`,
        mimeType: avatar.mimeType,
        bytes: avatar.bytes,
        alt: `Ảnh đại diện ${customer.name}`,
        updateExisting: true,
      });
      data.avatarUrl = asset.url;
    }
    if (!Object.keys(data).length) return this.profile(identity);

    try {
      await this.prisma.$transaction(async (transaction) => {
        await transaction.customer.update({ where: { id: customer.id }, data });
      });
    } catch (error: any) {
      if (error?.code === "P2002") throw new ConflictException("Thông tin khách hàng đã được sử dụng.");
      throw error;
    }
    return this.profile(identity);
  }

  async orders(identity: AegisCustomerIdentity) {
    const customer = await this.ensureCustomer(identity);
    await this.attachVerifiedEmailOrders(customer.id, identity.email);
    const orders = await this.prisma.order.findMany({
      // A guest checkout from an older storefront build may not have a
      // customerId yet. Include only those unowned orders with this verified
      // email as a read fallback while the claim above links them permanently.
      where: {
        customerId: customer.id,
      },
      select: {
        id: true,
        code: true,
        status: true,
        shippingProvider: true,
        shippingMethod: true,
        qrPaymentStartedAt: true,
        qrPaymentExpiresAt: true,
        trackingCode: true,
        carrierStatusName: true,
        carrierStatusAt: true,
        totalAmount: true,
        placedAt: true,
        payments: {
          select: {
            method: true,
            status: true,
            amount: true,
            refunds: { select: { amount: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        items: {
          select: {
            productName: true,
            quantity: true,
            product: {
              select: { images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } },
            },
          },
        },
      },
      orderBy: { placedAt: "desc" },
      take: 100,
    });

    return orders.map((order) => {
      const captured = order.payments
        .filter((payment) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status))
        .reduce((sum, payment) => sum + Number(payment.amount), 0);
      const refunded = order.payments.reduce((sum, payment) => sum + payment.refunds.reduce((refundSum, refund) => refundSum + Number(refund.amount), 0), 0);
      const total = Number(order.totalAmount);
      const paymentStatus = captured >= total
        ? refunded >= captured ? "REFUNDED" : refunded > 0 ? "PARTIALLY_REFUNDED" : "PAID"
        : captured > 0 ? "PARTIALLY_PAID" : order.payments.some((payment) => payment.status === "FAILED") ? "FAILED" : "PENDING";
      return {
        id: order.code,
        date: order.placedAt,
        status: order.status,
        shippingProvider: order.shippingProvider,
        shippingMethod: order.shippingMethod,
        trackingCode: order.trackingCode,
        carrierStatusName: order.carrierStatusName,
        carrierStatusAt: order.carrierStatusAt,
        title: order.items.map((item) => `${item.productName} × ${item.quantity}`).join(", "),
        image: order.items[0]?.product?.images[0]?.url ?? null,
        price: total,
        paymentMethod: order.payments[0]?.method ?? "",
        paymentStatus,
        paymentBalance: Math.max(0, total - captured),
        qrPaymentStartedAt: order.qrPaymentStartedAt,
        paymentExpiresAt: order.qrPaymentExpiresAt,
      };
    });
  }

  async afterSales(identity: AegisCustomerIdentity) {
    const customer = await this.ensureCustomer(identity);
    await this.attachVerifiedEmailOrders(customer.id, identity.email);
    const orders = await this.prisma.order.findMany({
      where: { customerId: customer.id, deliveredAt: { not: null }, OR: [{ status: "DELIVERED" }, { carrierShipmentStatus: "DELIVERED" }] },
      select: {
        id: true, code: true, status: true, carrierShipmentStatus: true, deliveredAt: true,
        items: { select: { id: true, productName: true, productSku: true, quantity: true, quantityKg: true } },
        returns: { select: { id: true, status: true, items: { select: { orderItemId: true, quantity: true } } } },
      },
      orderBy: { deliveredAt: "desc" }, take: 200,
    });
    const now = Date.now();
    const deliveredOrders = orders.map((order) => {
      const returned = new Map<string, number>();
      for (const request of order.returns) {
        if (request.status === "REJECTED") continue;
        for (const item of request.items) returned.set(item.orderItemId, (returned.get(item.orderItemId) || 0) + item.quantity);
      }
      const hoursSinceDelivery = order.deliveredAt ? (now - order.deliveredAt.getTime()) / 3_600_000 : Infinity;
      return {
        orderId: order.id, code: order.code, deliveredAt: order.deliveredAt,
        returnWindowOpen: hoursSinceDelivery >= 0 && hoursSinceDelivery <= 24,
        items: order.items.map((item) => ({
          orderItemId: item.id, productName: item.productName, productSku: item.productSku,
          quantity: item.quantity, quantityKg: item.quantityKg == null ? null : Number(item.quantityKg),
          returnableQuantity: Math.max(0, item.quantity - (returned.get(item.id) || 0)),
        })),
      };
    });
    const [returnRows, warrantyRows] = await Promise.all([
      this.prisma.orderReturn.findMany({
        where: { order: { customerId: customer.id } },
        select: { id: true, code: true, requestType: true, status: true, reason: true, decisionNote: true, createdAt: true, updatedAt: true, closedAt: true, order: { select: { code: true } }, items: { select: { productName: true, productSku: true, quantity: true } } },
        orderBy: { createdAt: "desc" }, take: 100,
      }),
      this.prisma.warrantyCase.findMany({
        where: { customerId: customer.id },
        select: { id: true, code: true, orderItemId: true, status: true, productName: true, productSku: true, invoiceCode: true, customerReason: true, receivedAt: true, expectedCompletionAt: true, completedAt: true, customerConfirmedAt: true, createdAt: true, updatedAt: true },
        orderBy: { receivedAt: "desc" }, take: 100,
      }),
    ]);
    return {
      deliveredOrders,
      returns: returnRows.map((row) => ({ ...row, orderCode: row.order.code, order: undefined })),
      warranties: warrantyRows,
    };
  }

  async requestReturn(identity: AegisCustomerIdentity, input: Input, idempotencyKey: string) {
    const customer = await this.ensureCustomer(identity);
    await this.attachVerifiedEmailOrders(customer.id, identity.email);
    const orderId = String(input.orderId || "").trim();
    const requestType = String(input.requestType || "RETURN").trim().toUpperCase();
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    const rows = Array.isArray(input.items) ? input.items : [];
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderId)) throw new BadRequestException("Đơn hàng không hợp lệ.");
    if (!["RETURN", "EXCHANGE"].includes(requestType)) throw new BadRequestException("Chọn trả hàng hoặc đổi sản phẩm.");
    if (reason.length < 5 || reason.length > 2000) throw new BadRequestException("Lý do cần từ 5 đến 2.000 ký tự.");
    if (!/^[A-Za-z0-9._:-]{16,128}$/.test(idempotencyKey)) throw new BadRequestException("Yêu cầu thiếu mã xác nhận hợp lệ.");
    if (!rows.length || rows.length > 50) throw new BadRequestException("Chọn ít nhất một sản phẩm trong đơn.");
    const quantities = new Map<string, number>();
    for (const value of rows) {
      const row = value && typeof value === "object" ? value as Input : {};
      const itemId = String(row.orderItemId || "").trim();
      const quantity = Number(row.quantity);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(itemId) || quantities.has(itemId)) throw new BadRequestException("Sản phẩm trong yêu cầu không hợp lệ hoặc bị lặp.");
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100) throw new BadRequestException("Số lượng yêu cầu không hợp lệ.");
      quantities.set(itemId, quantity);
    }
    if (requestType === "EXCHANGE" && (quantities.size !== 1 || [...quantities.values()][0] !== 1)) throw new BadRequestException("Mỗi yêu cầu đổi chỉ xử lý một món để đối chiếu giá và tồn kho.");
    const requestHash = createHash("sha256").update(JSON.stringify({ orderId, requestType, reason, items: [...quantities.entries()].sort(([a], [b]) => a.localeCompare(b)) })).digest("hex");
    const prior = await this.prisma.orderReturn.findFirst({ where: { idempotencyKey, order: { customerId: customer.id } }, include: { items: true } });
    if (prior) {
      if (prior.requestHash !== requestHash) throw new ConflictException("Mã yêu cầu đã được dùng cho nội dung khác. Vui lòng tải lại trang và thử lại.");
      return { id: prior.id, code: prior.code, status: prior.status };
    }
    try {
      const created = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
        const order = await tx.order.findFirst({ where: { id: orderId, customerId: customer.id }, include: { items: true } });
        if (!order) throw new NotFoundException("Không tìm thấy đơn hàng thuộc tài khoản này.");
        const deliveredAt = order.deliveredAt;
        if ((order.status !== "DELIVERED" && order.carrierShipmentStatus !== "DELIVERED") || !deliveredAt || Date.now() - deliveredAt.getTime() > 24 * 60 * 60_000 || deliveredAt.getTime() > Date.now()) throw new BadRequestException("Yêu cầu đổi trả cần gửi trong vòng 24 giờ kể từ khi đơn được xác nhận giao thành công.");
        const selected = order.items.filter((item) => quantities.has(item.id));
        if (selected.length !== quantities.size) throw new BadRequestException("Có sản phẩm không thuộc đơn hàng này.");
        const previous = await tx.orderReturnItem.findMany({ where: { orderItemId: { in: [...quantities.keys()] }, returnCase: { orderId, status: { not: "REJECTED" } } }, select: { orderItemId: true, quantity: true } });
        const used = new Map<string, number>();
        for (const item of previous) used.set(item.orderItemId, (used.get(item.orderItemId) || 0) + item.quantity);
        for (const item of selected) {
          const quantity = quantities.get(item.id)!;
          if ((used.get(item.id) || 0) + quantity > item.quantity) throw new ConflictException(`Số lượng yêu cầu cho ${item.productSku} vượt quá số lượng đã mua hoặc đã có yêu cầu.`);
          if (item.sphereItemId && (quantity !== 1 || (used.get(item.id) || 0) > 0)) throw new ConflictException("Đá quý theo từng viên chỉ gửi được một yêu cầu cho đúng viên đã mua.");
        }
        const code = `RET-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
        const created = await tx.orderReturn.create({
          data: {
            code, orderId, status: "REQUESTED", requestType, reason, idempotencyKey, requestHash,
            items: { create: selected.map((item) => ({ orderItemId: item.id, productId: item.productId, variantId: item.variantId, sphereItemId: item.sphereItemId, productName: item.productName, productSku: item.productSku, quantity: quantities.get(item.id)!, ...(item.quantityKg == null ? {} : { quantityKg: Number((Number(item.quantityKg) * quantities.get(item.id)! / item.quantity).toFixed(3)) }) })) },
          },
          select: { id: true, code: true, status: true },
        });
        return created;
      });
      return created;
    } catch (error: any) {
      if (error?.code === "P2002") {
        const raced = await this.prisma.orderReturn.findFirst({ where: { idempotencyKey, order: { customerId: customer.id } }, select: { id: true, code: true, status: true, requestHash: true } });
        if (raced) {
          if (raced.requestHash !== requestHash) throw new ConflictException("Mã yêu cầu đã được dùng cho nội dung khác.");
          return { id: raced.id, code: raced.code, status: raced.status };
        }
      }
      throw error;
    }
  }

  async requestWarranty(identity: AegisCustomerIdentity, input: Input) {
    const customer = await this.ensureCustomer(identity);
    await this.attachVerifiedEmailOrders(customer.id, identity.email);
    const orderItemId = String(input.orderItemId || "").trim();
    const reason = typeof input.reason === "string" ? input.reason.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderItemId)) throw new BadRequestException("Sản phẩm không hợp lệ.");
    if (reason.length < 5 || reason.length > 2000) throw new BadRequestException("Mô tả tình trạng cần từ 5 đến 2.000 ký tự.");
    return this.prisma.$transaction(async (tx) => {
      const first = await tx.orderItem.findUnique({ where: { id: orderItemId }, select: { orderId: true } });
      if (!first) throw new NotFoundException("Không tìm thấy sản phẩm trong hóa đơn.");
      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${first.orderId}::uuid FOR UPDATE`;
      const item = await tx.orderItem.findUnique({ where: { id: orderItemId }, include: { order: { select: { id: true, code: true, customerId: true, status: true, carrierShipmentStatus: true, deliveredAt: true, customerName: true, customerPhone: true, customerEmail: true } }, product: { select: { id: true, name: true, sku: true, kind: true, category: { select: { name: true } } } } } });
      if (!item || item.order.customerId !== customer.id) throw new NotFoundException("Không tìm thấy sản phẩm trong đơn hàng thuộc tài khoản này.");
      if ((item.order.status !== "DELIVERED" && item.order.carrierShipmentStatus !== "DELIVERED") || !item.order.deliveredAt || item.order.deliveredAt.getTime() > Date.now()) throw new BadRequestException("Chỉ gửi bảo hành cho đơn hàng đã được xác nhận giao thành công.");
      const activeCase = await tx.warrantyCase.findFirst({ where: { orderItemId, status: { in: ["RECEIVED", "IN_PROGRESS", "READY"] } }, select: { code: true } });
      if (activeCase) throw new ConflictException(`Sản phẩm đã có hồ sơ bảo hành ${activeCase.code} đang được xử lý.`);
      if (!item.product) throw new BadRequestException("Sản phẩm không còn trong danh mục để tiếp nhận trực tuyến; vui lòng liên hệ GEME và cung cấp mã đơn.");
      const nowTag = new Date().toISOString().slice(0, 10).replaceAll("-", "");
      const code = `BH-${nowTag}-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
      const created = await tx.warrantyCase.create({ data: {
        code, status: "RECEIVED", customerId: customer.id, customerName: customer.name,
        customerPhone: customer.phone || item.order.customerPhone, customerEmail: customer.email || item.order.customerEmail,
        productId: item.product.id, productName: item.productName || item.product.name, productSku: item.productSku || item.product.sku,
        categoryName: item.product.category?.name || (item.product.kind === "GEMSTONE" ? "Đá quý" : item.product.kind === "OTHER" ? "Vật phẩm" : "Trang sức"),
        orderId: item.order.id, orderItemId: item.id, invoiceCode: item.order.code, serviceFee: 0, customerReason: reason, note: null, receivedAt: new Date(), createdByAdminId: null,
      }, select: { id: true, code: true, status: true, productName: true, productSku: true, invoiceCode: true, receivedAt: true, customerReason: true } });
      return created;
    });
  }

  async reviewCenter(identity: AegisCustomerIdentity) {
    const customer = await this.ensureCustomer(identity);
    await this.attachVerifiedEmailOrders(customer.id, identity.email);
    const orders = await this.prisma.order.findMany({
      where: { customerId: customer.id, deliveredAt: { not: null }, OR: [{ status: "DELIVERED" }, { carrierShipmentStatus: "DELIVERED" }] },
      select: {
        id: true, code: true, deliveredAt: true, totalAmount: true,
        payments: { select: { status: true, amount: true, refunds: { select: { amount: true } } } },
        items: { select: { id: true, productId: true, productName: true, productSku: true, review: { select: { id: true, status: true, rating: true, title: true, content: true } }, product: { select: { images: { orderBy: { sortOrder: "asc" }, take: 1, select: { url: true } } } } } },
      },
      orderBy: { deliveredAt: "desc" }, take: 200,
    });
    return orders.flatMap((order) => {
      const captured = order.payments.filter((payment) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status)).reduce((sum, payment) => sum + Number(payment.amount), 0);
      const refunded = order.payments.reduce((sum, payment) => sum + payment.refunds.reduce((subtotal, refund) => subtotal + Number(refund.amount), 0), 0);
      if (captured - refunded < Number(order.totalAmount) || !order.deliveredAt || order.deliveredAt.getTime() > Date.now()) return [];
      return order.items.map((item) => ({
        orderId: order.id, orderCode: order.code, deliveredAt: order.deliveredAt,
        orderItemId: item.id, productId: item.productId, productName: item.productName, productSku: item.productSku,
        imageUrl: item.product?.images[0]?.url || null, review: item.review,
      }));
    });
  }

  async submitReview(identity: AegisCustomerIdentity, input: Input) {
    const customer = await this.ensureCustomer(identity);
    await this.attachVerifiedEmailOrders(customer.id, identity.email);
    const orderItemId = String(input.orderItemId || "").trim();
    const rating = Number(input.rating);
    const title = typeof input.title === "string" ? input.title.trim() : "";
    const content = typeof input.content === "string" ? input.content.trim() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(orderItemId)) throw new BadRequestException("Sản phẩm đánh giá không hợp lệ.");
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new BadRequestException("Đánh giá phải từ 1 đến 5 sao.");
    if (title.length > 160 || content.length < 10 || content.length > 2000) throw new BadRequestException("Nội dung đánh giá cần từ 10 đến 2.000 ký tự; tiêu đề tối đa 160 ký tự.");
    return this.prisma.$transaction(async (tx) => {
      const first = await tx.orderItem.findUnique({ where: { id: orderItemId }, select: { orderId: true } });
      if (!first) throw new NotFoundException("Không tìm thấy sản phẩm trong hóa đơn.");
      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${first.orderId}::uuid FOR UPDATE`;
      const item = await tx.orderItem.findUnique({ where: { id: orderItemId }, include: { order: { select: { customerId: true, status: true, carrierShipmentStatus: true, deliveredAt: true, totalAmount: true, payments: { select: { status: true, amount: true, refunds: { select: { amount: true } } } } } }, review: true } });
      if (!item || item.order.customerId !== customer.id) throw new NotFoundException("Không tìm thấy giao dịch đã mua thuộc tài khoản này.");
      if ((item.order.status !== "DELIVERED" && item.order.carrierShipmentStatus !== "DELIVERED") || !item.order.deliveredAt || item.order.deliveredAt.getTime() > Date.now()) throw new BadRequestException("Chỉ đánh giá sản phẩm trong đơn đã giao thành công.");
      const captured = item.order.payments.filter((payment) => ["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(payment.status)).reduce((sum, payment) => sum + Number(payment.amount), 0);
      const refunded = item.order.payments.reduce((sum, payment) => sum + payment.refunds.reduce((subtotal, refund) => subtotal + Number(refund.amount), 0), 0);
      if (captured - refunded < Number(item.order.totalAmount)) throw new BadRequestException("Đơn hàng cần được thanh toán đủ trước khi gửi đánh giá.");
      if (!item.productId) throw new BadRequestException("Sản phẩm này không còn liên kết với danh mục hiện tại.");
      if (item.review?.status === "APPROVED") throw new ConflictException("Đánh giá này đã được duyệt và không thể chỉnh sửa.");
      const saved = item.review
        ? await tx.productReview.update({ where: { id: item.review.id }, data: { rating, title: title || null, content, status: "PENDING" }, select: { id: true, status: true, rating: true, title: true, content: true, createdAt: true } })
        : await tx.productReview.create({ data: { productId: item.productId, orderItemId: item.id, customerId: customer.id, rating, title: title || null, content, status: "PENDING" }, select: { id: true, status: true, rating: true, title: true, content: true, createdAt: true } });
      return saved;
    });
  }

  async favorites(identity: AegisCustomerIdentity) {
    const customer = await this.ensureCustomer(identity);
    const visibility = await this.storefrontProductVisibilityWhere();
    const saved = await this.prisma.customerFavorite.findMany({
      where: { customerId: customer.id, product: { status: "ACTIVE", ...(visibility as any) } as any },
      orderBy: { createdAt: "desc" },
      include: {
        product: {
          include: {
            category: true,
            gemstoneType: true,
            materialOption: true,
            images: { orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }], take: 2 },
            variants: { orderBy: { sortOrder: "asc" } },
          },
        },
      },
    });
    return saved.map((item) => item.product);
  }

  async addFavorite(identity: AegisCustomerIdentity, productId: string) {
    const customer = await this.ensureCustomer(identity);
    const visibility = await this.storefrontProductVisibilityWhere();
    const product = await this.prisma.product.findFirst({ where: { id: productId, status: "ACTIVE", ...(visibility as any) } as any, select: { id: true } });
    if (!product) throw new NotFoundException("Không tìm thấy sản phẩm đang bán.");
    await this.prisma.customerFavorite.upsert({
      where: { customerId_productId: { customerId: customer.id, productId } },
      create: { customerId: customer.id, productId },
      update: {},
    });
    return { productId, saved: true };
  }

  async removeFavorite(identity: AegisCustomerIdentity, productId: string) {
    const customer = await this.ensureCustomer(identity);
    await this.prisma.customerFavorite.deleteMany({ where: { customerId: customer.id, productId } });
    return { productId, saved: false };
  }

  private async ensureCustomer(identity: AegisCustomerIdentity) {
    const email = identity.email.trim().toLowerCase();
    const bySubject = await this.prisma.customer.findUnique({
      where: { authSubjectId: identity.id },
    });
    if (bySubject) return bySubject;

    const byEmail = await this.prisma.customer.findUnique({ where: { email } });
    if (byEmail) {
      if (byEmail.authSubjectId && byEmail.authSubjectId !== identity.id) {
        throw new ConflictException("Email khách hàng đã được liên kết với tài khoản khác.");
      }
      try {
        return await this.prisma.$transaction(async (tx) => {
          const linked = await tx.customer.updateMany({
            where: { id: byEmail.id, authSubjectId: null },
            data: { authSubjectId: identity.id, name: identity.name },
          });
          if (linked.count !== 1) {
            const current = await tx.customer.findUnique({ where: { id: byEmail.id } });
            if (current?.authSubjectId === identity.id) return current;
            throw new ConflictException("Email khách hàng đã được liên kết với tài khoản khác.");
          }
          const customer = await tx.customer.findUniqueOrThrow({ where: { id: byEmail.id } });
          await tx.adminNotification.create({ data: {
            type: "CUSTOMER_REGISTERED",
            title: "Khách hàng mới đăng ký",
            message: `${customer.name} (${customer.email || email}) vừa liên kết tài khoản GEME.`,
            entityType: "CUSTOMER",
            entityId: customer.id,
          } });
          return customer;
        });
      } catch (error: any) {
        if (error?.code === "P2002") {
          const linked = await this.prisma.customer.findUnique({ where: { authSubjectId: identity.id } });
          if (linked) return linked;
        }
        throw error;
      }
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        const customer = await tx.customer.create({
          data: { authSubjectId: identity.id, name: identity.name, email, status: "ACTIVE" },
        });
        await tx.adminNotification.create({ data: {
          type: "CUSTOMER_REGISTERED",
          title: "Khách hàng mới đăng ký",
          message: `${customer.name} (${customer.email || email}) vừa tạo hồ sơ GEME.`,
          entityType: "CUSTOMER",
          entityId: customer.id,
        } });
        return customer;
      });
    } catch (error: any) {
      if (error?.code === "P2002") {
        const linked = await this.prisma.customer.findUnique({ where: { authSubjectId: identity.id } });
        if (linked) return linked;
        throw new ConflictException("Email khách hàng đã được sử dụng.");
      }
      throw error;
    }
  }
}

