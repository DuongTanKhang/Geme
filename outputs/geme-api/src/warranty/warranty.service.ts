import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { adminPageResult, parseAdminPage } from "../commerce/admin-pagination.js";

type Input = Record<string, unknown>;
const normalizePhone = (value: unknown) => {
  let phone = String(value || "").replace(/\D/g, "");
  if (phone.startsWith("84") && phone.length >= 10) phone = `0${phone.slice(2)}`;
  return phone || null;
};
const parseDate = (value: unknown, label: string, required = false): Date | null => {
  if (value == null || value === "") {
    if (required) throw new BadRequestException(`${label} là bắt buộc.`);
    return null;
  }
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${label} không hợp lệ.`);
  return date;
};
const caseSelect = {
  id: true, code: true, status: true, customerId: true, customerName: true, customerPhone: true, customerEmail: true,
  productId: true, productName: true, productSku: true, categoryName: true, orderId: true, orderItemId: true, invoiceCode: true,
  serviceCategoryId: true, serviceCategoryName: true, serviceFee: true, customerReason: true, note: true, receivedAt: true, expectedCompletionAt: true,
  completedAt: true, customerConfirmedAt: true, createdByAdminId: true, createdAt: true, updatedAt: true,
  customer: { select: { id: true, name: true, phone: true, email: true, authSubjectId: true } },
  product: { select: { id: true, sku: true, name: true, category: { select: { name: true } } } },
  order: { select: { id: true, code: true, placedAt: true, status: true } },
  serviceCategory: { select: { id: true, name: true, price: true } },
};

@Injectable()
export class WarrantyService {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: Record<string, string>) {
    const take = Math.min(Math.max(Number(query.limit) || 300, 1), 500);
    const where: any = {};
    if (query.page !== undefined && query.status && !["RECEIVED", "IN_PROGRESS", "READY", "CUSTOMER_CONFIRMED", "CANCELLED"].includes(query.status)) throw new BadRequestException("Trạng thái bảo hành không hợp lệ.");
    if (["RECEIVED", "IN_PROGRESS", "READY", "CUSTOMER_CONFIRMED", "CANCELLED"].includes(query.status || "")) where.status = query.status;
    const search = String(query.search || "").normalize("NFKC").trim().slice(0, 120);
    if (search) {
      const digits = normalizePhone(search);
      where.OR = [
        { code: { contains: search, mode: "insensitive" } },
        { customerName: { contains: search, mode: "insensitive" } },
        { customerPhone: { contains: digits || search, mode: "insensitive" } },
        { customerEmail: { contains: search, mode: "insensitive" } },
        { productName: { contains: search, mode: "insensitive" } },
        { productSku: { contains: search, mode: "insensitive" } },
        { invoiceCode: { contains: search, mode: "insensitive" } },
      ];
    }
    const pagination = query.page !== undefined ? parseAdminPage(query) : null;
    const [rows, total, statuses] = await Promise.all([
      this.prisma.warrantyCase.findMany({ where, select: caseSelect, orderBy: [{ receivedAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
        ...(pagination ? { skip: pagination.skip, take: pagination.take } : { take }) }),
      pagination ? this.prisma.warrantyCase.count({ where }) : Promise.resolve(0),
      pagination ? this.prisma.warrantyCase.groupBy({ by: ["status"], _count: { _all: true } }) : Promise.resolve([]),
    ]);
    const items = rows.map((row) => ({ ...row, serviceFee: Number(row.serviceFee) }));
    return pagination ? { ...adminPageResult(items, total, pagination.page, pagination.pageSize),
      stats: Object.fromEntries(statuses.map(row => [row.status, row._count._all])) } : items;
  }

  async get(id: string) {
    const row = await this.prisma.warrantyCase.findUnique({ where: { id }, select: caseSelect });
    if (!row) throw new NotFoundException("Không tìm thấy hồ sơ bảo hành.");
    return { ...row, serviceFee: Number(row.serviceFee) };
  }

  categories() {
    return this.prisma.warrantyServiceCategory.findMany({ orderBy: [{ isActive: "desc" }, { sortOrder: "asc" }, { name: "asc" }] })
      .then((rows) => rows.map((row) => ({ ...row, price: Number(row.price) })));
  }

  async findCustomers(rawQuery: string) {
    const query = rawQuery.normalize("NFKC").trim().slice(0, 100);
    if (query.length < 2) return [];
    const phone = normalizePhone(query);
    const rows = await this.prisma.customer.findMany({
      where: { OR: [
        { name: { contains: query, mode: "insensitive" } },
        { email: { contains: query, mode: "insensitive" } },
        ...(phone ? [{ phone: { contains: phone } }] : []),
      ] },
      select: { id: true, name: true, phone: true, email: true, authSubjectId: true },
      orderBy: [{ name: "asc" }], take: 25,
    });
    return rows;
  }

  async findProducts(rawQuery: string) {
    const query = rawQuery.normalize("NFKC").trim().slice(0, 100);
    if (query.length < 2) return [];
    const rows = await this.prisma.product.findMany({
      where: { OR: [
        { sku: { contains: query, mode: "insensitive" } },
        { name: { contains: query, mode: "insensitive" } },
        { category: { name: { contains: query, mode: "insensitive" } } },
      ] },
      select: { id: true, sku: true, name: true, kind: true, status: true, category: { select: { id: true, name: true } } },
      orderBy: [{ updatedAt: "desc" }], take: 30,
    });
    const kindNames: Record<string, string> = { JEWELRY: "Trang sức", GEMSTONE: "Đá quý", OTHER: "Vật phẩm" };
    return rows.map((row) => ({ ...row, categoryName: row.category?.name || kindNames[row.kind] || "Chưa phân loại" }));
  }

  async findInvoices(query: Record<string, string>) {
    const phone = normalizePhone(query.phone);
    const email = String(query.email || "").trim().toLowerCase();
    const customerId = String(query.customerId || "").trim();
    if (!customerId && !phone && !email) return [];
    const sku = String(query.sku || "").trim();
    const identity: any[] = [];
    if (customerId) identity.push({ customerId });
    if (phone) {
      const localTail = phone.slice(-9);
      identity.push({ customerPhone: { endsWith: localTail } }, { customer: { phone: { endsWith: localTail } } });
    }
    if (email) identity.push({ customerEmail: email }, { customer: { email } });
    const orders = await this.prisma.order.findMany({
      where: { OR: identity, ...(sku ? { items: { some: { productSku: { equals: sku, mode: "insensitive" } } } } : {}) },
      select: {
        id: true, code: true, placedAt: true, status: true, salesChannel: true, customerName: true, customerPhone: true,
        items: { where: sku ? { productSku: { equals: sku, mode: "insensitive" } } : undefined, select: { id: true, productName: true, productSku: true, quantity: true } },
      },
      orderBy: { placedAt: "desc" }, take: 50,
    });
    return orders;
  }

  async create(input: Input, admin: AdminIdentity) {
    const nowTag = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    const code = `BH-${nowTag}-${randomUUID().replaceAll("-", "").slice(0, 6).toUpperCase()}`;
    const created = await this.prisma.$transaction(async (tx) => {
      const data = await this.prepareCase(input, false, tx);
      return tx.warrantyCase.create({ data: { ...data, code, createdByAdminId: admin.id } as Prisma.WarrantyCaseUncheckedCreateInput, select: caseSelect });
    });
    return { ...created, serviceFee: Number(created.serviceFee) };
  }

  async update(id: string, input: Input) {
    const exists = await this.prisma.warrantyCase.findUnique({ where: { id }, select: {
      id: true, customerId: true, customerName: true, customerPhone: true, customerEmail: true, productId: true, productName: true,
      productSku: true, categoryName: true, orderId: true, orderItemId: true, invoiceCode: true, serviceCategoryId: true,
      serviceCategoryName: true, serviceFee: true, note: true, receivedAt: true, expectedCompletionAt: true, completedAt: true,
      customerConfirmedAt: true, status: true,
    } });
    if (!exists) throw new NotFoundException("Không tìm thấy hồ sơ bảo hành.");
    const data = await this.prepareCase({ ...exists, ...input });
    const updated = await this.prisma.warrantyCase.update({ where: { id }, data, select: caseSelect });
    return { ...updated, serviceFee: Number(updated.serviceFee) };
  }

  private async prepareCase(input: Input, partial = false, db: Prisma.TransactionClient = this.prisma) {
    const customerId = input.customerId ? String(input.customerId) : null;
    const productId = input.productId ? String(input.productId) : null;
    const orderId = input.orderId ? String(input.orderId) : null;
    const orderItemId = input.orderItemId ? String(input.orderItemId) : null;
    const serviceCategoryId = input.serviceCategoryId ? String(input.serviceCategoryId) : null;
    let customer = customerId ? await db.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, phone: true, email: true } }) : null;
    if (customerId && !customer) throw new NotFoundException("Không tìm thấy tài khoản khách hàng đã chọn.");
    const submittedName = String(input.customerName || "").trim();
    const submittedPhone = normalizePhone(input.customerPhone);
    const submittedEmail = String(input.customerEmail || "").trim().toLowerCase() || null;
    if (!customer && !customerId) {
      if (!submittedName) throw new BadRequestException("Tên khách hàng không được để trống.");
      if (!submittedPhone && !submittedEmail) throw new BadRequestException("Cần số điện thoại hoặc email để lưu thông tin khách hàng.");
      const matches = await db.customer.findMany({ where: { OR: [...(submittedPhone ? [{ phone: submittedPhone }] : []), ...(submittedEmail ? [{ email: submittedEmail }] : [])] }, select: { id: true, name: true, phone: true, email: true }, take: 2 });
      if (matches.length > 1) throw new ConflictException("Số điện thoại và email đang thuộc hai tài khoản khác nhau. Hãy chọn đúng hồ sơ khách hàng trước.");
      customer = matches[0] || await db.customer.create({ data: { name: submittedName, phone: submittedPhone, email: submittedEmail }, select: { id: true, name: true, phone: true, email: true } });
    }
    const product = productId ? await db.product.findUnique({ where: { id: productId }, select: { id: true, sku: true, name: true, category: { select: { name: true } } } }) : null;
    if (productId && !product) throw new NotFoundException("Không tìm thấy sản phẩm đã chọn.");

    let invoice: { id: string; code: string } | null = null;
    if (orderItemId) {
      const item = await db.orderItem.findUnique({ where: { id: orderItemId }, select: { id: true, orderId: true, productSku: true, productName: true, order: { select: { id: true, code: true, customerId: true, customerPhone: true, customerEmail: true } } } });
      if (!item) throw new NotFoundException("Không tìm thấy dòng sản phẩm trong hóa đơn đã chọn.");
      const selectedSku = String(product?.sku || input.productSku || "").trim();
      if (selectedSku && item.productSku.toLocaleLowerCase() !== selectedSku.toLocaleLowerCase()) throw new BadRequestException("SKU trong hóa đơn không khớp với sản phẩm bảo hành.");
      const customerPhone = normalizePhone(customer?.phone ?? input.customerPhone);
      const customerEmail = String(customer?.email ?? input.customerEmail ?? "").trim().toLowerCase();
      const sameCustomer = Boolean((customer?.id && item.order.customerId === customer.id)
        || (customerPhone && normalizePhone(item.order.customerPhone) === customerPhone)
        || (customerEmail && String(item.order.customerEmail || "").trim().toLowerCase() === customerEmail));
      if ((customer || customerPhone || customerEmail) && !sameCustomer) throw new BadRequestException("Hóa đơn đã chọn không khớp với khách hàng trong hồ sơ.");
      invoice = item.order;
      if (orderId && orderId !== item.orderId) throw new BadRequestException("Hóa đơn và dòng sản phẩm không khớp.");
    } else if (orderId) {
      invoice = await db.order.findUnique({ where: { id: orderId }, select: { id: true, code: true } });
      if (!invoice) throw new NotFoundException("Không tìm thấy hóa đơn.");
    }

    const serviceCategory = serviceCategoryId ? await db.warrantyServiceCategory.findUnique({ where: { id: serviceCategoryId } }) : null;
    if (serviceCategoryId && !serviceCategory) throw new NotFoundException("Không tìm thấy danh mục dịch vụ bảo hành.");
    const name = String(customer?.name ?? input.customerName ?? "").trim();
    const productName = String(input.productName ?? product?.name ?? "").trim();
    const productSku = String(input.productSku ?? product?.sku ?? "").trim();
    const categoryName = String(input.categoryName ?? product?.category?.name ?? "").trim();
    if (!partial || input.customerName !== undefined || customerId) if (!name) throw new BadRequestException("Chưa có tên khách hàng.");
    if (!partial || input.productSku !== undefined || productId) {
      if (!productName || !productSku || !categoryName) throw new BadRequestException("Cần đủ tên sản phẩm, SKU và danh mục để lập hồ sơ bảo hành.");
    }
    const receivedAt = parseDate(input.receivedAt, "Thời gian nhận bảo hành", !partial);
    const expectedCompletionAt = parseDate(input.expectedCompletionAt, "Thời gian dự kiến hoàn tất");
    const completedAt = parseDate(input.completedAt, "Thời gian hoàn tất");
    const customerConfirmedAt = parseDate(input.customerConfirmedAt, "Thời gian khách xác nhận");
    if (receivedAt && completedAt && completedAt < receivedAt) throw new BadRequestException("Thời gian hoàn tất không thể trước thời gian nhận bảo hành.");
    if (receivedAt && expectedCompletionAt && expectedCompletionAt < receivedAt) throw new BadRequestException("Thời gian dự kiến hoàn tất không thể trước thời gian nhận bảo hành.");
    if (completedAt && customerConfirmedAt && customerConfirmedAt < completedAt) throw new BadRequestException("Thời gian khách xác nhận không thể trước thời gian hoàn tất bảo hành.");
    if (customerConfirmedAt && !completedAt) throw new BadRequestException("Cần ghi nhận thời gian hoàn tất trước khi khách xác nhận đã nhận.");
    const feeInput = input.serviceFee;
    const fee = feeInput === undefined ? serviceCategory?.price : Number(feeInput);
    if (fee !== undefined && fee !== null && (!Number.isFinite(Number(fee)) || Number(fee) < 0)) throw new BadRequestException("Phí bảo hành phải là số không âm.");
    const currentStatus = input.status === "CANCELLED" ? "CANCELLED" : customerConfirmedAt ? "CUSTOMER_CONFIRMED" : completedAt ? "READY" : input.status === "IN_PROGRESS" ? "IN_PROGRESS" : "RECEIVED";

    const data: Record<string, unknown> = {};
    if (!partial || input.customerId !== undefined) data.customerId = customer?.id ?? null;
    if (!partial || input.customerName !== undefined || customerId) data.customerName = name;
    if (!partial || input.customerPhone !== undefined || customerId) data.customerPhone = normalizePhone(customer?.phone ?? input.customerPhone);
    if (!partial || input.customerEmail !== undefined || customerId) data.customerEmail = String(customer?.email ?? input.customerEmail ?? "").trim().toLowerCase() || null;
    if (!partial || input.productId !== undefined) data.productId = product?.id ?? null;
    if (!partial || input.productName !== undefined || productId) data.productName = productName;
    if (!partial || input.productSku !== undefined || productId) data.productSku = productSku;
    if (!partial || input.categoryName !== undefined || productId) data.categoryName = categoryName;
    if (!partial || input.orderId !== undefined || input.orderItemId !== undefined) data.orderId = invoice?.id ?? null;
    if (!partial || input.orderItemId !== undefined) data.orderItemId = orderItemId;
    if (!partial || input.invoiceCode !== undefined || invoice) data.invoiceCode = invoice?.code ?? (String(input.invoiceCode || "").trim() || null);
    if (!partial || input.serviceCategoryId !== undefined) data.serviceCategoryId = serviceCategory?.id ?? null;
    if (!partial || input.serviceCategoryId !== undefined || input.serviceCategoryName !== undefined) data.serviceCategoryName = String(input.serviceCategoryName ?? serviceCategory?.name ?? "").trim() || null;
    if (!partial || feeInput !== undefined || serviceCategoryId) data.serviceFee = fee == null ? 0 : String(fee);
    if (!partial || input.note !== undefined) data.note = String(input.note || "").trim() || null;
    if (receivedAt || !partial) data.receivedAt = receivedAt;
    if (input.expectedCompletionAt !== undefined || !partial) data.expectedCompletionAt = expectedCompletionAt;
    if (input.completedAt !== undefined || !partial) data.completedAt = completedAt;
    if (input.customerConfirmedAt !== undefined || !partial) data.customerConfirmedAt = customerConfirmedAt;
    data.status = currentStatus;
    return data;
  }

  async saveCategory(input: Input, id?: string) {
    const name = String(input.name || "").trim();
    const price = Number(input.price);
    if (!name) throw new BadRequestException("Tên danh mục bảo hành không được để trống.");
    if (name.length > 120) throw new BadRequestException("Tên danh mục tối đa 120 ký tự.");
    if (!Number.isFinite(price) || price < 0) throw new BadRequestException("Phí bảo hành phải là số không âm.");
    const categoryData = { name, price: String(price), sortOrder: Number(input.sortOrder) || 0 };
    try {
      return await (id
        ? this.prisma.warrantyServiceCategory.update({ where: { id }, data: { ...categoryData, ...(input.isActive === undefined ? {} : { isActive: Boolean(input.isActive) }) } })
        : this.prisma.warrantyServiceCategory.create({ data: categoryData }));
    } catch (error: any) {
      if (error?.code === "P2002") throw new ConflictException("Đã có danh mục bảo hành cùng tên.");
      if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy danh mục bảo hành.");
      throw error;
    }
  }

  async disableCategory(id: string) {
    try { return await this.prisma.warrantyServiceCategory.update({ where: { id }, data: { isActive: false } }); }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy danh mục bảo hành."); throw error; }
  }
}
