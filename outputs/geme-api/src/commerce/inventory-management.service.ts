import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, UnauthorizedException } from "@nestjs/common";
import { compare, hash } from "bcryptjs";
import { createHash, randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import { Pos365Service } from "../pos365/pos365.service.js";
import type { AdminIdentity } from "../admin-auth/admin-auth.service.js";
import { physicalSphereInventoryMatches, sumSphereWeights, weightedProductPublicationIssue } from "./stock-reconciliation.js";
import { isUnpricedLegacyChainCatalog, validateZeroStockProduct, validateZeroStockReceiptLine } from "./inventory-zero-stock.js";
import { normalizeCaratStock, caratLineTotal } from "./carat-inventory.js";
import { chainReceiptMetadata } from "./chain-inventory-display.js";
import { isStandaloneJadeBangle } from "./jade-bangle-single.js";
import { canShareJewelryStoneCode, isLegacyMoissaniteSizeSku, jewelryCategoryForSku, legacyJewelryStonePrefix, skuUrlSuffix } from "./jewelry-category-sku.js";
import { defaultGemstoneCutRules, validateGemstoneCutRules, gemstoneSizeValue, codedGemstoneSkuSuffix, type GemstoneCutRule } from "./gemstone-cut-rules.js";
import {
  bangleShapeLabel,
  bangleQualityCodeSku,
  enumValue,
  gemstoneCutSkuToken,
  gemstoneSkuSuffix,
  hasSphereHierarchy,
  inventoryKgScale,
  isCaratPricing,
  isSphereInventoryProduct,
  isWeightBasedProduct,
  normalizeCatalogText,
  normalizeInventoryKg,
  normalizeSphereHierarchy,
  normalizeSphereItems,
  parseDate,
  slugify,
  sphereHierarchySlug,
  variantDisplayLabel,
  variantOptionKey,
  variantSellPrice,
} from "./commerce-helpers.js";

type Input = Record<string, any>;
const inventoryReceiptDuplicateWindowMs = 5 * 60 * 1000;
const inventoryReceiptPasswordKey = "inventory.receiptCompletionPasswordHash";
type InventoryManagementHooks = {
  assertCategoryAllowsMaterial(client: any, categoryId: string, materialOptionId: string, enforceCategoryApplicability?: boolean): Promise<void>;
  publishCatalogChange(entity: string, action: string, id?: string): void;
  queueProductStockSync(client: any, productIds: Iterable<string>): Promise<void>;
};

export class InventoryManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pos365: Pos365Service,
    private readonly hooks: InventoryManagementHooks,
  ) {}

  async gemstoneCutRules() {
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: "inventory.gemstoneCutRules" } });
    return { rules: setting ? validateGemstoneCutRules(setting.value) : defaultGemstoneCutRules, revision: setting?.updatedAt.toISOString() || "" };
  }

  async saveGemstoneCutRules(input: Input, identity: AdminIdentity) {
    this.assertInventoryAdmin(identity);
    const rules = validateGemstoneCutRules(input.rules);
    return this.prisma.$transaction(async tx => {
      // Serialize edits to the same setting, including the first save.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(73120419)`;
      const current = await tx.siteSetting.findUnique({ where: { key: "inventory.gemstoneCutRules" } });
      if (String(input.revision || "") !== (current?.updatedAt.toISOString() || "")) throw new ConflictException("Quy tắc vừa được người khác cập nhật. Hãy tải lại.");
      const saved = await tx.siteSetting.upsert({ where: { key: "inventory.gemstoneCutRules" },
        create: { key: "inventory.gemstoneCutRules", value: rules }, update: { value: rules } });
      await tx.auditLog.create({ data: { adminId: identity.id, correlationId: identity.correlationId,
        action: "GEMSTONE_CUT_RULES_UPDATED", entityType: "SITE_SETTING", entityId: "inventory.gemstoneCutRules", after: { rules } } });
      return { rules: rules as GemstoneCutRule[], revision: saved.updatedAt.toISOString() };
    });
  }

  private async validateGemstoneVariant(client: any, variant: Input, pricingMode: string, parentSku: string) {
    const setting = await client.siteSetting.findUnique({ where: { key: "inventory.gemstoneCutRules" } });
    const rules = setting ? validateGemstoneCutRules(setting.value) : defaultGemstoneCutRules;
    const rule = rules.find(row => row.id === variant.cutRuleId);
    if (!rule) throw new BadRequestException("Chọn kiểu cắt đá quý đang có trong quy tắc.");
    const size = gemstoneSizeValue(variant.sizeMode, variant.sizeMode === "DIAMETER" ? variant.diameterMm : variant.widthMm, variant.heightMm);
    const carat = String(variant.carat || "").trim(), quality = String(variant.gemstoneQuality || "").trim();
    if (String(variant.quality || "").trim() !== rule.name || String(variant.beadSize || "").trim() !== size
      || (isCaratPricing(pricingMode) && (!Number.isFinite(Number(carat)) || Number(carat) <= 0 || Number(carat) > 1000))
      || (pricingMode === "GEMSTONE_CARAT_AND_QUALITY" && !quality)
      || String(variant.sku || "").toUpperCase() !== (parentSku + codedGemstoneSkuSuffix(rule.code, size, pricingMode, carat, quality)).toUpperCase())
      throw new BadRequestException("SKU đá quý phải khớp kiểu cắt, size và thông số định giá đã chọn.");
  }

  async inventoryReceiptPasswordStatus(identity: AdminIdentity) {
    this.assertInventoryAdmin(identity);
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: inventoryReceiptPasswordKey }, select: { value: true, updatedAt: true } });
    return { configured: typeof setting?.value === "string" && setting.value.startsWith("$2"), updatedAt: setting?.updatedAt ?? null };
  }

  async setInventoryReceiptPassword(input: Input, identity: AdminIdentity) {
    this.assertInventoryAdmin(identity);
    const newPassword = typeof input.newPassword === "string" ? input.newPassword : "";
    const confirmation = typeof input.confirmation === "string" ? input.confirmation : "";
    if (newPassword.length < 12 || newPassword.length > 128) throw new BadRequestException("Mật khẩu chốt phiếu phải dài từ 12 đến 128 ký tự.");
    if (newPassword !== confirmation) throw new BadRequestException("Mật khẩu xác nhận không khớp.");

    const current = await this.prisma.siteSetting.findUnique({ where: { key: inventoryReceiptPasswordKey }, select: { value: true } });
    if (typeof current?.value === "string" && current.value.startsWith("$2")) {
      const currentPassword = typeof input.currentPassword === "string" ? input.currentPassword : "";
      if (!currentPassword || !await this.inventoryPasswordMatches(currentPassword, current.value)) throw new UnauthorizedException("Mật khẩu hiện tại không đúng.");
    }

    const passwordHash = await hash(this.inventoryPasswordDigest(newPassword), 12);
    await this.prisma.$transaction(async (tx) => {
      await tx.siteSetting.upsert({ where: { key: inventoryReceiptPasswordKey }, create: { key: inventoryReceiptPasswordKey, value: passwordHash }, update: { value: passwordHash } });
      await tx.auditLog.create({ data: {
        adminId: identity.id,
        correlationId: identity.correlationId,
        action: "INVENTORY_RECEIPT_PASSWORD_UPDATED",
        entityType: "SITE_SETTING",
        entityId: inventoryReceiptPasswordKey,
        after: { configured: true },
      } });
    });
    return { configured: true };
  }

  async importZeroStockCatalog(input: Input, identity: AdminIdentity) {
    this.assertInventoryAdmin(identity);
    const rawItems = Array.isArray(input.items) ? input.items : [];
    if (!rawItems.length || rawItems.length > 2000) throw new BadRequestException("Chọn từ 1 đến 2.000 sản phẩm để nhập tồn 0.");
    if (!this.pos365.isSyncEnabled()) throw new ConflictException("POS365 chưa bật đồng bộ; chưa tạo sản phẩm nào trong GEME.");

    const items = rawItems.map((raw: unknown) => {
      const item = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Input : {};
      const sku = String(item.sku || "").trim();
      const name = String(item.name || "").trim();
      const categoryId = String(item.categoryId || "").trim();
      const materialOptionId = String(item.materialOptionId || "").trim();
      const price = Number(item.price);
      if (!sku || sku.length > 64 || !/^[A-Za-z0-9.-]+$/.test(sku)) throw new BadRequestException("SKU phải có tối đa 64 ký tự chữ, số, dấu chấm hoặc gạch ngang.");
      if (!name || name.length > 180) throw new BadRequestException(`SKU ${sku}: tên sản phẩm phải có từ 1 đến 180 ký tự.`);
      if (!categoryId || !materialOptionId) throw new BadRequestException(`SKU ${sku}: cần xác định danh mục và loại đá trước khi nhập.`);
      if (!Number.isSafeInteger(price) || price <= 0 || price > 1_000_000_000_000) throw new BadRequestException(`SKU ${sku}: giá bán phải là số nguyên dương hợp lệ.`);
      return { sku, key: sku.toLocaleUpperCase("en"), name, categoryId, materialOptionId, price };
    });
    if (new Set(items.map((item) => item.key)).size !== items.length) throw new BadRequestException("Danh sách nhập có SKU bị lặp.");

    const categoryIds = [...new Set(items.map((item) => item.categoryId))];
    const materialIds = [...new Set(items.map((item) => item.materialOptionId))];
    const [categories, materials, products, variants] = await Promise.all([
      this.prisma.category.findMany({ where: { id: { in: categoryIds }, status: "ACTIVE" }, select: { id: true, name: true, slug: true, kind: true, level: true, usage: true } }),
      this.prisma.materialOption.findMany({ where: { id: { in: materialIds }, active: true }, select: { id: true, name: true, kind: true, scope: true } }),
      this.prisma.product.findMany({ select: { sku: true, slug: true } }),
      this.prisma.productPriceVariant.findMany({ where: { sku: { not: null } }, select: { sku: true } }),
    ]);
    const categoryById = new Map(categories.map((category) => [category.id, category]));
    const materialById = new Map(materials.map((material) => [material.id, material]));
    const expectedCategorySlugs: Record<string, string[]> = {
      NSSR: ["nhan"], NSSE: ["bong-tai"], NSSB: ["lac-tay"],
      NSSP: ["mat-day-chuyen"], NSSN: ["day-chuyen"],
    };
    for (const item of items) {
      const category = categoryById.get(item.categoryId);
      const material = materialById.get(item.materialOptionId);
      if (!category || category.kind !== "JEWELRY" || category.level !== 2 || category.usage !== "PRODUCT_CATEGORY") {
        throw new BadRequestException(`SKU ${item.sku}: danh mục trang sức cấp sản phẩm không tồn tại hoặc đang ẩn.`);
      }
      if (!material || material.kind !== "STONE" || material.scope !== "JEWELRY") {
        throw new BadRequestException(`SKU ${item.sku}: loại đá không nằm trong danh sách đá trang sức đang hoạt động.`);
      }
      const normalizedSku = item.sku.toLocaleUpperCase("en");
      const categoryPrefix = normalizedSku.startsWith("Z-") ? normalizedSku.slice(2, 6) : normalizedSku.slice(0, 4);
      const allowedSlugs = expectedCategorySlugs[categoryPrefix];
      if (allowedSlugs && !allowedSlugs.includes(category.slug)) {
        throw new BadRequestException(`SKU ${item.sku}: danh mục ${category.name} không khớp quy ước mã hàng.`);
      }
    }

    const existingKeys = new Set([
      ...products.map((product) => product.sku.toLocaleUpperCase("en")),
      ...variants.map((variant) => String(variant.sku || "").toLocaleUpperCase("en")),
    ].filter(Boolean));
    const remoteMatches = await this.pos365.lookupProductSkus(items.map((item) => item.sku));
    const remoteBySku = new Map<string, typeof remoteMatches>();
    for (const remote of remoteMatches) {
      const key = remote.sku.toLocaleUpperCase("en");
      remoteBySku.set(key, [...(remoteBySku.get(key) || []), remote]);
    }

    const results: Array<{ sku: string; status: "CREATED" | "ALREADY_IN_GEME" | "ALREADY_IN_POS" | "DUPLICATE_IN_POS"; posStock?: number | null; productId?: string }> = [];
    const toCreate = items.filter((item) => {
      if (existingKeys.has(item.key)) { results.push({ sku: item.sku, status: "ALREADY_IN_GEME" }); return false; }
      const remote = remoteBySku.get(item.key) || [];
      if (remote.length > 1) { results.push({ sku: item.sku, status: "DUPLICATE_IN_POS" }); return false; }
      if (remote.length === 1) { results.push({ sku: item.sku, status: "ALREADY_IN_POS", posStock: remote[0].onHand }); return false; }
      return true;
    });

    const usedSlugs = new Set(products.map((product) => product.slug));
    const created: Array<{ sku: string; id: string }> = [];
    for (let offset = 0; offset < toCreate.length; offset += 100) {
      const batch = toCreate.slice(offset, offset + 100);
      const batchCreated = await this.prisma.$transaction(async (tx) => {
        const output: Array<{ sku: string; id: string }> = [];
        for (const item of batch) {
          const category = categoryById.get(item.categoryId)!;
          const material = materialById.get(item.materialOptionId)!;
          const baseSlug = slugify(`${item.name} ${item.sku}`).slice(0, 210) || `product-${item.sku.toLocaleLowerCase("en")}`;
          let slug = baseSlug;
          for (let suffix = 1; usedSlugs.has(slug); suffix += 1) slug = `${baseSlug.slice(0, 210)}-${suffix}`.slice(0, 220);
          usedSlugs.add(slug);
          const product = await tx.product.create({ data: {
            sku: item.sku,
            name: item.name,
            slug,
            kind: "JEWELRY",
            categoryId: category.id,
            materialOptionId: material.id,
            status: "DRAFT",
            price: item.price,
            stock: 0,
            stockKg: 0,
            minimumStock: 0,
            pos365PriceSyncStatus: "PENDING",
            pos365PriceSyncAttempts: 0,
            pos365PriceSyncNextAttemptAt: new Date(),
          }, select: { id: true, sku: true } });
          await tx.auditLog.create({ data: {
            adminId: identity.id,
            correlationId: identity.correlationId,
            action: "ZERO_STOCK_CATALOG_IMPORTED",
            entityType: "PRODUCT",
            entityId: product.id,
            after: { sku: product.sku, categoryId: category.id, materialOptionId: material.id, price: item.price, stock: 0, status: "DRAFT", source: "wholesale-zero-stock" },
          } });
          output.push({ sku: product.sku, id: product.id });
        }
        return output;
      }, { timeout: 30000 });
      created.push(...batchCreated);
      for (const product of batchCreated) this.hooks.publishCatalogChange("product", "created", product.id);
    }
    results.push(...created.map((product) => ({ sku: product.sku, status: "CREATED" as const, productId: product.id })));
    return {
      created: created.length,
      alreadyInGeme: results.filter((result) => result.status === "ALREADY_IN_GEME").length,
      alreadyInPos: results.filter((result) => result.status === "ALREADY_IN_POS").length,
      duplicateInPos: results.filter((result) => result.status === "DUPLICATE_IN_POS").length,
      posSyncQueued: created.length,
      stockChanged: 0,
      results,
    };
  }

  private assertInventoryAdmin(identity: AdminIdentity) {
    if (!identity?.id || !["ADMIN", "SUPER_ADMIN"].includes(identity.role)) throw new ForbiddenException("Chỉ tài khoản Admin mới được quản lý hoặc chốt phiếu nhập kho.");
  }

  private async assertInventoryReceiptPassword(input: Input, identity: AdminIdentity) {
    this.assertInventoryAdmin(identity);
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: inventoryReceiptPasswordKey }, select: { value: true } });
    if (typeof setting?.value !== "string" || !setting.value.startsWith("$2")) throw new ConflictException("Chưa thiết lập mật khẩu chốt phiếu nhập. Admin hãy tạo mật khẩu trong Cài đặt trước.");
    const password = typeof input.authorizationPassword === "string" ? input.authorizationPassword : "";
    if (!password || password.length > 128 || !await this.inventoryPasswordMatches(password, setting.value)) throw new UnauthorizedException("Mật khẩu chốt phiếu không đúng. Phiếu chưa được lưu và tồn kho chưa thay đổi.");
  }

  private async inventoryPasswordMatches(password: string, storedHash: string) {
    try {
      return await compare(this.inventoryPasswordDigest(password), storedHash) || await compare(password, storedHash);
    } catch {
      return false;
    }
  }

  private inventoryPasswordDigest(password: string) {
    return createHash("sha256").update(password, "utf8").digest("hex");
  }

  async claimOfflinePosDevice(deviceIdInput: unknown) {
    const deviceId = String(deviceIdInput || "").trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(deviceId)) {
      throw new BadRequestException("Mã thiết bị POS offline không hợp lệ.");
    }
    const rows = await this.prisma.$queryRaw<Array<{ value: unknown }>>`
      INSERT INTO site_settings (key, value, updated_at)
      VALUES ('pos.offlineDevice', jsonb_build_object('deviceId', ${deviceId}::text, 'registeredAt', to_jsonb(now())), now())
      ON CONFLICT (key) DO UPDATE SET updated_at = now()
      WHERE site_settings.value->>'deviceId' = ${deviceId}::text
      RETURNING value
    `;
    if (!rows.length) throw new ConflictException("Máy POS offline đã được đăng ký trên một thiết bị khác. Chỉ một máy được phép bán offline.");
    return { authorized: true, deviceId, registeredAt: (rows[0].value as any)?.registeredAt ?? null };
  }

  async releaseOfflinePosDevice() {
    await this.prisma.siteSetting.deleteMany({ where: { key: "pos.offlineDevice" } });
    return { released: true };
  }

  async isOfflinePosDeviceRegistered(deviceId: string, registeredAt: string) {
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: "pos.offlineDevice" }, select: { value: true } });
    const value = setting?.value as { deviceId?: string; registeredAt?: string } | undefined;
    return value?.deviceId === deviceId && value?.registeredAt === registeredAt;
  }

  async offlinePosStockReserves() {
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: "pos.offlineStockReserves" }, select: { value: true, updatedAt: true } });
    const value = setting?.value as { reserves?: unknown } | undefined;
    const reserves = value?.reserves && typeof value.reserves === "object" && !Array.isArray(value.reserves) ? value.reserves : {};
    return { reserves, updatedAt: setting?.updatedAt ?? null };
  }

  async saveOfflinePosStockReserves(raw: unknown) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new BadRequestException("Danh sách tồn dự phòng theo SKU không hợp lệ.");
    const requested = raw as Record<string, unknown>;
    const entries = Object.entries(requested);
    if (entries.length > 5000) throw new BadRequestException("Chỉ cấu hình tối đa 5.000 SKU trong một lần lưu.");
    const normalized: Record<string, number> = {};
    for (const [skuInput, value] of entries) {
      const sku = skuInput.trim();
      const count = Number(value);
      if (!sku || !Number.isInteger(count) || count < 0 || count > 10000) throw new BadRequestException(`Số dự phòng của SKU ${sku || "không rõ"} phải là số nguyên từ 0 đến 10.000.`);
      if (count > 0) normalized[sku] = count;
    }
    const products = await this.prisma.product.findMany({
      where: { OR: [{ sku: { in: Object.keys(normalized) } }, { variants: { some: { sku: { in: Object.keys(normalized) } } } }] },
      select: { id: true, sku: true, stock: true, stockKg: true, variants: { select: { sku: true, stock: true } }, sphereItems: { where: { status: "AVAILABLE" }, select: { weightKg: true } } },
    });
    const skuProduct = new Map<string, { product: typeof products[number]; stock: number }>();
    for (const product of products) {
      skuProduct.set(product.sku, { product, stock: product.stock });
      for (const variant of product.variants) if (variant.sku) skuProduct.set(variant.sku, { product, stock: variant.stock });
    }
    const missing = Object.keys(normalized).filter((sku) => !skuProduct.has(sku));
    if (missing.length) throw new BadRequestException(`Không tìm thấy SKU để cấu hình: ${missing.slice(0, 10).join(", ")}${missing.length > 10 ? "…" : ""}.`);
    for (const [sku, count] of Object.entries(normalized)) {
      const row = skuProduct.get(sku)!;
      const hasVariants = row.product.variants.some((variant) => variant.sku === sku);
      const sphereManaged = row.product.sphereItems.length > 0;
      if (count > row.stock) throw new BadRequestException(`Tồn dự phòng ${sku} (${count}) vượt tồn hiện có (${row.stock}).`);
      if (sphereManaged && count > row.product.sphereItems.length) throw new BadRequestException(`Tồn dự phòng ${sku} vượt số món cân kg đang sẵn có.`);
      if (hasVariants && sku === row.product.sku) throw new BadRequestException(`SKU cha ${sku} có biến thể; hãy cấu hình dự phòng trên từng SKU biến thể.`);
    }
    for (const product of products) {
      const variantReserveTotal = product.variants.reduce((sum, variant) => sum + (variant.sku ? normalized[variant.sku] || 0 : 0), 0);
      if (variantReserveTotal > product.stock) throw new BadRequestException(`Tồn dự phòng các biến thể của ${product.sku} (${variantReserveTotal}) vượt tồn SKU cha (${product.stock}).`);
    }
    const setting = await this.prisma.siteSetting.upsert({
      where: { key: "pos.offlineStockReserves" },
      create: { key: "pos.offlineStockReserves", value: { reserves: normalized } },
      update: { value: { reserves: normalized } },
      select: { updatedAt: true },
    });
    this.hooks.publishCatalogChange("product", "updated");
    return { reserves: normalized, updatedAt: setting.updatedAt };
  }

  /** Administrative taxonomy for weight-managed physical items (currently spheres).
   * It deliberately does not use Category: those rows describe storefront navigation,
   * while this hierarchy describes a product's stone and quality source of truth. */
  async sphereStoneCatalogAdmin() {
    return this.prisma.sphereStoneGroup.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true, name: true, slug: true, sortOrder: true, isActive: true,
        stoneTypes: {
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          select: {
            id: true, groupId: true, name: true, slug: true, sortOrder: true, isActive: true,
            _count: { select: { products: true } },
          },
        },
      },
    });
  }

  private sphereStoneText(value: unknown, label: string) {
    const text = String(value || "").trim().replace(/\s+/g, " ").slice(0, 120);
    if (text.length < 2) throw new BadRequestException(`${label} cần có ít nhất 2 ký tự.`);
    return text;
  }

  private sphereStoneSlug(value: unknown, fallback: string) {
    const slug = sphereHierarchySlug(String(value || "").trim() || fallback);
    if (!slug) throw new BadRequestException("Slug loại đá không hợp lệ.");
    return slug;
  }

  private async nextSphereStoneSortOrder(model: "group" | "type", groupId?: string) {
    const aggregate = model === "group"
      ? await this.prisma.sphereStoneGroup.aggregate({ _max: { sortOrder: true } })
      : await this.prisma.sphereStoneType.aggregate({ where: groupId ? { groupId } : undefined, _max: { sortOrder: true } });
    return Number(aggregate._max.sortOrder || 0) + 1;
  }

  async saveSphereStoneGroup(input: Input, id?: string) {
    const current = id ? await this.prisma.sphereStoneGroup.findUnique({ where: { id } }) : null;
    if (id && !current) throw new NotFoundException("Không tìm thấy nhóm đá Vật phẩm.");
    const name = this.sphereStoneText(input.name ?? current?.name, "Tên nhóm đá");
    const slug = this.sphereStoneSlug(input.slug, name);
    const duplicate = await this.prisma.sphereStoneGroup.findFirst({ where: { slug, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
    if (duplicate) throw new ConflictException("Slug nhóm đá Vật phẩm đã tồn tại.");
    const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Math.max(0, Math.floor(Number(input.sortOrder))) : (current?.sortOrder ?? await this.nextSphereStoneSortOrder("group"));
    const data = { name, slug, sortOrder, isActive: typeof input.isActive === "boolean" ? input.isActive : (current?.isActive ?? true) };
    if (id) await this.prisma.sphereStoneGroup.update({ where: { id }, data });
    else await this.prisma.sphereStoneGroup.create({ data });
    return this.sphereStoneCatalogAdmin();
  }

  async saveSphereStoneType(input: Input, id?: string) {
    const current = id ? await this.prisma.sphereStoneType.findUnique({ where: { id } }) : null;
    if (id && !current) throw new NotFoundException("Không tìm thấy loại đá Vật phẩm.");
    const groupId = String(input.groupId || current?.groupId || "").trim();
    if (!groupId || !await this.prisma.sphereStoneGroup.findUnique({ where: { id: groupId }, select: { id: true } })) throw new BadRequestException("Hãy chọn nhóm đá mẹ hợp lệ.");
    const name = this.sphereStoneText(input.name ?? current?.name, "Tên loại đá");
    const slug = this.sphereStoneSlug(input.slug, name);
    const duplicate = await this.prisma.sphereStoneType.findFirst({ where: { groupId, slug, ...(id ? { NOT: { id } } : {}) }, select: { id: true } });
    if (duplicate) throw new ConflictException("Loại đá này đã có trong nhóm đá mẹ đã chọn.");
    const sortOrder = Number.isFinite(Number(input.sortOrder)) ? Math.max(0, Math.floor(Number(input.sortOrder))) : (current?.sortOrder ?? await this.nextSphereStoneSortOrder("type", groupId));
    const data = { groupId, name, slug, sortOrder, isActive: typeof input.isActive === "boolean" ? input.isActive : (current?.isActive ?? true) };
    if (id) await this.prisma.sphereStoneType.update({ where: { id }, data });
    else await this.prisma.sphereStoneType.create({ data });
    return this.sphereStoneCatalogAdmin();
  }

  private cleanSkuPrefix(value: unknown) {
    const prefix = String(value || "").trim().toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "");
    if (!prefix || prefix.length > 16) throw new BadRequestException("Mã tiền tố phải có từ 1 đến 16 ký tự chữ hoặc số.");
    return prefix;
  }

  async saveInventorySkuRules(input: Input) {
    const rawRules = Array.isArray(input.rules) ? input.rules : [];
    const categoryIds = [...new Set(rawRules.map((rule: Input) => String(rule.categoryId || "")).filter(Boolean))];
    const categories = categoryIds.length ? await this.prisma.category.findMany({ where: { id: { in: categoryIds }, status: "ACTIVE" }, select: { id: true, slug: true, kind: true, usage: true, level: true, parentId: true } }) : [];
    if (categories.length !== categoryIds.length || categories.some((category) => !(category.usage === "PRODUCT_CATEGORY" && category.level >= 2 || category.kind === "GEMSTONE" && category.usage === "GEMSTONE_TYPE" && category.level === 2))) {
      throw new BadRequestException("Chỉ tạo quy tắc cho danh mục sản phẩm đang hoạt động đã được tạo.");
    }
    const materialIds = [...new Set(rawRules.flatMap((rule: Input) => [
      ...(Array.isArray(rule.materialOptionIds) ? rule.materialOptionIds.map((id: unknown) => String(id || "")) : []),
      ...(Array.isArray(rule.materialPrefixes) ? rule.materialPrefixes.map((entry: Input) => String(entry.materialOptionId || "")) : []),
    ]).filter(Boolean))];
    const materials = materialIds.length ? await this.prisma.materialOption.findMany({ where: { id: { in: materialIds }, active: true, kind: "STONE" }, select: { id: true, scope: true } }) : [];
    const normalized = rawRules.map((rule: Input) => {
      const category = categories.find((item) => item.id === String(rule.categoryId));
      if (!category) throw new BadRequestException("Danh mục trong quy tắc không hợp lệ.");
      const isGemstoneTypeRule = category.usage === "GEMSTONE_TYPE";
      const skuFormat = rule.skuFormat === "BANGLE_SHAPE_QUALITY_SIZE" ? "BANGLE_SHAPE_QUALITY_SIZE" : "SEQUENTIAL";
      if (skuFormat === "BANGLE_SHAPE_QUALITY_SIZE" && (category.kind !== "JEWELRY" || category.slug !== "vong-kieng")) {
        throw new BadRequestException("Quy tắc dáng, chất lượng và size chỉ áp dụng cho danh mục Vòng Kiềng.");
      }
      const prefix = this.cleanSkuPrefix(rule.prefix);
      const hasMaterialList = !isGemstoneTypeRule && Array.isArray(rule.materialOptionIds);
      const materialOptionIds = isGemstoneTypeRule ? [] : hasMaterialList
        ? [...new Set((rule.materialOptionIds as unknown[]).map((id) => String(id || "")).filter(Boolean))]
        : undefined;
      if (hasMaterialList && materialOptionIds!.length !== (rule.materialOptionIds as unknown[]).length) {
        throw new BadRequestException("Danh sách loại đá trong quy tắc bị trùng hoặc rỗng.");
      }
      const expectedScope = category.kind === "GEMSTONE" ? "GEMSTONE" : "JEWELRY";
      for (const materialId of materialOptionIds || []) {
        const material = materials.find((item) => item.id === materialId);
        if (!material || material.scope !== expectedScope) throw new BadRequestException("Loại đá phải đang hoạt động và thuộc đúng nhóm danh mục.");
      }
      const materialPrefixes = isGemstoneTypeRule ? [] : Array.isArray(rule.materialPrefixes) ? rule.materialPrefixes.map((entry: Input) => {
        const material = materials.find((item) => item.id === String(entry.materialOptionId || ""));
        if (!material || material.scope !== expectedScope) throw new BadRequestException("Loại đá phải đang hoạt động và thuộc đúng nhóm danh mục.");
        if (hasMaterialList && !materialOptionIds!.includes(material.id)) throw new BadRequestException("Chỉ cấu hình tiền tố cho loại đá đã chọn áp dụng trong danh mục.");
        return { materialOptionId: material.id, prefix: this.cleanSkuPrefix(entry.prefix) };
      }) : [];
      if (new Set(materialPrefixes.map((entry: Input) => entry.materialOptionId)).size !== materialPrefixes.length) throw new BadRequestException("Một loại đá chỉ được cấu hình một tiền tố trong mỗi danh mục.");
      if (skuFormat === "BANGLE_SHAPE_QUALITY_SIZE") {
        const allowedMaterialIds = materialOptionIds || materialPrefixes.map((entry: Input) => entry.materialOptionId);
        if (!allowedMaterialIds.length || allowedMaterialIds.some((id: string) => !materialPrefixes.some((entry: Input) => entry.materialOptionId === id))) {
          throw new BadRequestException("Mỗi loại đá áp dụng cho Vòng Kiềng cần có mã đá để ghép vào SKU.");
        }
      }
      return { categoryId: category.id, prefix, skuFormat, ...(hasMaterialList ? { materialOptionIds } : {}), materialPrefixes };
    });
    if (new Set(normalized.map((rule: Input) => rule.categoryId)).size !== normalized.length) throw new BadRequestException("Mỗi danh mục chỉ được có một quy tắc mã hàng.");
    const prefixOwners = new Map<string, Set<string>>();
    for (const rule of normalized) {
      const expandedPrefixes = [rule.prefix, ...rule.materialPrefixes.map((entry: Input) => `${rule.prefix}${entry.prefix}`)];
      const category = categories.find((item) => item.id === rule.categoryId);
      const sharedJewelryStoneCode = canShareJewelryStoneCode(category?.kind, rule.skuFormat);
      if (!sharedJewelryStoneCode && new Set(expandedPrefixes).size !== expandedPrefixes.length) {
        throw new BadRequestException("Các tiền tố trong cùng danh mục bị trùng nhau. Hãy chọn mã khác để tránh trùng SKU.");
      }
      for (const prefix of expandedPrefixes) {
        const owners = prefixOwners.get(prefix) ?? new Set<string>();
        owners.add(rule.categoryId);
        prefixOwners.set(prefix, owners);
      }
    }
    for (const [prefix, owners] of prefixOwners) {
      if (owners.size < 2) continue;
      const ownerCategories = categories.filter((category) => owners.has(category.id));
      const sharedParentId = ownerCategories[0]?.parentId;
      const maySharePrefix = Boolean(sharedParentId)
        && ownerCategories.length === owners.size
        && ownerCategories.every((category) => category.parentId === sharedParentId && category.level === ownerCategories[0]?.level && category.usage === "PRODUCT_CATEGORY");
      if (!maySharePrefix) throw new BadRequestException(`Tiền tố ${prefix} chỉ được dùng chung giữa các danh mục con cùng cấp trong một nhóm.`);
    }
    await this.prisma.siteSetting.upsert({ where: { key: "inventory.skuRules" }, create: { key: "inventory.skuRules", value: normalized as any }, update: { value: normalized as any } });
    return { rules: normalized };
  }

  private receiptNumberPrefix(date: Date) {
    return `PN${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}${String(date.getUTCDate()).padStart(2, "0")}-`;
  }

  private async nextReceiptNumber(client: any, date: Date) {
    const prefix = this.receiptNumberPrefix(date);
    const existing = await client.inventoryReceipt.findMany({ where: { receiptNo: { startsWith: prefix } }, select: { receiptNo: true } });
    const max = existing.reduce((largest: number, row: { receiptNo: string }) => {
      const suffix = Number(row.receiptNo.slice(prefix.length));
      return Number.isInteger(suffix) && suffix > largest ? suffix : largest;
    }, 0);
    return `${prefix}${String(max + 1).padStart(2, "0")}`;
  }

  async nextInventoryReceiptNumber(dateInput?: string) {
    const date = parseDate(dateInput);
    return { receiptNo: await this.nextReceiptNumber(this.prisma, date) };
  }

  inventoryReceipts(limitInput?: string) {
    const limit = Math.min(Math.max(Number(limitInput) || 100, 1), 500);
    return this.prisma.inventoryReceipt.findMany({
      select: { id: true, receiptNo: true, receivedAt: true, supplierName: true, receiver: true, warehouseName: true, totalQuantity: true, totalQuantityKg: true, totalQuantityCarat: true, totalAmount: true, status: true, pos365SyncStatus: true, pos365SyncCode: true, pos365SyncError: true, pos365SyncedAt: true },
      orderBy: { receivedAt: "desc" }, take: limit,
    });
  }

  async reconcileInventoryReceiptsFromPos(receiptIdsInput: unknown) {
    const receiptIds = Array.isArray(receiptIdsInput)
      ? [...new Set(receiptIdsInput.filter((id): id is string => typeof id === "string").map((id) => id.trim()).filter(Boolean))].slice(0, 50)
      : [];
    if (!receiptIds.length) throw new BadRequestException("Chọn ít nhất một phiếu đã đồng bộ POS365 để đối soát.");

    const candidates = await this.prisma.inventoryReceipt.findMany({
      where: { id: { in: receiptIds }, status: "COMPLETED", pos365SyncCode: { not: null } },
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
    const result = { checked: 0, stillInPos: 0, canceled: [] as string[], skipped: receiptIds.length - candidates.length, errors: [] as string[] };
    const changedProductIds = new Set<string>();

    for (const candidate of candidates) {
      const code = String(candidate.pos365SyncCode || "").trim();
      if (!code) { result.skipped += 1; continue; }
      let exists: boolean;
      try { exists = await this.pos365.purchaseOrderExists(code); }
      catch (error) {
        result.errors.push(`${candidate.receiptNo}: ${error instanceof Error ? error.message : "Không thể kiểm tra POS365."}`);
        continue;
      }
      result.checked += 1;
      if (exists) { result.stillInPos += 1; continue; }

      try {
        const canceled = await this.prisma.$transaction(async (tx) => {
          const current = await tx.inventoryReceipt.findUnique({ where: { id: candidate.id }, include: { items: true } });
          if (!current || current.status !== "COMPLETED" || current.pos365SyncCode !== code) return null;

          const issues: string[] = [];
          const affected = new Set<string>();
          for (const item of current.items) {
            const requested = Math.max(0, Number(item.quantity) || 0);
            const requestedKg = Math.max(0, Number(item.quantityKg) || 0);
            const requestedCarat = Math.max(0, Number(item.quantityCarat) || 0);
            if ((!requested && !requestedKg && !requestedCarat) || !item.productId) {
              if (!item.productId && (requested || requestedKg || requestedCarat)) issues.push(`${item.productSku}: không còn liên kết sản phẩm trong GEME`);
              continue;
            }
            if (item.quantityCarat != null) {
              const product = await tx.product.findUnique({ where: { id: item.productId }, select: { id: true, stock: true, stockCarat: true } });
              if (!product || product.stockCarat == null) { issues.push(`${item.productSku}: không tìm thấy tồn carat để đối trừ`); continue; }
              const before = Number(product.stockCarat);
              if (before + 0.000001 < requestedCarat) { issues.push(`${item.productSku}: tồn carat không đủ để đối trừ`); continue; }
              const after = Math.round((before - requestedCarat) * 1000) / 1000;
              await tx.product.update({ where: { id: product.id }, data: { stockCarat: after } });
              await tx.inventoryMovement.create({ data: { productId: product.id, productName: item.productName, productSku: item.productSku,
                type: "OUT", quantity: 0, quantityCarat: requestedCarat, stockBefore: product.stock, stockAfter: product.stock,
                stockBeforeCarat: before, stockAfterCarat: after, reference: `POS365-${current.receiptNo}`,
                note: `Đối trừ phiếu ${current.receiptNo} đã bị xóa trên POS365.` } });
              affected.add(product.id);
              continue;
            }
            if (item.variantId) {
              const variant = await tx.productPriceVariant.findUnique({ where: { id: item.variantId }, select: { id: true, productId: true, sku: true, quality: true, shape: true, beadSize: true, carat: true, gemstoneQuality: true, stock: true } });
              if (!variant) { issues.push(`${item.productSku}: không tìm thấy SKU biến thể để đối trừ`); continue; }
              const before = Number(variant.stock) || 0;
              const deducted = Math.min(before, requested);
              if (deducted < requested) issues.push(`${item.productSku}: cần trừ ${requested}, tồn GEME chỉ còn ${before}`);
              if (!deducted) continue;
              const after = before - deducted;
              await tx.productPriceVariant.update({ where: { id: variant.id }, data: { stock: after } });
              const siblings = await tx.productPriceVariant.findMany({ where: { productId: variant.productId }, select: { stock: true } });
              const productStock = siblings.reduce((sum, row) => sum + row.stock, 0);
              await tx.product.update({ where: { id: variant.productId }, data: { stock: productStock, soldOutAt: productStock > 0 ? null : new Date() } });
              await tx.inventoryMovement.create({ data: {
                productId: variant.productId, variantId: variant.id, productName: item.productName, productSku: item.productSku,
                variantLabel: variantDisplayLabel(variant), type: "OUT", quantity: deducted, stockBefore: before, stockAfter: after,
                reference: `POS365-${current.receiptNo}`, note: `Đối trừ phiếu ${current.receiptNo} đã bị xóa trên POS365.`,
              } });
              affected.add(variant.productId);
            } else {
              const product = await tx.product.findUnique({ where: { id: item.productId }, select: { id: true, sku: true, name: true, kind: true, stock: true, stockKg: true } });
              if (!product) { issues.push(`${item.productSku}: không tìm thấy sản phẩm để đối trừ`); continue; }
              if (isWeightBasedProduct(product)) {
                if (!requestedKg) { issues.push(`${item.productSku}: thiếu khối lượng kg của dòng nhập`); continue; }
                const beforeKg = Number(product.stockKg) || 0;
                const deductedKg = Math.min(beforeKg, requestedKg);
                if (deductedKg < requestedKg) issues.push(`${item.productSku}: cần trừ ${requestedKg} kg, tồn GEME chỉ còn ${beforeKg} kg`);
                if (!deductedKg) continue;
                const afterKg = Math.round((beforeKg - deductedKg) * inventoryKgScale) / inventoryKgScale;
                await tx.product.update({ where: { id: product.id }, data: { stockKg: afterKg, soldOutAt: afterKg > 0 ? null : new Date() } });
                await tx.inventoryMovement.create({ data: {
                  productId: product.id, productName: item.productName, productSku: item.productSku, type: "OUT",
                  quantity: 0, quantityKg: deductedKg, stockBefore: product.stock, stockAfter: product.stock,
                  stockBeforeKg: beforeKg, stockAfterKg: afterKg, reference: `POS365-${current.receiptNo}`,
                  note: `Đối trừ phiếu ${current.receiptNo} đã bị xóa trên POS365.`,
                } });
                affected.add(product.id);
                continue;
              }
              const before = Number(product.stock) || 0;
              const deducted = Math.min(before, requested);
              if (deducted < requested) issues.push(`${item.productSku}: cần trừ ${requested}, tồn GEME chỉ còn ${before}`);
              if (!deducted) continue;
              const after = before - deducted;
              await tx.product.update({ where: { id: product.id }, data: { stock: after, soldOutAt: after > 0 ? null : new Date() } });
              await tx.inventoryMovement.create({ data: {
                productId: product.id, productName: item.productName, productSku: item.productSku, type: "OUT",
                quantity: deducted, stockBefore: before, stockAfter: after, reference: `POS365-${current.receiptNo}`,
                note: `Đối trừ phiếu ${current.receiptNo} đã bị xóa trên POS365.`,
              } });
              affected.add(product.id);
            }
          }

          await tx.inventoryReceipt.update({
            where: { id: current.id },
            data: {
              status: "CANCELLED",
              pos365SyncStatus: "DELETED",
              pos365SyncError: issues.length ? `Phiếu đã xóa trên POS365; cần kiểm tra đối trừ tồn: ${issues.join("; ")}`.slice(0, 2000) : null,
            },
          });
          await this.hooks.queueProductStockSync(tx, affected);
          return { receiptNo: current.receiptNo, productIds: [...affected] };
        }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 60_000 });
        if (canceled) {
          result.canceled.push(canceled.receiptNo);
          for (const id of canceled.productIds) changedProductIds.add(id);
        } else result.skipped += 1;
      } catch (error) {
        result.errors.push(`${candidate.receiptNo}: ${error instanceof Error ? error.message : "Không thể cập nhật phiếu trong GEME."}`);
      }
    }

    for (const id of changedProductIds) this.hooks.publishCatalogChange("product", "updated", id);
    return result;
  }

  async inventoryReceipt(id: string) {
    const receipt = await this.prisma.inventoryReceipt.findUnique({
      where: { id },
      include: {
        items: {
          orderBy: { createdAt: "asc" },
          include: { variant: { select: { sku: true, quality: true, shape: true, beadSize: true, carat: true, gemstoneQuality: true } } },
        },
        sphereItems: {
          orderBy: { sortOrder: "asc" },
          select: { id: true, productId: true, label: true, weightKg: true, status: true, sortOrder: true },
        },
      },
    });
    if (!receipt) throw new NotFoundException("Không tìm thấy phiếu nhập kho.");
    return receipt;
  }

  async inventoryIssues(query: Record<string, string> = {}) {
    const where: Input = {};
    if (query.from || query.to) {
      const issuedAt: Input = {};
      if (query.from) issuedAt.gte = parseDate(query.from);
      if (query.to) {
        const end = parseDate(query.to);
        end.setUTCHours(0, 0, 0, 0);
        end.setUTCDate(end.getUTCDate() + 1);
        issuedAt.lt = end;
      }
      where.issuedAt = issuedAt;
    }
    const reason = String(query.reason || "");
    if (["ORDER", "CUSTOMER", "TRANSFER", "OTHER"].includes(reason)) where.reason = reason;
    const term = String(query.search || "").normalize("NFKC").trim().slice(0, 120);
    if (term) where.OR = [
      { issueNo: { contains: term, mode: "insensitive" } },
      { recipient: { contains: term, mode: "insensitive" } },
      { note: { contains: term, mode: "insensitive" } },
      { items: { some: { OR: [
        { productName: { contains: term, mode: "insensitive" } },
        { productSku: { contains: term, mode: "insensitive" } },
      ] } } },
    ];
    return this.prisma.inventoryIssue.findMany({
      where, orderBy: [{ issuedAt: "desc" }, { createdAt: "desc" }], take: 1000,
      include: { items: { orderBy: { createdAt: "asc" } } },
    });
  }

  async createInventoryIssue(input: Input) {
    const rawItems = Array.isArray(input.items) ? input.items : [];
    if (!rawItems.length) throw new BadRequestException("Phiếu xuất cần ít nhất một mặt hàng.");
    const items: Input[] = rawItems.map((item: Input) => {
      const productId = String(item.productId || "");
      const variantId = String(item.variantId || "") || null;
      const sphereItemId = String(item.sphereItemId || "") || null;
      const quantity = Number(item.quantity);
      if (!productId) throw new BadRequestException("Chọn sản phẩm cho mỗi dòng xuất.");
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000) throw new BadRequestException("Số lượng xuất phải là số nguyên từ 1 đến 100.000.");
      if (variantId && sphereItemId) throw new BadRequestException("Một dòng xuất không thể vừa chọn biến thể vừa chọn món vật phẩm.");
      return { productId, variantId, sphereItemId, quantity };
    });
    const uniqueLines = new Set(items.map((item) => `${item.productId}:${item.variantId || item.sphereItemId || ""}`));
    if (uniqueLines.size !== items.length) throw new BadRequestException("Mỗi sản phẩm hoặc phiên bản chỉ được có một dòng trong phiếu.");
    const reason = String(input.reason || "").toUpperCase();
    if (!["ORDER", "CUSTOMER", "TRANSFER", "OTHER"].includes(reason)) throw new BadRequestException("Chọn lý do xuất kho hợp lệ.");
    const issuedAt = parseDate(input.issuedAt || input.date);
    const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
    if (!Number.isSafeInteger(totalQuantity)) throw new BadRequestException("Tổng số lượng trong phiếu vượt giới hạn.");
    const issueId = randomUUID();
    const dateKey = `${issuedAt.getUTCFullYear()}${String(issuedAt.getUTCMonth() + 1).padStart(2, "0")}${String(issuedAt.getUTCDate()).padStart(2, "0")}`;
    const issueNo = `PX${dateKey}-${issueId.slice(0, 6).toUpperCase()}`;
    const changedProductIds: string[] = [];
    try {
      const issue = await this.prisma.$transaction(async (tx) => {
        const prepared: Input[] = [];
        for (const item of items) {
          const product = await tx.product.findUnique({
            where: { id: item.productId },
            include: {
              category: true, materialOption: true, gemstoneType: true, variants: { orderBy: { sortOrder: "asc" } },
              sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, weightKg: true, price: true, status: true } },
              _count: { select: { sphereItems: true } },
            },
          });
          if (!product) throw new NotFoundException("Không tìm thấy sản phẩm trong kho.");
          const variant = item.variantId ? product.variants.find((row) => row.id === item.variantId) : null;
          if (item.variantId && !variant) throw new BadRequestException("Phiên bản không thuộc sản phẩm đã chọn.");
          if (!variant && product.variants.length) throw new BadRequestException(`Chọn phiên bản cụ thể cho ${product.name} để trừ đúng số lượng tồn.`);
          const isWeightBased = isWeightBasedProduct(product);
          let sphereItem: Input | null = null;
          if (isWeightBased) {
            if (variant) throw new BadRequestException(`Vật phẩm ${product.name} đang quản lý theo từng món/kg, không xuất theo biến thể.`);
            if (!item.sphereItemId || item.quantity !== 1) throw new BadRequestException(`Chọn một món cụ thể của ${product.name} để xuất đúng số lượng và kg.`);
            if (!physicalSphereInventoryMatches(product)) throw new ConflictException(`Tồn số lượng và kg của ${product.name} chưa khớp danh sách từng món. GEME cần kiểm tra kho.`);
            sphereItem = product.sphereItems.find((row: any) => row.id === item.sphereItemId) || null;
            if (!sphereItem || Number(sphereItem.weightKg) <= 0) throw new BadRequestException(`Món vật phẩm đã chọn của ${product.name} không còn trong kho.`);
          } else if (item.sphereItemId) throw new BadRequestException(`Sản phẩm ${product.name} không quản lý tồn theo từng món/kg.`);
          const unitPrice = sphereItem ? Number(sphereItem.price) || 0 : variantSellPrice(product, variant);
          const lineTotal = unitPrice * item.quantity;
          if (!Number.isSafeInteger(lineTotal) || lineTotal > 100000000000000) throw new BadRequestException("Giá trị dòng xuất vượt giới hạn.");
          const variantLabel = variantDisplayLabel(variant);
          const stoneName = product.kind === "GEMSTONE" ? product.gemstoneType?.name || product.materialOption?.name || null : product.materialOption?.name || null;
          prepared.push({ ...item, product, variant, sphereItem, quantityKg: sphereItem ? Number(sphereItem.weightKg) : null, unitPrice, lineTotal, variantLabel: sphereItem ? `${product.sphereQuality || "Vật phẩm"} · ${Number(sphereItem.weightKg)} kg` : variantLabel, stoneName });
        }
        const totalAmount = prepared.reduce((sum, item) => sum + item.lineTotal, 0);
        if (!Number.isSafeInteger(totalAmount) || totalAmount > 99999999999999) throw new BadRequestException("Tổng giá trị phiếu xuất vượt giới hạn.");
        const totalQuantityKg = Math.round(prepared.reduce((sum, item) => sum + (Number(item.quantityKg) || 0), 0) * inventoryKgScale) / inventoryKgScale;
        const recipient = String(input.recipient || "").trim().slice(0, 180) || null;
        const warehouseName = String(input.warehouseName || "Kho chính").trim().slice(0, 120) || "Kho chính";
        const note = String(input.note || "").trim().slice(0, 4000) || null;
        await tx.inventoryIssue.create({ data: {
          id: issueId, issueNo, issuedAt, reason, recipient, warehouseName, status: "COMPLETED", note, totalQuantity, totalQuantityKg, totalAmount,
        } });

        for (const item of prepared) {
          const product = item.product;
          let stockBefore: number;
          let stockAfter: number;
          if (item.variant) {
            stockBefore = item.variant.stock;
            if (stockBefore < item.quantity) throw new BadRequestException(`Số lượng xuất của ${product.name} vượt tồn phiên bản hiện tại.`);
            stockAfter = stockBefore - item.quantity;
            const updated = await tx.productPriceVariant.updateMany({ where: { id: item.variant.id, productId: product.id, stock: { gte: item.quantity } }, data: { stock: { decrement: item.quantity } } });
            if (updated.count !== 1) throw new BadRequestException(`Tồn kho ${product.name} vừa thay đổi. Tải lại và thử lại.`);
            const remaining = await tx.productPriceVariant.findMany({ where: { productId: product.id }, select: { stock: true } });
            const productStock = remaining.reduce((sum, row) => sum + row.stock, 0);
            await tx.product.update({ where: { id: product.id }, data: { stock: productStock, soldOutAt: productStock === 0 ? product.soldOutAt ?? new Date() : null } });
          } else if (item.sphereItem) {
            const weightKg = Number(item.sphereItem.weightKg);
            const claimed = await tx.productSphereItem.updateMany({ where: { id: item.sphereItem.id, productId: product.id, status: "AVAILABLE" }, data: { status: "SOLD" } });
            if (claimed.count !== 1) throw new BadRequestException(`Món ${weightKg} kg của ${product.name} vừa được xuất.`);
            const before = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true, stockKg: true } });
            const updated = await tx.product.updateMany({ where: { id: product.id, stock: { gte: 1 }, stockKg: { gte: weightKg } }, data: { stock: { decrement: 1 }, stockKg: { decrement: weightKg } } });
            if (updated.count !== 1) throw new BadRequestException(`Tồn số lượng hoặc kg của ${product.name} vừa thay đổi. Tải lại và thử lại.`);
            const after = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true, stockKg: true } });
            stockBefore = before.stock;
            stockAfter = after.stock;
            const beforeKg = Number(before.stockKg) || 0;
            const afterKg = Number(after.stockKg) || 0;
            await tx.product.update({ where: { id: product.id }, data: { soldOutAt: stockAfter > 0 && afterKg > 0 ? null : product.soldOutAt ?? new Date() } });
            await tx.inventoryIssueItem.create({ data: {
              issueId, productId: product.id, sphereItemId: item.sphereItem.id,
              productName: product.name, productSku: product.sku, variantLabel: item.variantLabel,
              categoryName: product.category?.name || null, stoneName: item.stoneName,
              kind: product.kind, quantity: 1, quantityKg: weightKg, unitPrice: item.unitPrice, lineTotal: item.lineTotal,
            } });
            await tx.inventoryMovement.create({ data: {
              productId: product.id, sphereItemId: item.sphereItem.id, productName: product.name,
              productSku: product.sku, variantLabel: item.variantLabel, type: "OUT", quantity: 1, quantityKg: weightKg,
              stockBefore, stockAfter, stockBeforeKg: beforeKg, stockAfterKg: afterKg, reference: issueNo,
              note: [reason, recipient, note].filter(Boolean).join(" · ").slice(0, 2000) || null,
            } });
            changedProductIds.push(product.id);
            continue;
          } else {
            stockBefore = product.stock;
            if (stockBefore < item.quantity) throw new BadRequestException(`Số lượng xuất của ${product.name} vượt tồn kho hiện tại.`);
            stockAfter = stockBefore - item.quantity;
            const updated = await tx.product.updateMany({ where: { id: product.id, stock: { gte: item.quantity } }, data: { stock: { decrement: item.quantity }, ...(stockAfter === 0 ? { soldOutAt: product.soldOutAt ?? new Date() } : {}) } });
            if (updated.count !== 1) throw new BadRequestException(`Tồn kho ${product.name} vừa thay đổi. Tải lại và thử lại.`);
          }
          const productSku = item.variant?.sku || product.sku;
          await tx.inventoryIssueItem.create({ data: {
            issueId, productId: product.id, variantId: item.variant?.id || null,
            productName: product.name, productSku, variantLabel: item.variantLabel,
            categoryName: product.category?.name || null, stoneName: item.stoneName,
            kind: product.kind, quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.lineTotal,
          } });
          await tx.inventoryMovement.create({ data: {
            productId: product.id, variantId: item.variant?.id || null, productName: product.name,
            productSku: item.variant?.sku || product.sku, variantLabel: item.variantLabel, type: "OUT", quantity: item.quantity,
            stockBefore, stockAfter, reference: issueNo, note: [reason, recipient, note].filter(Boolean).join(" · ").slice(0, 2000) || null,
          } });
          changedProductIds.push(product.id);
        }
        await this.hooks.queueProductStockSync(tx, changedProductIds);
        return tx.inventoryIssue.findUniqueOrThrow({ where: { id: issueId }, include: { items: { orderBy: { createdAt: "asc" } } } });
      });
      for (const id of new Set(changedProductIds)) this.hooks.publishCatalogChange("product", "updated", id);
      return issue;
    } catch (error: any) {
      if (error?.code === "P2002") throw new ConflictException("Mã phiếu xuất vừa được tạo. Hãy tải lại rồi thử lại.");
      throw error;
    }
  }

  async resetInventory(input: Input) {
    if (String(input.confirmation || "").trim() !== "RESET") {
      throw new BadRequestException("Nhập RESET để xác nhận thao tác đưa tồn kho về 0.");
    }
    const scope = String(input.scope || "").toUpperCase();
    const requestedIds = [...new Set((Array.isArray(input.productIds) ? input.productIds : []).map((id: unknown) => String(id || "").trim()).filter(Boolean))];
    if (!["ALL", "SELECTED"].includes(scope)) throw new BadRequestException("Chọn phạm vi reset tồn kho hợp lệ.");
    if (scope === "SELECTED" && (!requestedIds.length || requestedIds.length > 1000)) {
      throw new BadRequestException("Chọn từ 1 đến 1.000 sản phẩm để reset.");
    }
    const reason = String(input.note || "").trim().slice(0, 1000);
    if (!reason) throw new BadRequestException("Nhập lý do reset kho để lưu vào phiếu và lịch sử.");

    const issuedAt = new Date();
    const dateKey = `${issuedAt.getUTCFullYear()}${String(issuedAt.getUTCMonth() + 1).padStart(2, "0")}${String(issuedAt.getUTCDate()).padStart(2, "0")}`;
    const issueId = randomUUID();
    const issueNo = `PX${dateKey}-${issueId.slice(0, 6).toUpperCase()}`;
    const note = `[RESET] Reset tồn kho: ${reason}`;
    const changedProductIds: string[] = [];

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const products = await tx.product.findMany({
          where: scope === "SELECTED" ? { id: { in: requestedIds } } : undefined,
          include: {
            category: true, materialOption: true, gemstoneType: true, variants: { orderBy: { sortOrder: "asc" } },
            sphereItems: { where: { status: "AVAILABLE" }, orderBy: { sortOrder: "asc" }, select: { id: true, label: true, weightKg: true, status: true } },
          },
          orderBy: [{ sku: "asc" }],
        });
        if (scope === "SELECTED" && products.length !== requestedIds.length) {
          throw new BadRequestException("Một hoặc nhiều sản phẩm đã bị xóa hoặc không còn tồn kho. Tải lại danh sách rồi thử lại.");
        }

        const rows: Input[] = [];
        for (const product of products) {
          if (product.variants.length) {
            for (const variant of product.variants) {
              if (variant.stock <= 0) continue;
              rows.push({
                product, variant, quantity: variant.stock, unitPrice: 0, lineTotal: 0,
                variantLabel: variantDisplayLabel(variant),
                stoneName: product.kind === "GEMSTONE" ? product.gemstoneType?.name || product.materialOption?.name || null : product.materialOption?.name || null,
              });
            }
          } else if (isWeightBasedProduct(product)) {
            if (!physicalSphereInventoryMatches(product)) throw new ConflictException(`Tồn số lượng và kg của ${product.sku} không khớp từng món; không thể reset dòng này.`);
            if (product.stock > 0) rows.push({
              product, variant: null, sphereItems: product.sphereItems, quantity: product.stock, quantityKg: Number(product.stockKg),
              unitPrice: 0, lineTotal: 0, variantLabel: null,
              stoneName: product.kind === "GEMSTONE" ? product.gemstoneType?.name || product.materialOption?.name || null : product.materialOption?.name || null,
            });
          } else if (product.stock > 0) {
            rows.push({
              product, variant: null, quantity: product.stock, unitPrice: 0, lineTotal: 0,
              variantLabel: null,
              stoneName: product.kind === "GEMSTONE" ? product.gemstoneType?.name || product.materialOption?.name || null : product.materialOption?.name || null,
            });
          }
        }
        if (!rows.length) throw new BadRequestException("Không có sản phẩm hoặc biến thể nào còn tồn để reset.");

        const totalQuantity = rows.reduce((sum, row) => sum + row.quantity, 0);
        const totalQuantityKg = Math.round(rows.reduce((sum, row) => sum + (Number(row.quantityKg) || 0), 0) * inventoryKgScale) / inventoryKgScale;
        if (!Number.isSafeInteger(totalQuantity) || totalQuantity > 2_147_483_647) {
          throw new BadRequestException("Tổng số lượng reset vượt giới hạn của phiếu kho.");
        }
        const affectedProductCount = new Set(rows.map((row) => row.product.id)).size;
        if (input.expectedSkuCount !== undefined || input.expectedTotalQuantity !== undefined || input.expectedProductCount !== undefined) {
          if (Number(input.expectedSkuCount) !== rows.length || Number(input.expectedTotalQuantity) !== totalQuantity || Number(input.expectedProductCount) !== affectedProductCount) {
            throw new ConflictException("Tồn kho đã thay đổi sau khi xem trước. Hãy đóng hộp thoại, tải lại kho và xem trước lần nữa.");
          }
        }
        await tx.inventoryIssue.create({ data: {
          id: issueId, issueNo, issuedAt, reason: "OTHER", recipient: "Điều chỉnh tồn kho",
          warehouseName: "Kho chính", status: "COMPLETED", note, totalQuantity, totalQuantityKg, totalAmount: 0,
        } });

        const touched = new Set<string>();
        for (const row of rows) {
          const product = row.product;
          const variant = row.variant;
          const stockBefore = row.quantity as number;
          if (Array.isArray(row.sphereItems) && row.sphereItems.length) {
            const sphereItems = row.sphereItems as Array<{ id: string; weightKg: number; label?: string | null }>;
            let currentStock = stockBefore;
            let currentKg = Number(row.quantityKg) || 0;
            for (const sphere of sphereItems) {
              const weightKg = Number(sphere.weightKg) || 0;
              const claimed = await tx.productSphereItem.updateMany({
                where: { id: sphere.id, productId: product.id, status: "AVAILABLE" }, data: { status: "UNAVAILABLE" },
              });
              if (claimed.count !== 1) throw new ConflictException(`Món ${sphere.id} của ${product.sku} vừa thay đổi. Tải lại rồi thử lại.`);
              const afterStock = currentStock - 1;
              const afterKg = Math.round((currentKg - weightKg) * inventoryKgScale) / inventoryKgScale;
              await tx.inventoryIssueItem.create({ data: {
                issueId, productId: product.id, sphereItemId: sphere.id,
                productName: product.name, productSku: product.sku, variantLabel: `Reset kho · ${weightKg} kg`,
                categoryName: product.category?.name || null, stoneName: row.stoneName,
                kind: product.kind, quantity: 1, quantityKg: weightKg, unitPrice: 0, lineTotal: 0,
              } });
              await tx.inventoryMovement.create({ data: {
                productId: product.id, sphereItemId: sphere.id, productName: product.name, productSku: product.sku,
                variantLabel: `Reset kho · ${weightKg} kg`, type: "OUT", quantity: 1, quantityKg: weightKg,
                stockBefore: currentStock, stockAfter: afterStock, stockBeforeKg: currentKg, stockAfterKg: afterKg,
                reference: issueNo, note,
              } });
              currentStock = afterStock;
              currentKg = afterKg;
            }
            const updated = await tx.product.updateMany({
              where: { id: product.id, stock: stockBefore, stockKg: product.stockKg },
              data: { stock: 0, stockKg: 0, soldOutAt: product.soldOutAt ?? issuedAt },
            });
            if (updated.count !== 1) throw new ConflictException(`Tồn số lượng hoặc kg của ${product.sku} vừa thay đổi. Tải lại rồi thử lại.`);
            touched.add(product.id);
            changedProductIds.push(product.id);
            continue;
          } else if (variant) {
            const updated = await tx.productPriceVariant.updateMany({
              where: { id: variant.id, productId: product.id, stock: stockBefore }, data: { stock: 0 },
            });
            if (updated.count !== 1) throw new ConflictException(`Tồn kho ${variant.sku || product.sku} vừa thay đổi. Tải lại rồi thử lại.`);
          } else {
            const updated = await tx.product.updateMany({
              where: { id: product.id, stock: stockBefore }, data: { stock: 0, soldOutAt: product.soldOutAt ?? issuedAt },
            });
            if (updated.count !== 1) throw new ConflictException(`Tồn kho ${product.sku} vừa thay đổi. Tải lại rồi thử lại.`);
          }

          const productSku = variant?.sku || product.sku;
          await tx.inventoryIssueItem.create({ data: {
            issueId, productId: product.id, variantId: variant?.id || null,
            productName: product.name, productSku, variantLabel: row.variantLabel,
            categoryName: product.category?.name || null, stoneName: row.stoneName,
            kind: product.kind, quantity: stockBefore, unitPrice: 0, lineTotal: 0,
          } });
          await tx.inventoryMovement.create({ data: {
            productId: product.id, variantId: variant?.id || null, productName: product.name,
            productSku, variantLabel: row.variantLabel, type: "OUT", quantity: stockBefore,
            stockBefore, stockAfter: 0, reference: issueNo, note,
          } });
          touched.add(product.id);
          changedProductIds.push(product.id);
        }

        // Keep the parent stock total equal to the sum of its variants, including
        // legacy rows where the cached parent quantity had drifted from the variants.
        for (const productId of touched) {
          const product = products.find((entry) => entry.id === productId)!;
          if (product.variants.length) {
            await tx.product.update({ where: { id: productId }, data: { stock: 0, soldOutAt: product.soldOutAt ?? issuedAt } });
          }
        }
        await this.hooks.queueProductStockSync(tx, touched);
        const issue = await tx.inventoryIssue.findUniqueOrThrow({ where: { id: issueId }, include: { items: { orderBy: { createdAt: "asc" } } } });
        return { issue, skuCount: rows.length, productCount: affectedProductCount, totalQuantity };
      }, { isolationLevel: "Serializable" });

      for (const id of new Set(changedProductIds)) this.hooks.publishCatalogChange("product", "updated", id);
      return { ...result.issue, resetSummary: { scope, productCount: result.productCount, skuCount: result.skuCount, totalQuantity: result.totalQuantity } };
    } catch (error: any) {
      if (error?.code === "P2002") throw new ConflictException("Mã phiếu reset vừa được tạo. Tải lại rồi thử lại.");
      throw error;
    }
  }

  async inventoryResetPreview(input: Input) {
    const scope = String(input.scope || "").toUpperCase();
    const productIds = [...new Set((Array.isArray(input.productIds) ? input.productIds : []).map((id: unknown) => String(id || "").trim()).filter(Boolean))];
    if (!["ALL", "SELECTED"].includes(scope)) throw new BadRequestException("Chọn phạm vi reset tồn kho hợp lệ.");
    if (scope === "SELECTED" && (!productIds.length || productIds.length > 1000)) {
      throw new BadRequestException("Chọn từ 1 đến 1.000 sản phẩm để xem trước.");
    }
    const products = await this.prisma.product.findMany({
      where: scope === "SELECTED" ? { id: { in: productIds } } : undefined,
      select: { id: true, stock: true, variants: { select: { stock: true } } },
    });
    if (scope === "SELECTED" && products.length !== productIds.length) {
      throw new BadRequestException("Một hoặc nhiều sản phẩm không còn tồn tại. Tải lại danh sách rồi thử lại.");
    }
    let skuCount = 0;
    let totalQuantity = 0;
    let affectedProductCount = 0;
    for (const product of products) {
      const quantities = product.variants.length ? product.variants.map((variant) => variant.stock) : [product.stock];
      const positive = quantities.filter((quantity) => quantity > 0);
      if (positive.length) affectedProductCount += 1;
      skuCount += positive.length;
      totalQuantity += positive.reduce((sum, quantity) => sum + quantity, 0);
    }
    return { scope, selectedProductCount: products.length, affectedProductCount, skuCount, totalQuantity };
  }

  private async skuPrefixFor(client: any, categoryId: string, materialOptionId?: string) {
    const category = await client.category.findUnique({ where: { id: categoryId }, select: { status: true, kind: true, usage: true, level: true } });
    const isGemstoneType = category?.kind === "GEMSTONE" && category.usage === "GEMSTONE_TYPE" && category.level === 2;
    if (!category || category.status !== "ACTIVE" || !(category.usage === "PRODUCT_CATEGORY" && category.level >= 2 || isGemstoneType)) {
      throw new BadRequestException("Chỉ tạo quy tắc cho danh mục sản phẩm đang hoạt động đã được tạo.");
    }
    const setting = await client.siteSetting.findUnique({ where: { key: "inventory.skuRules" }, select: { value: true } });
    const rules = Array.isArray(setting?.value) ? setting.value as Input[] : [];
    const rule = rules.find((candidate) => candidate.categoryId === categoryId);
    if (!rule) throw new BadRequestException("Danh mục này chưa có quy tắc mã hàng. Hãy tạo quy tắc trước khi nhập sản phẩm mới.");
    if (isGemstoneType && materialOptionId) throw new BadRequestException("SKU đá quý được tạo theo loại đá; không gắn tiền tố chất liệu.");
    if (materialOptionId) await this.hooks.assertCategoryAllowsMaterial(client, categoryId, materialOptionId);
    if (!materialOptionId) return this.cleanSkuPrefix(rule.prefix);
    const stoneRule = Array.isArray(rule.materialPrefixes) ? rule.materialPrefixes.find((entry: Input) => entry.materialOptionId === materialOptionId) : undefined;
    if (rule.skuFormat === "BANGLE_SHAPE_QUALITY_SIZE" && !stoneRule) {
      throw new BadRequestException("Loại đá này chưa có mã trong quy tắc SKU Vòng Kiềng. Hãy bổ sung mã đá trước khi nhập kho.");
    }
    // Stone prefixes are optional. Newly created stones can use the category prefix;
    // the sequence allocator still guarantees a unique SKU across the category.
    if (!stoneRule) return this.cleanSkuPrefix(rule.prefix);
    return `${this.cleanSkuPrefix(rule.prefix)}${this.cleanSkuPrefix(stoneRule.prefix)}`;
  }

  private productSkuForSequence(prefix: string, rawSequence: unknown, allowLegacyAlphaSuffix = false) {
    const sequence = String(rawSequence ?? "").trim();
    const validSequence = allowLegacyAlphaSuffix ? /^\d+[A-Za-z]{1,4}$/.test(sequence) : /^\d+$/.test(sequence);
    if (!validSequence) throw new BadRequestException(allowLegacyAlphaSuffix
      ? "Mã SKU cũ cần có phần số và hậu tố chữ hợp lệ."
      : "Nhập số thứ tự SKU bằng chữ số nguyên dương.");
    const numericSequence = BigInt(sequence.match(/^\d+/)?.[0] || "0");
    if (numericSequence <= 0n) throw new BadRequestException("Số thứ tự SKU phải là số nguyên dương lớn hơn 0.");
    if (prefix.length + sequence.length > 64) throw new BadRequestException("Số thứ tự quá dài so với giới hạn mã SKU.");
    return `${prefix}${sequence}`;
  }

  private productSkuForLegacy(prefix: string, rawSku: unknown) {
    const sku = String(rawSku ?? "").trim();
    if (!sku || sku.length > 64 || !(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(sku) || isLegacyMoissaniteSizeSku(sku))
      || sku.length <= prefix.length || !sku.toLocaleUpperCase("en").startsWith(prefix.toLocaleUpperCase("en"))) {
      throw new BadRequestException("SKU cũ phải đúng định dạng và bắt đầu bằng tiền tố danh mục, loại đá hiện tại.");
    }
    return sku;
  }

  async nextInventorySku(categoryId: string, materialOptionId?: string, sequence?: string, bangle: { bangleShape?: string; bangleQuality?: string; bangleSizeMm?: string; autoSequence?: string; standaloneJadeSku?: string } = {}) {
    if (!categoryId) throw new BadRequestException("Chọn danh mục để tạo mã hàng.");
    if (bangle.standaloneJadeSku !== undefined) {
      const [category, material] = await Promise.all([
        this.prisma.category.findUnique({ where: { id: categoryId }, select: { kind: true, slug: true } }),
        materialOptionId ? this.prisma.materialOption.findUnique({ where: { id: materialOptionId }, select: { name: true, scope: true, kind: true, active: true } }) : null,
      ]);
      const sku = bangle.standaloneJadeSku.trim().toUpperCase();
      if (!material?.active || material.scope !== "JEWELRY" || material.kind !== "STONE" || !isStandaloneJadeBangle(category, material.name, sku, []))
        throw new BadRequestException("SKU kiềng Cẩm thạch không hợp lệ.");
      const [product, variant] = await Promise.all([
        this.prisma.product.findUnique({ where: { sku }, select: { id: true, name: true, stock: true, variants: { select: { id: true, stock: true } } } }),
        this.prisma.productPriceVariant.findUnique({ where: { sku }, select: { product: { select: { sku: true, name: true } } } }),
      ]);
      return { sku, format: "SINGLE", existingProduct: product ? { id: product.id, name: product.name, stock: product.variants.length ? product.variants.reduce((sum, row) => sum + row.stock, 0) : product.stock, variantCount: product.variants.length } : null,
        existingVariant: variant ? { productSku: variant.product.sku, productName: variant.product.name } : null };
    }
    const prefix = await this.skuPrefixFor(this.prisma, categoryId, materialOptionId);
    const setting = await this.prisma.siteSetting.findUnique({ where: { key: "inventory.skuRules" }, select: { value: true } });
    const rules = Array.isArray(setting?.value) ? setting.value as Input[] : [];
    const rule = rules.find((candidate) => candidate.categoryId === categoryId);
    if (bangle.autoSequence === "true") {
      const category = await this.prisma.category.findUnique({ where: { id: categoryId }, select: { kind: true, level: true } });
      if (category?.kind !== "GEMSTONE" || category.level !== 2) throw new BadRequestException("Chỉ đá quý được tự cấp số thứ tự.");
      const [products, variants] = await Promise.all([
        this.prisma.product.findMany({ where: { sku: { startsWith: prefix } }, select: { sku: true } }),
        this.prisma.productPriceVariant.findMany({ where: { sku: { startsWith: prefix } }, select: { sku: true } }),
      ]);
      let maximum = 0n;
      for (const row of [...products, ...variants]) {
        const match = String(row.sku || "").slice(prefix.length).match(/^(\d+)(?:$|C)/);
        if (match && BigInt(match[1]) > maximum) maximum = BigInt(match[1]);
      }
      const sequence = String(maximum + 1n).padStart(4, "0");
      const sku = this.productSkuForSequence(prefix, sequence);
      return { prefix, sku, sequence, format: "SEQUENTIAL", existingProduct: null, existingVariant: null };
    }
    const isBangleFormat = rule?.skuFormat === "BANGLE_SHAPE_QUALITY_SIZE";
    if (isBangleFormat) {
      const [product, variant] = await Promise.all([
        this.prisma.product.findUnique({ where: { sku: prefix }, select: { id: true, name: true, stock: true, variants: { select: { id: true, stock: true } } } }),
        this.prisma.productPriceVariant.findUnique({ where: { sku: prefix }, select: { id: true, product: { select: { sku: true, name: true } } } }),
      ]);
      return {
        prefix, sku: prefix, format: "BANGLE_SHAPE_QUALITY_SIZE",
        existingProduct: product ? { id: product.id, name: product.name, stock: product.variants.length ? product.variants.reduce((sum, row) => sum + row.stock, 0) : product.stock, variantCount: product.variants.length } : null,
        existingVariant: variant ? { productSku: variant.product.sku, productName: variant.product.name } : null,
      };
    }
    if (!isBangleFormat && (sequence === undefined || sequence === "")) {
      const [product, variant] = await Promise.all([
        this.prisma.product.findUnique({ where: { sku: prefix }, select: { id: true, name: true, stock: true, variants: { select: { id: true, stock: true } } } }),
        this.prisma.productPriceVariant.findUnique({ where: { sku: prefix }, select: { id: true, product: { select: { sku: true, name: true } } } }),
      ]);
      return {
        prefix,
        sku: prefix,
        format: "SEQUENTIAL",
        existingProduct: product ? { id: product.id, name: product.name, stock: product.variants.length ? product.variants.reduce((sum, row) => sum + row.stock, 0) : product.stock, variantCount: product.variants.length } : null,
        existingVariant: variant ? { productSku: variant.product.sku, productName: variant.product.name } : null,
      };
    }
    const sku = this.productSkuForSequence(prefix, sequence);
    const [product, variant] = await Promise.all([
      this.prisma.product.findUnique({ where: { sku }, select: { id: true, name: true, stock: true, variants: { select: { id: true, stock: true } } } }),
      this.prisma.productPriceVariant.findUnique({ where: { sku }, select: { id: true, productId: true, product: { select: { sku: true, name: true } } } }),
    ]);
    return {
      prefix,
      sku,
      format: isBangleFormat ? "BANGLE_SHAPE_QUALITY_SIZE" : "SEQUENTIAL",
      existingProduct: product ? { id: product.id, name: product.name, stock: product.variants.length ? product.variants.reduce((sum, row) => sum + row.stock, 0) : product.stock, variantCount: product.variants.length } : null,
      existingVariant: variant ? { id: variant.id, productId: variant.productId, productSku: variant.product.sku, productName: variant.product.name } : null,
    };
  }

  async createInventoryReceipt(input: Input, identity: AdminIdentity) {
    await this.assertInventoryReceiptPassword(input, identity);
    const syncPos365 = this.pos365.isSyncEnabled();
    const rawItems = Array.isArray(input.items) ? input.items : [];
    if (!rawItems.length) throw new BadRequestException("Phiếu nhập cần ít nhất một mặt hàng.");
    const items: Input[] = rawItems.map((item: Input) => {
      if (!item.productId && !item.newProduct) throw new BadRequestException("Mỗi dòng nhập cần chọn sản phẩm hoặc tạo mã hàng mới.");
      const zeroStockCatalog = validateZeroStockReceiptLine(item);
      const variantDrafts = Array.isArray(item.newProduct?.variants) ? item.newProduct.variants as Input[] : [];
      if (item.quantityCarat != null) {
        if (zeroStockCatalog || variantDrafts.length || item.quantityKg != null || item.sphereItems?.length || Number(item.quantity || 0) !== 0)
          throw new BadRequestException("Phiếu theo carat không được kèm số viên, kg hoặc biến thể.");
        const quantityCarat = normalizeCaratStock(item.quantityCarat, true);
        if (quantityCarat === 0 && !item.newProduct) throw new BadRequestException("Chỉ mã mới được lưu tồn carat bằng 0.");
        const unitCost = item.unitCost == null ? null : Number(item.unitCost);
        if (unitCost !== null && (!Number.isSafeInteger(unitCost) || unitCost < 0 || unitCost > 1000000000000))
          throw new BadRequestException("Đơn giá nhập mỗi carat không hợp lệ.");
        return { ...item, quantity: 0, quantityCarat, quantityKg: null, unitCost, lineTotal: caratLineTotal(quantityCarat, unitCost) };
      }
      if (variantDrafts.length) {
        if (variantDrafts.length > 100) throw new BadRequestException("Mỗi mặt hàng được nhập tối đa 100 biến thể cùng lúc.");
        const seen = new Set<string>();
        const seenSkus = new Set<string>();
          const variants = variantDrafts.map((variant) => {
          const quality = String(variant.quality || "").trim().slice(0, 40);
          const shape = String(variant.shape || "").trim().toLocaleUpperCase("en");
          const beadSize = String(variant.beadSize || "").trim().slice(0, 24);
          const caratValue = variant.carat == null || String(variant.carat).trim() === "" ? null : Number(variant.carat);
          const carat = caratValue == null ? "" : String(caratValue);
          const gemstoneQuality = String(variant.gemstoneQuality || "").trim().slice(0, 40);
            const sku = String(variant.sku || "").trim();
          const quantity = Number(variant.quantity);
          const unitCost = Number(variant.unitCost);
            if (!quality) throw new BadRequestException("Mỗi biến thể cần có chất lượng hoặc phân loại.");
            if (!sku || sku.length > 64 || !/^[A-Za-z0-9]+$/.test(sku)) throw new BadRequestException("Mỗi biến thể cần có SKU con chỉ gồm chữ và số.");
          if (!Number.isInteger(quantity) || (zeroStockCatalog ? quantity !== 0 : quantity < 1) || quantity > 100000) throw new BadRequestException("Số lượng biến thể phải hợp lệ theo chế độ nhập.");
          if (!Number.isInteger(unitCost) || unitCost < 0 || unitCost > 1000000000000) throw new BadRequestException("Đơn giá nhập của biến thể phải là số nguyên không âm hợp lệ.");
          if (caratValue != null && (!Number.isFinite(caratValue) || caratValue <= 0 || caratValue > 1000 || Math.round(caratValue * 1000) !== caratValue * 1000)) throw new BadRequestException("Carat phải lớn hơn 0, tối đa 3 chữ số thập phân.");
          const bangleQualityCode = String(variant.bangleQualityCode || "").trim();
          if (bangleQualityCode === "A" && quality !== "A") throw new BadRequestException("Kiềng không có mã chất lượng chỉ áp dụng cho loại một chất lượng A.");
          const optionKey = bangleQualityCode ? `BANGLE::${bangleQualityCode}::${beadSize}` : variantOptionKey(shape, quality, beadSize, carat, gemstoneQuality);
          if (seen.has(optionKey)) throw new BadRequestException("Không thể nhập trùng một tổ hợp biến thể.");
          if (seenSkus.has(sku.toLocaleUpperCase("en"))) throw new BadRequestException("Không thể nhập trùng một SKU con trong cùng mặt hàng.");
          seen.add(optionKey);
          seenSkus.add(sku.toLocaleUpperCase("en"));
          return { quality, shape: shape || null, bangleQualityCode, beadSize: beadSize || null, carat: carat || null, gemstoneQuality: gemstoneQuality || null,
            cutRuleId: String(variant.cutRuleId || ""), sizeMode: variant.sizeMode, widthMm: variant.widthMm, heightMm: variant.heightMm, diameterMm: variant.diameterMm,
            cutCategoryId: String(variant.cutCategoryId || "") || null, sku, quantity, unitCost, optionKey };
        });
        const quantity = variants.reduce((sum, variant) => sum + variant.quantity, 0);
        const lineTotal = variants.reduce((sum, variant) => sum + variant.quantity * variant.unitCost, 0);
        if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(lineTotal)) throw new BadRequestException("Tổng số lượng hoặc tiền hàng vượt giới hạn.");
        return { ...item, quantity, unitCost: 0, lineTotal, newProduct: { ...item.newProduct, variants } };
      }
      const rawQuantityKg = item.quantityKg == null || String(item.quantityKg).trim() === "" ? null : item.quantityKg;
      const quantityKg = rawQuantityKg == null ? null : normalizeInventoryKg(rawQuantityKg);
      const sphereItems = normalizeSphereItems(item.sphereItems);
      const sphereHierarchy = normalizeSphereHierarchy(item);
      const quantity = Number(item.quantity);
      if (zeroStockCatalog && quantity !== 0) throw new BadRequestException("Mã hàng lưu tồn 0 phải có số lượng đúng bằng 0.");
      if (quantity === 0 && !zeroStockCatalog) throw new BadRequestException("Số lượng 0 chỉ được lưu cho mã hàng mới theo luồng tồn 0 có mật khẩu admin.");
      const allowUnknownCost = zeroStockCatalog || (item.newProduct?.standalonePremiumGemstone === true && item.newProduct?.isPremiumGemstone === true);
      const rawUnitCost = item.unitCost == null || String(item.unitCost).trim() === "" ? null : Number(item.unitCost);
      const unitCost = rawUnitCost;
      if ((quantityKg === null || !sphereItems.length) && (!Number.isInteger(quantity) || quantity < (zeroStockCatalog ? 0 : 1) || quantity > 100000)) throw new BadRequestException(zeroStockCatalog ? "Mã hàng lưu tồn 0 phải có số lượng bằng 0." : "Số lượng mỗi mặt hàng phải từ 1 đến 100.000.");
      if ((unitCost === null && !allowUnknownCost) || (unitCost !== null && (!Number.isSafeInteger(unitCost) || unitCost < 0 || unitCost > 1000000000000))) throw new BadRequestException("Đơn giá nhập phải là số nguyên không âm hợp lệ; chỉ mã hàng lưu tồn 0 hoặc mặt đá cao cấp chưa có dữ liệu mới được để trống.");
      if (sphereItems.length && quantityKg === null) throw new BadRequestException("Danh sách từng món chỉ dùng cho dòng nhập quản lý theo kg.");
      if (sphereItems.length && sumSphereWeights(sphereItems) !== quantityKg) {
        throw new BadRequestException(`Tổng khối lượng ${sphereItems.length} món là ${sumSphereWeights(sphereItems)} kg, phải đúng bằng tổng kg của SKU là ${quantityKg} kg.`);
      }
      return { ...item, quantity: sphereItems.length ? sphereItems.length : quantity, quantityKg, sphereItems, sphereHierarchy, unitCost, lineTotal: unitCost === null ? null : Math.round((quantityKg ?? quantity) * unitCost) };
    });
    const receivedAt = parseDate(input.receivedAt || input.date);
    const totalQuantity = items.reduce((sum: number, item: Input) => sum + (Array.isArray(item.sphereItems) && item.sphereItems.length ? item.sphereItems.length : item.quantity), 0);
    const totalQuantityKg = items.reduce((sum: number, item: Input) => sum + (Number(item.quantityKg) || 0), 0);
    const totalQuantityCarat = normalizeCaratStock(
      Math.round(items.reduce((sum: number, item: Input) => sum + (Number(item.quantityCarat) || 0), 0) * 1000) / 1000, true);
    const subtotalAmount = items.reduce((sum: number, item: Input) => sum + (item.lineTotal ?? 0), 0);
    const discountPercent = Number(input.discountPercent ?? 0);
    const vatPercent = Number(input.vatPercent ?? 0);
    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100 || Math.round(discountPercent * 100) !== discountPercent * 100) throw new BadRequestException("Chiết khấu phải từ 0% đến 100%, tối đa 2 chữ số thập phân.");
    if (!Number.isFinite(vatPercent) || vatPercent < 0 || vatPercent > 100 || Math.round(vatPercent * 100) !== vatPercent * 100) throw new BadRequestException("VAT phải từ 0% đến 100%, tối đa 2 chữ số thập phân.");
    const discountAmount = Math.round(subtotalAmount * discountPercent / 100);
    const vatAmount = Math.round((subtotalAmount - discountAmount) * vatPercent / 100);
    const totalAmount = subtotalAmount - discountAmount + vatAmount;
    if (![subtotalAmount, discountAmount, vatAmount, totalAmount].every(Number.isSafeInteger)) throw new BadRequestException("Tổng tiền phiếu nhập vượt giới hạn.");
    const documents = (Array.isArray(input.documentUrls) ? input.documentUrls : []).map((url: unknown) => String(url)).filter((url: string) => /^\/(media|assets)\//.test(url)).slice(0, 10);
    const fingerprintItems = items.map((item: Input) => {
      const newProduct = item.newProduct as Input | undefined;
      const variants = Array.isArray(newProduct?.variants) ? (newProduct.variants as Input[]).map((variant) => ({
        sku: String(variant.sku || "").trim().toLocaleUpperCase("en"),
        quality: String(variant.quality || "").trim().toLocaleUpperCase("en"),
        shape: String(variant.shape || "").trim().toLocaleUpperCase("en"),
        beadSize: String(variant.beadSize || "").trim().toLocaleUpperCase("en"),
        carat: variant.carat == null ? null : Number(variant.carat),
        gemstoneQuality: String(variant.gemstoneQuality || "").trim().toLocaleUpperCase("en"),
        cutCategoryId: String(variant.cutCategoryId || ""),
        quantity: Number(variant.quantity),
        unitCost: Number(variant.unitCost),
      })).sort((left, right) => left.sku.localeCompare(right.sku)) : [];
      return {
        productId: item.productId ? String(item.productId) : null,
        variantId: item.variantId ? String(item.variantId) : null,
        quantity: Number(item.quantity),
        quantityKg: item.quantityKg == null ? null : Number(item.quantityKg),
        quantityCarat: item.quantityCarat == null ? null : Number(item.quantityCarat),
        sphereHierarchy: item.sphereHierarchy || null,
        sphereItems: Array.isArray(item.sphereItems)
          ? item.sphereItems.map((sphere: Input) => ({ label: String(sphere.label || ""), weightKg: Number(sphere.weightKg) })).sort((left: Input, right: Input) => left.weightKg - right.weightKg || left.label.localeCompare(right.label))
          : [],
        unitCost: item.unitCost == null ? null : Number(item.unitCost),
        newProduct: newProduct ? {
          name: String(newProduct.name || "").trim().toLocaleLowerCase("vi"),
          kind: String(newProduct.kind || "").trim().toLocaleUpperCase("en"),
          categoryId: String(newProduct.categoryId || ""),
          gemstoneTypeId: String(newProduct.gemstoneTypeId || ""),
          materialOptionId: String(newProduct.materialOptionId || ""),
          sku: String(newProduct.sku || "").trim().toLocaleUpperCase("en"),
          legacySku: String(newProduct.legacySku || "").trim().toLocaleUpperCase("en"),
          standalonePremiumGemstone: newProduct.standalonePremiumGemstone === true,
          isPremiumGemstone: newProduct.isPremiumGemstone === true,
          lengthCm: newProduct.lengthCm == null || String(newProduct.lengthCm).trim() === "" ? null : Number(newProduct.lengthCm),
          widthCm: newProduct.widthCm == null || String(newProduct.widthCm).trim() === "" ? null : Number(newProduct.widthCm),
          price: newProduct.price == null ? null : Number(newProduct.price),
          variants,
        } : null,
      };
    }).sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right)));
    const requestFingerprint = createHash("sha256").update(JSON.stringify({
      receivedAt: receivedAt.toISOString(),
      supplierName: String(input.supplierName || "").trim().toLocaleLowerCase("vi"),
      warehouseName: String(input.warehouseName || "Kho chính").trim().toLocaleLowerCase("vi"),
      discountPercent,
      vatPercent,
      items: fingerprintItems,
    })).digest("hex");
    const changedProductIds: string[] = [];
    try {
      const receipt = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`inventory-receipt:${requestFingerprint}`}))`;
        const duplicate = await tx.inventoryReceipt.findFirst({
          where: { requestFingerprint, createdAt: { gte: new Date(Date.now() - inventoryReceiptDuplicateWindowMs) } },
          orderBy: { createdAt: "desc" },
          select: { receiptNo: true },
        });
        if (duplicate) throw new ConflictException(`Phiếu có nội dung nhập trùng với ${duplicate.receiptNo} vừa tạo trong 5 phút qua. GEME đã chặn để tránh cộng tồn kho hai lần.`);
        const receiptNo = await this.nextReceiptNumber(tx, receivedAt);
        const savedReceipt = await tx.inventoryReceipt.create({ data: {
          receiptNo, receivedAt, supplierName: String(input.supplierName || "").trim().slice(0, 180) || null,
          receiver: String(input.receiver || "").trim().slice(0, 120) || null,
          warehouseName: String(input.warehouseName || "Kho chính").trim().slice(0, 120),
          paymentMethod: String(input.paymentMethod || "").trim().slice(0, 40) || null,
          status: "COMPLETED", requestFingerprint, note: String(input.note || "").trim() || null,
          pos365SyncStatus: syncPos365 ? "PENDING" : null,
          pos365SyncNextAttemptAt: syncPos365 ? new Date() : null,
          additionalNote: String(input.additionalNote || "").trim() || null,
          documentUrls: documents, totalQuantity, totalQuantityKg, totalQuantityCarat, subtotalAmount, discountPercent, discountAmount, vatPercent, vatAmount, totalAmount,
        } });

        for (const item of items) {
          let product: any;
          const newProductVariantDrafts = Array.isArray(item.newProduct?.variants) ? item.newProduct.variants as Input[] : [];
          if (item.newProduct) {
            const newProduct = item.newProduct as Input;
            const categoryId = String(newProduct.categoryId || "");
            const name = String(newProduct.name || "").trim();
            const category = await tx.category.findUnique({ where: { id: categoryId } });
            const gemstonePricingMode = category?.kind === "GEMSTONE" && ["GEMSTONE_CARAT", "GEMSTONE_CARAT_AND_QUALITY"].includes(category.pricingMode) ? category.pricingMode : "GEMSTONE_SIZE";
            const isGemstoneTypeCategory = category?.kind === "GEMSTONE" && category.level === 2;
            const standalonePremiumGemstone = newProduct.standalonePremiumGemstone === true;
            const caratInventory = newProduct.caratInventory === true;
            let caratCutCode: string | null = null, caratSize: string | null = null;
            if (caratInventory) {
              if (category?.kind !== "GEMSTONE" || !["GEMSTONE_CARAT", "GEMSTONE_CARAT_AND_QUALITY"].includes(category.pricingMode)
                || !newProduct.allowLegacySku || newProductVariantDrafts.length || item.quantityCarat == null || standalonePremiumGemstone)
                throw new BadRequestException("Tồn theo carat cần danh mục NCT, SKU gốc và khối lượng carat.");
              const setting = await tx.siteSetting.findUnique({ where: { key: "inventory.gemstoneCutRules" } });
              const rules = setting ? validateGemstoneCutRules(setting.value) : defaultGemstoneCutRules;
              const rule = rules.find(r => r.id === newProduct.cutRuleId);
              if (!rule) throw new BadRequestException("Chọn kiểu cắt đá quý hợp lệ.");
              caratCutCode = rule.code;
              caratSize = gemstoneSizeValue(newProduct.sizeMode, newProduct.sizeMode === "DIAMETER" ? newProduct.diameterMm : newProduct.widthMm, newProduct.heightMm);
            }
            if (item.quantityCarat != null && !caratInventory)
              throw new BadRequestException("Chỉ sản phẩm đá quý quản lý theo carat mới nhận khối lượng carat.");
            if (!category || category.status !== "ACTIVE" || !(category.usage === "PRODUCT_CATEGORY" && category.level >= 2 || isGemstoneTypeCategory)) throw new BadRequestException("Chọn danh mục sản phẩm hoặc loại đá cấp 2 đang hoạt động.");
            const gemstoneTypeId = String(newProduct.gemstoneTypeId || "") || null;
            const materialOptionId = String(newProduct.materialOptionId || "") || null;
            let materialName = "";
            let gemstoneTypeName = "";
            if (category.kind === "GEMSTONE") {
              const gemstoneType = gemstoneTypeId ? await tx.category.findUnique({ where: { id: gemstoneTypeId } }) : null;
              if (!gemstoneType || gemstoneType.kind !== "GEMSTONE" || gemstoneType.level !== 2 || !["GEMSTONE_TYPE", "PRODUCT_CATEGORY"].includes(gemstoneType.usage) || category.id !== gemstoneType.id || category.level !== 2) {
                throw new BadRequestException("Đá quý cần chọn danh mục loại đá cấp 2.");
              }
              if (materialOptionId) throw new BadRequestException("Đá quý dùng danh mục loại đá, không dùng chất liệu dạng MaterialOption.");
              gemstoneTypeName = gemstoneType.name;
              if (!newProductVariantDrafts.length && !standalonePremiumGemstone && !caratInventory) throw new BadRequestException("Đá quý cần ít nhất một biến thể theo dạng cắt và size.");
              if (caratInventory && gemstonePricingMode === "GEMSTONE_CARAT_AND_QUALITY" && !String(newProduct.gemstoneQuality || "").trim())
                throw new BadRequestException("Chọn chất lượng đá quý trước khi nhập.");
            } else if (gemstoneTypeId) {
              throw new BadRequestException("Chỉ sản phẩm đá quý mới được gắn loại đá cấp 2.");
            }
            if (standalonePremiumGemstone && (category.kind !== "GEMSTONE" || newProduct.isPremiumGemstone !== true || newProduct.allowLegacySku !== true || newProductVariantDrafts.length || !String(newProduct.legacySku || "").trim())) {
              throw new BadRequestException("Mặt đá cao cấp dạng SKU độc lập cần có hồ sơ đá quý, SKU cũ hợp lệ và không tạo biến thể carat giả.");
            }
            const unpricedBangle = category.kind === "JEWELRY" && category.slug === "vong-kieng" && newProductVariantDrafts.length > 0
              && newProductVariantDrafts.every((v: Input) => (/^[ORS]?\d{1,6}$/.test(String(v.bangleQualityCode || "")) || (v.bangleQualityCode === "A" && v.quality === "A")) && !v.shape);
            const unpricedChainCatalog = isUnpricedLegacyChainCatalog(category, newProduct, newProductVariantDrafts);
            if (materialOptionId) {
              const material = await tx.materialOption.findUnique({ where: { id: materialOptionId } });
              const expectedScope = category.kind === "GEMSTONE" ? "GEMSTONE" : "JEWELRY";
              if (!material || !material.active || material.kind !== "STONE" || material.scope !== expectedScope) throw new BadRequestException("Loại đá không thuộc đúng nhóm sản phẩm.");
              materialName = material.name;
            }
            const standaloneJadeBangle = newProduct.standaloneJadeBangle === true;
            if (standaloneJadeBangle && (newProduct.allowLegacySku !== true || !isStandaloneJadeBangle(category, materialName, newProduct.legacySku, newProductVariantDrafts))) {
              throw new BadRequestException("SKU kiềng Cẩm thạch phải là một mã độc lập, không có biến thể.");
            }
            const canSaveUnpriced = unpricedBangle || unpricedChainCatalog || standaloneJadeBangle;
            if (newProduct.zeroStockCatalog === true) validateZeroStockProduct({ kind: category.kind, name, price: newProduct.price, allowUnpricedBangle: canSaveUnpriced });
            const productName = name || (category.kind === "GEMSTONE" ? gemstoneTypeName : [category.name, materialName].filter(Boolean).join(" ")).slice(0, 180) || `Mặt hàng ${String(newProduct.sku || "").trim()}`;
            const prefix = await this.skuPrefixFor(tx, category.id, materialOptionId || undefined);
            const skuSetting = await tx.siteSetting.findUnique({ where: { key: "inventory.skuRules" }, select: { value: true } });
            const skuRules = Array.isArray(skuSetting?.value) ? skuSetting.value as Input[] : [];
            const skuRule = skuRules.find((candidate) => candidate.categoryId === category.id);
            const rawProfilePrice = newProduct.price === undefined || newProduct.price === null || String(newProduct.price).trim() === "" ? null : Number(newProduct.price);
            if (rawProfilePrice !== null && (!Number.isSafeInteger(rawProfilePrice) || rawProfilePrice < 0 || rawProfilePrice > 1000000000000)) {
              throw new BadRequestException("Giá bán trong hồ sơ sản phẩm phải là số nguyên không âm hợp lệ.");
            }
            if (newProduct.zeroStockCatalog === true && (typeof newProduct.name !== "string" || !name || (!canSaveUnpriced && (rawProfilePrice === null || rawProfilePrice <= 0)))) {
              throw new BadRequestException("Mã hàng lưu tồn 0 cần tên sản phẩm và giá bán tham khảo lớn hơn 0.");
            }
            const profilePrice = rawProfilePrice && rawProfilePrice > 0 ? rawProfilePrice : null;
            const profilePriceSync = profilePrice !== null ? {
              pos365PriceSyncStatus: syncPos365 ? "PENDING" : "DISABLED",
              pos365PriceSyncAttempts: 0,
              pos365PriceSyncLastAttemptAt: null,
              pos365PriceSyncNextAttemptAt: syncPos365 ? new Date() : null,
              pos365PriceSyncedAt: null,
              pos365PriceSyncError: null,
            } : {};
            // Gemstone products use a sequenced parent SKU; variants append their cut + size tokens.
            const bangleFormat = skuRule?.skuFormat === "BANGLE_SHAPE_QUALITY_SIZE";
            const legacyPrefix = category.kind === "JEWELRY" && skuRule && skuRule.skuFormat === "SEQUENTIAL"
              ? legacyJewelryStonePrefix(skuRule.prefix, materialName, String(newProduct.legacySku || "")) : undefined;
            const sku = newProduct.allowLegacySku === true
              ? this.productSkuForLegacy(standaloneJadeBangle ? "NSB" : legacyPrefix || prefix, newProduct.legacySku)
              : bangleFormat
                ? prefix
              : category.kind === "GEMSTONE" || !newProductVariantDrafts.length
                ? this.productSkuForSequence(prefix, newProduct.skuSequence, newProduct.allowLegacyAlphaSuffix === true)
                : prefix;
            const expectedJewelryCategory = category.kind === "JEWELRY" ? jewelryCategoryForSku(sku) : undefined;
            if (expectedJewelryCategory && category.slug !== expectedJewelryCategory) {
              throw new BadRequestException(`SKU ${sku}: danh mục không khớp quy ước NSSN/NSSP.`);
            }
            if (newProduct.sku && String(newProduct.sku) !== sku) throw new ConflictException("Quy tắc mã hàng vừa thay đổi. Hãy kiểm tra lại mã xem trước rồi thêm sản phẩm.");
            const [existingProduct, existingVariant] = await Promise.all([
              tx.product.findUnique({ where: { sku }, include: { category: true, materialOption: true, gemstoneType: true, variants: true } }),
              tx.productPriceVariant.findUnique({ where: { sku }, select: { id: true, product: { select: { sku: true, name: true } } } }),
            ]);
            if (standaloneJadeBangle && (existingVariant || existingProduct && (existingProduct.categoryId !== category.id || existingProduct.materialOptionId !== materialOptionId || existingProduct.variants.length))) {
              throw new ConflictException("SKU này đã thuộc sản phẩm hoặc biến thể khác.");
            }
            if (caratInventory && (existingProduct || existingVariant))
              throw new ConflictException(`SKU ${sku} đã tồn tại; không cộng tồn lần nữa.`);
            if (standalonePremiumGemstone && existingProduct) {
              throw new ConflictException(`SKU ${sku} đã có hồ sơ sản phẩm; không cộng tồn lần nữa từ lô Emerald này.`);
            }
            if (newProduct.zeroStockCatalog === true && existingProduct && !(bangleFormat && newProductVariantDrafts.length && existingProduct.categoryId === category.id && existingProduct.materialOptionId === materialOptionId)) {
              throw new ConflictException(`SKU ${sku} đã có trong GEME. Mã tồn 0 chỉ được thêm mới một lần qua phiếu nhập.`);
            }
            const productDimension = (value: unknown, label: string) => {
              if (value == null || String(value).trim() === "") return null;
              const parsed = Number(value);
              const scaled = parsed * 100;
              if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999999.99 || Math.abs(Math.round(scaled) - scaled) > 1e-8) {
                throw new BadRequestException(`${label} phải là số cm không âm, tối đa 2 chữ số thập phân.`);
              }
              return Math.round(scaled) / 100;
            };
            const lengthCm = standalonePremiumGemstone ? productDimension(newProduct.lengthCm, "Chiều dài") : null;
            const widthCm = standalonePremiumGemstone ? productDimension(newProduct.widthCm, "Chiều rộng") : null;
            const createVariantForProduct = async (variant: Input, index: number, productId?: string) => {
              const variantSku = String(variant.sku || "").trim();
              const sourceFormSku = bangleFormat && sku === "NSBLN" && /^[ORS]\d{1,6}$/.test(String(variant.bangleQualityCode || ""))
                && bangleQualityCodeSku(sku, variant.bangleQualityCode, variant.beadSize) === variantSku;
              if ((!variantSku.startsWith(sku) && !sourceFormSku) || variantSku.length <= sku.length || variantSku.length > 64 || !/^[A-Za-z0-9]+$/.test(variantSku)) {
                throw new BadRequestException(`SKU con phải bắt đầu bằng SKU mẹ ${sku} và có thêm mã phân biệt chữ/số.`);
              }
              if (category.kind === "GEMSTONE") await this.validateGemstoneVariant(tx, variant, gemstonePricingMode, sku);
              if (bangleFormat) {
                if (category.slug !== "vong-kieng" || variant.shape || bangleQualityCodeSku(sku, variant.bangleQualityCode, variant.beadSize).toLocaleUpperCase("en") !== variantSku.toLocaleUpperCase("en")) {
                  throw new BadRequestException("SKU kiềng phải khớp mã mẹ, mã chất lượng và size đã chọn.");
                }
              } else if (variant.shape) {
                throw new BadRequestException("Chỉ danh mục Vòng Kiềng mới được có biến thể dáng.");
              }
              const [productCollision, variantCollision] = await Promise.all([
                tx.product.findUnique({ where: { sku: variantSku }, select: { id: true } }),
                tx.productPriceVariant.findUnique({ where: { sku: variantSku }, select: { id: true } }),
              ]);
              if (productCollision || variantCollision) throw new ConflictException(`SKU biến thể ${variantSku} đã tồn tại. Hãy đổi mã SKU con.`);
              const sharedPriceDimensions = gemstonePricingMode === "GEMSTONE_SIZE"
                ? { beadSize: String(variant.beadSize || "") }
                : gemstonePricingMode === "GEMSTONE_CARAT_AND_QUALITY"
                  ? { gemstoneQuality: String(variant.gemstoneQuality || "") }
                  : {};
              const sharedPrice = category.kind === "GEMSTONE" && productId
                ? await tx.productPriceVariant.findFirst({ where: { productId, ...sharedPriceDimensions, price: { gt: 0 } }, orderBy: { sortOrder: "asc" }, select: { price: true, originalPrice: true } })
                : null;
              const data = {
                optionKey: variant.optionKey,
                quality: variant.quality,
                shape: variant.shape || null,
                beadSize: variant.beadSize,
                carat: variant.carat,
                gemstoneQuality: variant.gemstoneQuality,
                sku: variantSku,
                price: sharedPrice?.price ?? (newProduct.zeroStockCatalog === true ? profilePrice ?? 0 : 0),
                originalPrice: sharedPrice?.originalPrice ?? null,
                stock: 0,
                sortOrder: index,
              };
              return productId
                ? tx.productPriceVariant.create({ data: { ...data, productId } })
                : data;
            };
            if (newProductVariantDrafts.length) {
              if (existingVariant) throw new ConflictException(`Mã mẹ ${sku} đang được dùng làm SKU con của một sản phẩm khác.`);
              if (existingProduct) {
                const legacyGemstoneCategory = category.kind === "GEMSTONE" && existingProduct.gemstoneTypeId === gemstoneTypeId;
                if ((existingProduct.categoryId !== category.id && !legacyGemstoneCategory) || existingProduct.gemstoneTypeId !== gemstoneTypeId || existingProduct.materialOptionId !== materialOptionId) {
                  throw new ConflictException(`Mã mẹ ${sku} đã tồn tại ở danh mục hoặc loại đá khác. Hãy kiểm tra quy tắc mã hàng.`);
                }
                if (legacyGemstoneCategory && existingProduct.categoryId !== category.id) await tx.product.update({ where: { id: existingProduct.id }, data: { categoryId: category.id } });
                if (!existingProduct.variants.length) {
                  throw new ConflictException(`Mã ${sku} đã được dùng cho mặt hàng một SKU; không thể nhập chồng thành nhóm biến thể.`);
                }
                const existingByOption = new Map(existingProduct.variants.map((variant: Input) => [variant.optionKey, variant]));
                const existingBySku = new Map(existingProduct.variants.filter((variant: Input) => variant.sku).map((variant: Input) => [String(variant.sku).toLocaleUpperCase("en"), variant]));
                for (const [index, draft] of newProductVariantDrafts.entries()) {
                  const variantSku = String(draft.sku || "").trim();
                  const sourceFormSku = bangleFormat && sku === "NSBLN" && /^[ORS]\d{1,6}$/.test(String(draft.bangleQualityCode || ""))
                    && bangleQualityCodeSku(sku, draft.bangleQualityCode, draft.beadSize) === variantSku;
                  if ((!variantSku.startsWith(sku) && !sourceFormSku) || variantSku.length <= sku.length || variantSku.length > 64 || !/^[A-Za-z0-9]+$/.test(variantSku)) {
                    throw new BadRequestException(`SKU con phải bắt đầu bằng SKU mẹ ${sku} và có thêm mã phân biệt chữ/số.`);
                  }
                  if (category.kind === "GEMSTONE") await this.validateGemstoneVariant(tx, draft, gemstonePricingMode, sku);
                  const sameOption = existingByOption.get(draft.optionKey) as Input | undefined;
                  const sameSku = existingBySku.get(variantSku.toLocaleUpperCase("en")) as Input | undefined;
                  if (newProduct.zeroStockCatalog === true && (sameSku || sameOption)) {
                    throw new ConflictException(`SKU ${variantSku} đã có trong GEME. Không lưu trùng mã tồn 0.`);
                  }
                  if (sameSku && !sameOption) {
                    throw new ConflictException(`SKU ${variantSku} đã được gán cho biến thể ${bangleShapeLabel(sameSku.shape)} ${sameSku.quality}${sameSku.beadSize ? ` · ${sameSku.beadSize}` : ""}; không thể dùng lại cho lựa chọn khác.`);
                  }
                  if (sameSku && sameOption && sameSku.id !== sameOption.id) {
                    throw new ConflictException(`SKU ${variantSku} và phân loại đã nhập đang trỏ tới hai biến thể khác nhau.`);
                  }
                  if (sameOption) {
                    if (sameOption.sku && String(sameOption.sku).toLocaleUpperCase("en") !== variantSku.toLocaleUpperCase("en")) {
                      if (category.kind !== "GEMSTONE") throw new ConflictException(`Biến thể ${draft.quality}${draft.beadSize ? ` · ${draft.beadSize}` : ""} đã có SKU ${sameOption.sku}. Hãy dùng lại SKU đó để cộng tồn.`);
                    }
                    if (!sameOption.sku) {
                      const [productCollision, variantCollision] = await Promise.all([
                        tx.product.findUnique({ where: { sku: variantSku }, select: { id: true } }),
                        tx.productPriceVariant.findUnique({ where: { sku: variantSku }, select: { id: true } }),
                      ]);
                      if (productCollision || (variantCollision && variantCollision.id !== sameOption.id)) throw new ConflictException(`SKU biến thể ${variantSku} đã tồn tại. Hãy đổi mã SKU con.`);
                      await tx.productPriceVariant.update({ where: { id: sameOption.id }, data: { sku: variantSku } });
                    }
                    draft.variantId = sameOption.id;
                    continue;
                  }
                  if (sameSku) {
                    draft.variantId = sameSku.id;
                    continue;
                  }
                  const added = await createVariantForProduct(draft, existingProduct.variants.length + index, existingProduct.id);
                  existingByOption.set(draft.optionKey, added);
                  existingBySku.set(variantSku.toLocaleUpperCase("en"), added);
                }
                product = await tx.product.findUniqueOrThrow({ where: { id: existingProduct.id }, include: { category: true, materialOption: true, gemstoneType: true, variants: true } });
              } else {
                if (existingVariant) throw new ConflictException(`Mã mẹ ${sku} đã tồn tại. Hãy kiểm tra tiền tố danh mục và loại đá.`);
                const generatedVariantSkus = new Set<string>();
                const variantCreate = await Promise.all(newProductVariantDrafts.map(async (variant, index) => {
                  const variantSku = String(variant.sku || "").trim();
                  if (generatedVariantSkus.has(variantSku.toLocaleUpperCase("en"))) throw new ConflictException("Hai biến thể không thể dùng chung một SKU con.");
                  generatedVariantSkus.add(variantSku.toLocaleUpperCase("en"));
                  return createVariantForProduct(variant, index);
                }));
                product = await tx.product.create({ data: {
                  sku, name: productName, slug: `${slugify(productName).slice(0, 180)}-${skuUrlSuffix(sku)}`,
                  kind: category.kind, categoryId: category.id, gemstoneTypeId, materialOptionId,
                  status: "DRAFT", publicationHistoryKnown: true, stock: 0, price: profilePrice, ...profilePriceSync,
                  variants: { create: variantCreate },
                }, include: { category: true, materialOption: true, gemstoneType: true, variants: true } });
              }
            } else {
              if (existingVariant) throw new ConflictException(`Mã ${sku} đang là SKU con của sản phẩm ${existingVariant.product.sku}. Hãy nhập theo mã sản phẩm mẹ và chọn biến thể.`);
              if (existingProduct) {
                const legacyGemstoneCategory = category.kind === "GEMSTONE" && existingProduct.gemstoneTypeId === gemstoneTypeId;
                if ((existingProduct.categoryId !== category.id && !legacyGemstoneCategory) || existingProduct.gemstoneTypeId !== gemstoneTypeId || existingProduct.materialOptionId !== materialOptionId) {
                  throw new ConflictException(`Mã ${sku} đã tồn tại ở danh mục hoặc loại đá khác. Hãy kiểm tra quy tắc mã hàng.`);
                }
                if (legacyGemstoneCategory && existingProduct.categoryId !== category.id) await tx.product.update({ where: { id: existingProduct.id }, data: { categoryId: category.id } });
                if (existingProduct.variants.length) throw new BadRequestException(`Mã ${sku} đã có ${existingProduct.variants.length} biến thể. Chọn kiểu quản lý tồn theo biến thể rồi nhập SKU con để cộng hoặc tạo biến thể.`);
                product = existingProduct;
              } else {
                product = await tx.product.create({ data: {
                  sku, name: productName, slug: `${slugify(productName).slice(0, 180)}-${skuUrlSuffix(sku)}`,
                  kind: category.kind, categoryId: category.id, gemstoneTypeId, materialOptionId,
                  status: "DRAFT", publicationHistoryKnown: true, stock: 0, price: profilePrice,
                  ...chainReceiptMetadata(category, sku, newProduct.chainMetadata),
                  ...(caratInventory ? { stockCarat: 0, gemstoneCutCode: caratCutCode, gemstoneSize: caratSize,
                    gemstoneQuality: String(newProduct.gemstoneQuality || "").trim().slice(0, 40) || null } : {}),
                  ...(standalonePremiumGemstone ? { isPremiumGemstone: true, lengthCm, widthCm } : {}),
                  ...profilePriceSync,
                }, include: { category: true, materialOption: true, gemstoneType: true, variants: true } });
              }
            }
          } else {
            product = await tx.product.findUnique({ where: { id: String(item.productId) }, include: { category: true, materialOption: true, gemstoneType: true, variants: true } });
            if (!product) throw new NotFoundException("Không tìm thấy mặt hàng trong kho.");
          }
          if ((item.quantityCarat != null) !== (product.stockCarat != null))
            throw new BadRequestException("Đơn vị nhập phải khớp đơn vị quản lý tồn của sản phẩm.");

          const receiptRows: Array<{ variant: Input | null; quantity: number; quantityKg: number | null; unitCost: number | null }> = newProductVariantDrafts.length
            ? newProductVariantDrafts.map((draft) => ({
                variant: (draft.variantId ? product.variants.find((entry: Input) => entry.id === draft.variantId) : null)
                  || product.variants.find((entry: Input) => entry.optionKey === draft.optionKey)
                  || product.variants.find((entry: Input) => String(entry.sku || "").toLocaleUpperCase("en") === String(draft.sku || "").toLocaleUpperCase("en"))
                  || null,
                quantity: draft.quantity,
                quantityKg: null,
                unitCost: draft.unitCost,
              }))
            : (() => {
                const variantId = String(item.variantId || "") || null;
                const variant = variantId ? product.variants.find((entry: Input) => entry.id === variantId) || null : null;
                if (variantId && !variant) throw new BadRequestException("Phiên bản không thuộc mặt hàng đã chọn.");
                if (product.variants.length && !variant) throw new BadRequestException(`Chọn một biến thể cụ thể cho ${product.name} để nhập đúng tồn kho.`);
                return [{ variant, quantity: item.quantity, quantityKg: item.quantityKg == null ? null : Number(item.quantityKg), unitCost: item.unitCost }];
              })();
          const sphereItems = Array.isArray(item.sphereItems)
            ? item.sphereItems as Array<{ label: string | null; weightKg: number }>
            : [];
          const isSphereInventory = isSphereInventoryProduct(product);
          let savedSphereHierarchy: { groupName: string; typeName: string; quality: string } | null = null;
          if (isSphereInventory) {
            if (!isWeightBasedProduct(product)) {
              throw new BadRequestException(`Vật phẩm ${product.name} phải được cấu hình quản lý tồn theo kg trước khi nhập kho.`);
            }
            if (receiptRows.length !== 1 || receiptRows[0].quantityKg == null) {
              throw new BadRequestException(`Vật phẩm ${product.name} phải nhập một tổng khối lượng kg cho SKU.`);
            }
            if (!sphereItems.length) {
              throw new BadRequestException(`Vật phẩm ${product.name} cần thêm từng món và kg tương ứng trước khi lưu.`);
            }
            const hierarchy = normalizeSphereHierarchy(item.sphereHierarchy || item);
            if (!hasSphereHierarchy(hierarchy)) {
              throw new BadRequestException(`Vật phẩm ${product.sku} cần nhập đủ Nhóm đá, Loại đá và Chất lượng trước khi lưu.`);
            }
            const declaredKg = Math.round(Number(receiptRows[0].quantityKg) * inventoryKgScale) / inventoryKgScale;
            const detailedKg = sumSphereWeights(sphereItems);
            if (detailedKg !== declaredKg) {
              throw new BadRequestException(`Tổng kg từng món (${detailedKg} kg) chưa khớp tổng kg SKU (${declaredKg} kg) của ${product.sku}.`);
            }
            const groupSlug = sphereHierarchySlug(hierarchy.groupName);
            const typeSlug = sphereHierarchySlug(hierarchy.typeName);
            if (!groupSlug || !typeSlug) throw new BadRequestException(`Nhóm đá hoặc loại đá của ${product.sku} không hợp lệ.`);
            const group = await tx.sphereStoneGroup.upsert({
              where: { slug: groupSlug },
              create: { name: hierarchy.groupName, slug: groupSlug },
              update: {},
            });
            const stoneType = await tx.sphereStoneType.upsert({
              where: { groupId_slug: { groupId: group.id, slug: typeSlug } },
              create: { groupId: group.id, name: hierarchy.typeName, slug: typeSlug },
              update: {},
            });
            const persistedMapping = await tx.product.findUniqueOrThrow({
              where: { id: product.id },
              select: { sphereQuality: true, sphereStoneType: { select: { name: true, group: { select: { name: true } } } } },
            });
            if (persistedMapping.sphereStoneType && (
              normalizeCatalogText(persistedMapping.sphereStoneType.group.name) !== normalizeCatalogText(hierarchy.groupName)
              || normalizeCatalogText(persistedMapping.sphereStoneType.name) !== normalizeCatalogText(hierarchy.typeName)
              || normalizeCatalogText(persistedMapping.sphereQuality) !== normalizeCatalogText(hierarchy.quality)
            )) {
              throw new BadRequestException(`SKU ${product.sku} đã thuộc ${persistedMapping.sphereStoneType.group.name} → ${persistedMapping.sphereStoneType.name} → ${persistedMapping.sphereQuality || "chưa rõ chất lượng"}. Không thể đổi phân cấp khi nhập kho.`);
            }
            if (!persistedMapping.sphereStoneType || !persistedMapping.sphereQuality) {
              await tx.product.update({ where: { id: product.id }, data: { sphereStoneTypeId: stoneType.id, sphereQuality: hierarchy.quality } });
            }
            savedSphereHierarchy = hierarchy;
          } else if (sphereItems.length) {
            throw new BadRequestException(`Chỉ vật phẩm đã cấu hình quản lý theo món/kg mới được nhập danh sách từng món theo kg.`);
          }
          const lastSphereItem = isSphereInventory
            ? await tx.productSphereItem.findFirst({
                where: { productId: product.id },
                orderBy: { sortOrder: "desc" },
                select: { sortOrder: true },
              })
            : null;
          let savedSphereItems = false;
          for (const row of receiptRows) {
            const variant = row.variant;
            const isWeightBased = isWeightBasedProduct(product);
            if (isWeightBased && variant) throw new BadRequestException(`Vật phẩm ${product.name} đang quản lý tồn theo kg nên không nhập theo biến thể.`);
            if (isWeightBased && (row.quantityKg == null || row.quantityKg <= 0)) throw new BadRequestException(`Vật phẩm ${product.name} cần nhập khối lượng kg lớn hơn 0.`);
            if (!isWeightBased && row.quantityKg != null) throw new BadRequestException(`${product.name} đang quản lý theo cái/viên, không nhận khối lượng kg.`);
            let stockBefore: number;
            let stockAfter: number;
            let stockBeforeKg: number | null = null;
            let stockAfterKg: number | null = null;
            let variantLabel: string | null = null;
            if (variant) {
              await tx.productPriceVariant.update({ where: { id: variant.id }, data: { stock: { increment: row.quantity } } });
              const updatedVariant = await tx.productPriceVariant.findUniqueOrThrow({ where: { id: variant.id }, select: { stock: true } });
              stockAfter = updatedVariant.stock;
              stockBefore = stockAfter - row.quantity;
              const currentVariants = await tx.productPriceVariant.findMany({ where: { productId: product.id }, select: { stock: true } });
              const productStock = currentVariants.reduce((sum, current) => sum + current.stock, 0);
              await tx.product.update({ where: { id: product.id }, data: { stock: productStock, soldOutAt: productStock > 0 ? null : product.soldOutAt } });
              variantLabel = variantDisplayLabel(variant);
            } else if (item.quantityCarat != null) {
              stockBefore = product.stock;
              stockAfter = product.stock;
              await tx.product.update({ where: { id: product.id }, data: { stockCarat: { increment: item.quantityCarat } } });
            } else if (isWeightBased) {
              const quantityKg = row.quantityKg as number;
              const itemCount = isSphereInventory ? sphereItems.length : row.quantity;
              await tx.product.update({ where: { id: product.id }, data: { stock: { increment: itemCount }, stockKg: { increment: quantityKg }, soldOutAt: null } });
              const updatedProduct = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true, stockKg: true } });
              stockAfter = updatedProduct.stock;
              stockBefore = stockAfter - itemCount;
              stockAfterKg = Number(updatedProduct.stockKg);
              stockBeforeKg = Math.round((stockAfterKg - quantityKg) * inventoryKgScale) / inventoryKgScale;
            } else {
              if (row.quantity === 0 && item.newProduct?.zeroStockCatalog === true) {
                stockBefore = product.stock;
                stockAfter = product.stock;
              } else {
                await tx.product.update({ where: { id: product.id }, data: { stock: { increment: row.quantity }, soldOutAt: null } });
                const updatedProduct = await tx.product.findUniqueOrThrow({ where: { id: product.id }, select: { stock: true } });
                stockAfter = updatedProduct.stock;
                stockBefore = stockAfter - row.quantity;
              }
            }
            const productSku = variant?.sku || product.sku;
            const inventoryQuantity = isWeightBased && isSphereInventory ? sphereItems.length : row.quantity;
            const stoneName = product.kind === "GEMSTONE" ? product.gemstoneType?.name || product.materialOption?.name || null : product.materialOption?.name || null;
            const lineQuantityForCost = item.quantityCarat != null ? Number(item.quantityCarat) : isWeightBased ? Number(row.quantityKg) : row.quantity;
            const lineTotal = item.quantityCarat != null ? caratLineTotal(lineQuantityForCost, row.unitCost) : row.unitCost == null ? null : Math.round(lineQuantityForCost * row.unitCost);
            await tx.inventoryReceiptItem.create({ data: {
              receiptId: savedReceipt.id, productId: product.id, variantId: variant?.id || null,
              productName: product.name, productSku, quality: variant?.quality || null, shape: variant?.shape || null, beadSize: variant?.beadSize || (item.quantityCarat != null ? product.gemstoneSize : null),
              carat: variant?.carat || null, gemstoneQuality: variant?.gemstoneQuality || (item.quantityCarat != null ? product.gemstoneQuality : null), categoryName: product.category?.name || null,
              stoneName, kind: product.kind, quantity: inventoryQuantity, quantityKg: row.quantityKg, quantityCarat: item.quantityCarat ?? null, unitCost: row.unitCost, lineTotal,
              sphereStoneGroupName: savedSphereHierarchy?.groupName || null,
              sphereStoneTypeName: savedSphereHierarchy?.typeName || null,
              sphereQuality: savedSphereHierarchy?.quality || null,
            } });
            if (isSphereInventory && !savedSphereItems) {
              await tx.productSphereItem.createMany({
                data: sphereItems.map((sphere, index) => ({
                  productId: product.id,
                  receiptId: savedReceipt.id,
                  label: sphere.label,
                  weightKg: sphere.weightKg,
                  status: "AVAILABLE",
                  sortOrder: (lastSphereItem?.sortOrder ?? -1) + index + 1,
                })),
              });
              savedSphereItems = true;
            }
            await tx.inventoryMovement.create({ data: {
              productId: product.id, variantId: variant?.id || null, productName: product.name,
              productSku: variant?.sku || product.sku, variantLabel, type: "IN", quantity: inventoryQuantity,
              quantityKg: row.quantityKg, quantityCarat: item.quantityCarat ?? null, stockBefore, stockAfter, stockBeforeKg, stockAfterKg,
              ...(item.quantityCarat != null ? { stockBeforeCarat: Number(product.stockCarat), stockAfterCarat: Math.round((Number(product.stockCarat) + Number(item.quantityCarat)) * 1000) / 1000 } : {}),
              reference: receiptNo, note: String(input.note || input.additionalNote || "").trim().slice(0, 2000) || null,
            } });
            changedProductIds.push(product.id);
          }
        }
        await this.hooks.queueProductStockSync(tx, changedProductIds);
        return tx.inventoryReceipt.findUniqueOrThrow({ where: { id: savedReceipt.id }, include: { items: true } });
      }, { isolationLevel: "Serializable", maxWait: 10_000, timeout: 60_000 });
      for (const id of new Set(changedProductIds)) this.hooks.publishCatalogChange("product", "updated", id);
      // The committed receipt is already queued as PENDING. POS365's worker
      // retries it independently, so an external request must not hold up saving.
      return receipt;
    } catch (error: any) {
      if (error?.code === "P2002") throw new ConflictException("Mã phiếu hoặc SKU vừa được sử dụng. Kiểm tra số thứ tự và thử lại.");
      if (error?.code === "P2034") {
        const duplicate = await this.prisma.inventoryReceipt.findFirst({
          where: { requestFingerprint, createdAt: { gte: new Date(Date.now() - inventoryReceiptDuplicateWindowMs) } },
          orderBy: { createdAt: "desc" },
          select: { receiptNo: true },
        });
        if (duplicate) throw new ConflictException(`Phiếu có nội dung nhập trùng với ${duplicate.receiptNo} vừa tạo trong 5 phút qua. GEME đã chặn để tránh cộng tồn kho hai lần.`);
      }
      throw error;
    }
  }

  async updateMinimumStock(id: string, value: unknown) {
    const minimumStock = Number(value);
    if (!Number.isInteger(minimumStock) || minimumStock < 0 || minimumStock > 1000000) {
      throw new BadRequestException("Mức tồn tối thiểu phải là số nguyên từ 0 đến 1.000.000.");
    }
    try { return await this.prisma.product.update({ where: { id }, data: { minimumStock } }); }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy sản phẩm."); throw error; }
  }

  async createInventoryMovement(input: Input, actor?: { id: string; correlationId?: string }) {
    const productId = String(input.productId || "");
    const variantId = input.variantId ? String(input.variantId) : null;
    const type = String(input.type || "").toUpperCase();
    const quantityKg = input.quantityKg === undefined || input.quantityKg === null || input.quantityKg === ""
      ? null
      : normalizeInventoryKg(input.quantityKg);
    const quantity = quantityKg === null ? Number(input.quantity) : 0;
    if (!productId || !["IN", "OUT"].includes(type)) throw new BadRequestException("Chọn sản phẩm và loại nhập hoặc xuất kho.");
    if (quantityKg === null && (!Number.isInteger(quantity) || quantity < 1 || quantity > 100000)) throw new BadRequestException("Số lượng phải là số nguyên từ 1 đến 100.000.");

    const movement = await this.prisma.$transaction(async (tx) => {
      const delta = type === "IN" ? quantity : -quantity;
      let productName: string;
      let productSku: string;
      let stockBefore: number;
      let stockAfter: number;
      let stockBeforeKg: number | null = null;
      let stockAfterKg: number | null = null;
      let variantLabel: string | null = null;

      if (variantId) {
        const product = await tx.product.findUnique({ where: { id: productId }, select: { id: true, name: true, sku: true, kind: true } });
        if (!product) throw new NotFoundException("Không tìm thấy sản phẩm.");
        if (quantityKg !== null || isWeightBasedProduct(product)) throw new BadRequestException("Vật phẩm quản lý theo kg không hỗ trợ điều chỉnh theo biến thể.");
        const selectedVariant = await tx.productPriceVariant.findFirst({
          where: { id: variantId, productId }, select: { id: true, sku: true, shape: true, quality: true, beadSize: true },
        });
        if (!selectedVariant) throw new BadRequestException("Phiên bản không thuộc sản phẩm đã chọn.");

        // Update the variant atomically, then lock and reconcile its product
        // aggregate in the same variant -> product order used by checkout.
        const variantRows = await tx.$queryRaw<Array<{ stockBefore: number; stockAfter: number }>>`
          UPDATE "product_price_variants"
          SET "stock" = "stock" + ${delta}
          WHERE "id" = ${variantId}::uuid AND "product_id" = ${productId}::uuid AND "stock" + ${delta} >= 0
          RETURNING ("stock" - ${delta})::int AS "stockBefore", "stock"::int AS "stockAfter"
        `;
        if (!variantRows.length) throw new BadRequestException("Số lượng xuất vượt quá tồn kho của phiên bản hoặc tồn vừa thay đổi.");

        const lockedProduct = await tx.$queryRaw<Array<{ id: string; stock: number }>>`
          SELECT "id", "stock" FROM "products" WHERE "id" = ${productId}::uuid FOR UPDATE
        `;
        if (!lockedProduct.length) throw new NotFoundException("Không tìm thấy sản phẩm.");
        const aggregateRows = await tx.$queryRaw<Array<{ stock: number }>>`
          SELECT COALESCE(SUM("stock"), 0)::int AS "stock" FROM "product_price_variants" WHERE "product_id" = ${productId}::uuid
        `;
        const variantStockAfter = Number(aggregateRows[0]?.stock || 0);
        const variantStockBefore = variantStockAfter - delta;
        if (lockedProduct[0].stock !== variantStockBefore) await tx.auditLog.create({ data: {
          adminId: actor?.id || null,
          correlationId: actor?.correlationId,
          action: "INVENTORY_PARENT_STOCK_RECONCILED",
          entityType: "PRODUCT",
          entityId: productId,
          before: { productStock: lockedProduct[0].stock, variantStockTotal: variantStockBefore },
          after: { reconciledStock: variantStockBefore, movementDelta: delta, productStock: variantStockAfter, variantStockTotal: variantStockAfter },
        } });

        const now = new Date();
        const productRows = await tx.$queryRaw<Array<{ stockAfter: number }>>`
          UPDATE "products"
          SET "stock" = ${variantStockAfter},
              "sold_out_at" = CASE
                WHEN ${variantStockAfter} = 0 THEN COALESCE("sold_out_at", ${now})
                WHEN ${variantStockAfter} > 0 THEN NULL
                ELSE "sold_out_at"
              END
          WHERE "id" = ${productId}::uuid
          RETURNING "stock"::int AS "stockAfter"
        `;
        if (!productRows.length) throw new BadRequestException("Không thể cập nhật tồn tổng sản phẩm sau khi điều chỉnh biến thể; giao dịch đã được hủy.");
        productName = product.name;
        productSku = selectedVariant.sku || product.sku;
        stockBefore = variantRows[0].stockBefore;
        stockAfter = variantRows[0].stockAfter;
        variantLabel = variantDisplayLabel(selectedVariant);
      } else {
        // Serialize the no-variant check with product edits that add variants.
        await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${productId}::uuid FOR UPDATE`;
        const product = await tx.product.findUnique({
          where: { id: productId },
          include: { variants: { select: { id: true }, take: 1 } },
        });
        if (!product) throw new NotFoundException("Không tìm thấy sản phẩm.");
        if (isSphereInventoryProduct(product)) {
          throw new BadRequestException("Vật phẩm phải được nhập bằng phiếu nhập kèm phân cấp đá, chất lượng và từng món/kg. Không thể điều chỉnh kg trực tiếp vì sẽ làm lệch tồn của từng món.");
        }
        if (product.variants.length) throw new BadRequestException("Sản phẩm có biến thể; hãy chọn SKU/biến thể cụ thể để điều chỉnh tồn kho.");

        const now = new Date();
        const isWeightBased = isWeightBasedProduct(product);
        if (isWeightBased && quantityKg === null) throw new BadRequestException("Vật phẩm cần nhập khối lượng kg để điều chỉnh tồn kho.");
        if (!isWeightBased && quantityKg !== null) throw new BadRequestException("Sản phẩm này quản lý theo cái/viên, không nhận khối lượng kg.");
        const productRows = isWeightBased
          ? await tx.$queryRaw<Array<{ stockBeforeKg: number; stockAfterKg: number; stock: number }>>`
              UPDATE "products"
              SET "stock_kg" = "stock_kg" + ${type === "IN" ? quantityKg! : -quantityKg!},
                  "sold_out_at" = CASE
                    WHEN "stock_kg" + ${type === "IN" ? quantityKg! : -quantityKg!} = 0 THEN COALESCE("sold_out_at", ${now})
                    WHEN "stock_kg" + ${type === "IN" ? quantityKg! : -quantityKg!} > 0 THEN NULL
                    ELSE "sold_out_at"
                  END
              WHERE "id" = ${productId}::uuid AND "stock_kg" + ${type === "IN" ? quantityKg! : -quantityKg!} >= 0
              RETURNING ("stock_kg" - ${type === "IN" ? quantityKg! : -quantityKg!})::numeric AS "stockBeforeKg", "stock_kg"::numeric AS "stockAfterKg", "stock"::int AS "stock"
            `
          : await tx.$queryRaw<Array<{ stockBefore: number; stockAfter: number }>>`
              UPDATE "products"
              SET "stock" = "stock" + ${delta},
                  "sold_out_at" = CASE
                    WHEN "stock" + ${delta} = 0 THEN COALESCE("sold_out_at", ${now})
                    WHEN "stock" + ${delta} > 0 THEN NULL
                    ELSE "sold_out_at"
                  END
              WHERE "id" = ${productId}::uuid AND "stock" + ${delta} >= 0
              RETURNING ("stock" - ${delta})::int AS "stockBefore", "stock"::int AS "stockAfter"
            `;
        if (!productRows.length) {
          if (type === "OUT") throw new BadRequestException(isWeightBased ? "Khối lượng xuất vượt quá tồn kho hiện tại hoặc tồn vừa thay đổi." : "Số lượng xuất vượt quá tồn kho hiện tại hoặc tồn vừa thay đổi.");
          throw new NotFoundException("Không tìm thấy sản phẩm.");
        }
        productName = product.name;
        productSku = product.sku;
        if (isWeightBased) {
          const row = productRows[0] as { stockBeforeKg: number; stockAfterKg: number; stock: number };
          stockBefore = row.stock;
          stockAfter = row.stock;
          stockBeforeKg = Number(row.stockBeforeKg);
          stockAfterKg = Number(row.stockAfterKg);
        } else {
          const row = productRows[0] as { stockBefore: number; stockAfter: number };
          stockBefore = row.stockBefore;
          stockAfter = row.stockAfter;
        }
      }

      const savedMovement = await tx.inventoryMovement.create({ data: {
        productId, variantId, productName, productSku, variantLabel, type, quantity, quantityKg, stockBefore, stockAfter, stockBeforeKg, stockAfterKg,
        reference: input.reference ? String(input.reference).trim().slice(0, 120) : null,
        note: input.note ? String(input.note).trim().slice(0, 2000) : null,
      } });
      await this.hooks.queueProductStockSync(tx, [productId]);
      return savedMovement;
    });
    this.hooks.publishCatalogChange("product", "updated", productId);
    return movement;
  }

}
