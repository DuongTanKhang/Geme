import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { CatalogReadService } from "./catalog-read.service.js";

type Input = Record<string, any>;
const slugify = (value: string) => String(value || "").trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item-" + Date.now();
const enumValue = (value: unknown, allowed: string[], fallback: string) => allowed.includes(String(value)) ? String(value) : fallback;
const requiredJewelryCategories = [
  { name: "Nhẫn", slug: "nhan", sortOrder: 10 },
  { name: "Vòng Tay", slug: "vong-tay", sortOrder: 20 },
  { name: "Dây chuyền kèm mặt", slug: "day-chuyen", sortOrder: 25 },
  { name: "Mặt dây chuyền", slug: "mat-day-chuyen", sortOrder: 30 },
  { name: "Lắc tay", slug: "lac-tay", sortOrder: 40 },
] as const;
const requiredJewelryCategorySlugs = new Set<string>(requiredJewelryCategories.map((category) => category.slug));
const isRequiredJewelryRoot = (category: { slug: string; kind: string; level: number }) => category.slug === "trang-suc" && category.kind === "JEWELRY" && category.level === 1;
const isRequiredJewelryChild = (category: { slug: string; kind: string; level: number; parentId?: string | null }, rootId: string) => category.kind === "JEWELRY" && category.level === 2 && category.parentId === rootId && requiredJewelryCategorySlugs.has(category.slug);


@Injectable()
export class CatalogManagementService {
  private readonly logger = new Logger(CatalogManagementService.name);

  constructor(private readonly prisma: PrismaService, private readonly catalogReads: CatalogReadService) {}

  async ensureRequiredJewelryCategories() {
    let root = await this.prisma.category.findUnique({ where: { slug: "trang-suc" }, select: { id: true } });
    if (!root) {
      const legacyRoot = await this.prisma.category.findFirst({ where: { name: "Trang sức", kind: "JEWELRY", level: 1 }, select: { id: true } });
      root = legacyRoot
        ? await this.prisma.category.update({ where: { id: legacyRoot.id }, data: { name: "Trang sức", slug: "trang-suc", kind: "JEWELRY", usage: "PRODUCT_CATEGORY", level: 1, pricingMode: "FIXED", parentId: null }, select: { id: true } })
      : await this.prisma.category.create({ data: { name: "Trang sức", slug: "trang-suc", kind: "JEWELRY", usage: "PRODUCT_CATEGORY", level: 1, pricingMode: "FIXED", sortOrder: 1, status: "ACTIVE", description: "Các thiết kế trang sức GEME chế tác từ đá quý tự nhiên." }, select: { id: true } });
    } else {
      await this.prisma.category.update({ where: { id: root.id }, data: { name: "Trang sức", kind: "JEWELRY", usage: "PRODUCT_CATEGORY", level: 1, pricingMode: "FIXED", parentId: null, sortOrder: 1 } });
    }
    await this.prisma.category.upsert({
      where: { slug: "vat-pham" },
      create: { id: "00000000-0000-4000-8000-000000000003", name: "Vật Phẩm", slug: "vat-pham", kind: "OTHER", usage: "PRODUCT_CATEGORY", level: 1, pricingMode: "FIXED", parentId: null, sortOrder: 2, status: "ACTIVE", description: "Các vật phẩm GEME ngoài danh mục trang sức và đá quý." },
      update: { name: "Vật Phẩm", kind: "OTHER", usage: "PRODUCT_CATEGORY", level: 1, pricingMode: "FIXED", parentId: null, sortOrder: 2, description: "Các vật phẩm GEME ngoài danh mục trang sức và đá quý." },
    });
    await this.prisma.category.updateMany({ where: { slug: "da-quy", kind: "GEMSTONE", level: 1, parentId: null }, data: { sortOrder: 3 } });
    await this.prisma.category.updateMany({ where: { slug: "khac", kind: "OTHER", level: 1, parentId: null }, data: { sortOrder: 4 } });
    for (const category of requiredJewelryCategories) {
      await this.prisma.category.upsert({
        where: { slug: category.slug },
        create: { name: category.name, slug: category.slug, kind: "JEWELRY", usage: "PRODUCT_CATEGORY", level: 2, pricingMode: "FIXED", parentId: root.id, sortOrder: category.sortOrder, status: "ACTIVE" },
        update: { kind: "JEWELRY", usage: "PRODUCT_CATEGORY", level: 2, pricingMode: "FIXED", parentId: root.id },
      });
    }
  }

  private variantSkuFor(productSku: string, quality: string, beadSize: string, index: number) {
    const token = (value: string, fallback: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "D").toLocaleUpperCase("en").replace(/[^A-Z0-9]/g, "").slice(0, 14) || fallback;
    const qualityToken = token(quality, "VAR");
    const sizeToken = token(beadSize, "NA");
    const suffix = `-${qualityToken}-${sizeToken}-${String(index + 1).padStart(2, "0")}`;
    if (productSku.length + suffix.length > 64) throw new BadRequestException("SKU sản phẩm quá dài để gắn mã riêng cho biến thể. Hãy rút gọn tiền tố hoặc số thứ tự SKU.");
    return `${productSku}${suffix}`;
  }

  async backfillMissingJewelryVariantSkus() {
    const variants = await this.prisma.productPriceVariant.findMany({
      where: { sku: null, product: { kind: "JEWELRY" } },
      include: { product: { select: { sku: true } } },
      orderBy: [{ productId: "asc" }, { sortOrder: "asc" }, { id: "asc" }],
      take: 2000,
    });
    const variantIndexes = new Map<string, number>();
    for (const variant of variants) {
      try {
        const index = variantIndexes.get(variant.productId) || 0;
        variantIndexes.set(variant.productId, index + 1);
        const sku = this.variantSkuFor(variant.product.sku, variant.quality, variant.beadSize || "", index);
        const [productCollision, variantCollision] = await Promise.all([
          this.prisma.product.findUnique({ where: { sku }, select: { id: true } }),
          this.prisma.productPriceVariant.findUnique({ where: { sku }, select: { id: true } }),
        ]);
        if (productCollision || variantCollision) {
          this.logger.warn(`Bỏ qua backfill SKU biến thể ${variant.id}: mã ${sku} đã tồn tại.`);
          continue;
        }
        await this.prisma.productPriceVariant.updateMany({ where: { id: variant.id, sku: null }, data: { sku } });
      } catch (error) {
        this.logger.warn(`Bỏ qua backfill SKU biến thể ${variant.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (variants.length) this.logger.log(`Đã rà soát ${variants.length} biến thể trang sức còn thiếu SKU.`);
  }

  private async assertActiveCategoryAncestors(categoryId?: string | null) {
    let currentId = categoryId || null;
    const seen = new Set<string>();
    while (currentId) {
      if (seen.has(currentId)) throw new BadRequestException("Cấu trúc danh mục có vòng lặp, không thể hiện danh mục.");
      seen.add(currentId);
      const current = await this.prisma.category.findUnique({ where: { id: currentId }, select: { name: true, status: true, parentId: true } });
      if (!current) throw new BadRequestException("Danh mục cha không còn tồn tại.");
      if (current.status !== "ACTIVE") throw new BadRequestException(`Hãy hiện danh mục “${current.name}” trước khi hiện mục con.`);
      currentId = current.parentId;
    }
  }

  private categoryData(input: Input) {
    const name = String(input.name || "").trim();
    if (!name) throw new BadRequestException("Tên danh mục không được để trống.");
    const kind = enumValue(input.kind, ["JEWELRY", "OTHER", "GEMSTONE"], "JEWELRY") as any;
    return {
      name,
      slug: slugify(input.slug || name),
      kind,
      usage: enumValue(input.usage, ["PRODUCT_CATEGORY", "GEMSTONE_TYPE"], "PRODUCT_CATEGORY") as any,
      level: Math.max(1, Math.min(kind === "OTHER" ? 4 : 3, Number(input.level) || (input.parentId ? 2 : 1))),
  pricingMode: enumValue(input.pricingMode, ["FIXED", "QUALITY", "QUALITY_AND_BEAD_SIZE", "GEMSTONE_SIZE", "GEMSTONE_CARAT", "GEMSTONE_CARAT_AND_QUALITY"], "FIXED") as any,
      parentId: input.parentId || null,
      description: input.description || null,
      status: enumValue(input.status, ["ACTIVE", "INACTIVE"], "ACTIVE") as any,
      sortOrder: Math.max(0, Number(input.sortOrder) || 0),
      imageUrl: input.imageUrl || input.image || null,
      bannerUrl: input.bannerUrl || input.banner || null,
      seoTitle: input.seoTitle || null,
      seoDescription: input.seoDescription || null,
      isHot: Boolean(input.isHot),
    };
  }

  async createCategory(input: Input) {
    await this.ensureRequiredJewelryCategories();
    const data = this.categoryData(input);
    await this.validateCategoryHierarchy(data);
    try {
      const category = await this.prisma.category.create({ data });
      this.catalogReads.invalidateCategoryCache();
      return category;
    }
    catch (error: any) { if (error?.code === "P2002") throw new ConflictException("Slug danh mục đã tồn tại."); throw error; }
  }

  async updateCategory(id: string, input: Input) {
    await this.ensureRequiredJewelryCategories();
    try {
      const current = await this.prisma.category.findUnique({ where: { id } });
      if (!current) throw new NotFoundException("Không tìm thấy danh mục.");
      if (isRequiredJewelryRoot(current) || isRequiredJewelryChild(current, String(current.parentId || ""))) {
        const status = (input.status === undefined ? current.status : enumValue(input.status, ["ACTIVE", "INACTIVE"], current.status)) as typeof current.status;
        const name = input.name === undefined ? current.name : String(input.name).trim();
        if (!name) throw new BadRequestException("Tên danh mục không được để trống.");
        if (input.slug !== undefined && input.slug !== current.slug) {
          throw new BadRequestException("Không thể đổi đường dẫn của danh mục bắt buộc.");
        }
        if (status === "ACTIVE") await this.assertActiveCategoryAncestors(current.parentId);
        const category = await this.prisma.category.update({ where: { id }, data: { status, name } });
        this.catalogReads.invalidateCategoryCache();
        return category;
      }
      const data = this.categoryData(input);
      if (current.kind === "GEMSTONE" && current.level === 2 && current.usage === "GEMSTONE_TYPE" && (data.kind !== "GEMSTONE" || data.level !== 2 || data.usage !== "GEMSTONE_TYPE")) {
        const cutCount = await this.prisma.category.count({ where: { parentId: id, kind: "GEMSTONE", level: 3, usage: "PRODUCT_CATEGORY" } });
        if (cutCount > 0) throw new BadRequestException("Loại đá đang có dạng cắt cấp 3; hãy chuyển hoặc xóa các dạng cắt trước khi đổi cấu trúc.");
      }
      const parentUnchanged = data.parentId === current.parentId;
      if (data.status === "ACTIVE" && (current.status !== "ACTIVE" || !parentUnchanged)) await this.assertActiveCategoryAncestors(data.parentId);
      await this.validateCategoryHierarchy(data, id, data.status === "INACTIVE" || parentUnchanged);
      const category = await this.prisma.category.update({ where: { id }, data });
      this.catalogReads.invalidateCategoryCache();
      return category;
    }
    catch (error: any) { if (error?.code === "P2025") throw new NotFoundException("Không tìm thấy danh mục."); if (error?.code === "P2002") throw new ConflictException("Slug danh mục đã tồn tại."); throw error; }
  }

  async deleteCategory(id: string) {
    await this.ensureRequiredJewelryCategories();
    const root = await this.prisma.category.findUnique({ where: { id }, select: { id: true, name: true, slug: true, kind: true, usage: true, level: true, parentId: true } });
    if (!root) throw new NotFoundException("Không tìm thấy danh mục.");
    if (isRequiredJewelryRoot(root) || (root.parentId && requiredJewelryCategorySlugs.has(root.slug) && root.kind === "JEWELRY" && root.level === 2)) {
      throw new BadRequestException("Danh mục trang sức bắt buộc không được xóa; chỉ có thể ẩn hoặc hiện.");
    }

    await this.prisma.$transaction(async (tx) => {
      const children = await tx.category.count({ where: { parentId: id } });
      if (children) throw new BadRequestException("Danh mục còn danh mục con. Hãy xử lý hoặc xóa danh mục con trước.");
      const linkedProducts = await tx.product.count({ where: { OR: [{ categoryId: id }, { gemstoneTypeId: id }] } });
      if (linkedProducts) throw new BadRequestException(`Không thể xóa “${root.name}” vì đang có ${linkedProducts} sản phẩm phụ thuộc. Hãy ẩn danh mục hoặc chuyển sản phẩm sang danh mục khác.`);
      if (root.kind === "GEMSTONE" && root.level === 3 && root.parentId) {
        const linkedVariants = await tx.productPriceVariant.count({ where: { quality: root.name, product: { kind: "GEMSTONE", gemstoneTypeId: root.parentId } } });
        if (linkedVariants) throw new BadRequestException(`Không thể xóa dạng cắt “${root.name}” vì đang có ${linkedVariants} biến thể sản phẩm phụ thuộc. Hãy ẩn dạng cắt hoặc chuyển biến thể trước.`);
      }
      await tx.category.delete({ where: { id } });
    }, { isolationLevel: "Serializable" });
    this.catalogReads.invalidateCategoryCache();
    return { deleted: true, deletedCategories: 1, hiddenProducts: 0 };
  }

  private async validateCategoryHierarchy(data: Input, currentId?: string, allowInactiveParent = false) {
    const maximumLevel = data.kind === "OTHER" ? 4 : 3;
    if (data.level < 1 || data.level > maximumLevel) {
      throw new BadRequestException(`Nhóm ${data.kind} chỉ hỗ trợ tối đa ${maximumLevel} cấp danh mục.`);
    }
    if (data.usage === "GEMSTONE_TYPE" && (data.kind !== "GEMSTONE" || data.level !== 2)) {
      throw new BadRequestException("Loại đá phải là danh mục đá quý cấp 2.");
    }
    if (data.kind === "GEMSTONE" && data.level === 3 && data.usage !== "PRODUCT_CATEGORY") {
      throw new BadRequestException("Dạng cắt cấp 3 phải là danh mục sản phẩm.");
    }
    if (!data.parentId) {
      if (data.level !== 1) throw new BadRequestException("Danh mục cấp 2 hoặc cấp 3 phải có danh mục cha.");
      if (!currentId && data.kind === "JEWELRY" && data.slug !== "trang-suc") throw new BadRequestException("Nhóm cấp 1 của trang sức đã cố định là Trang sức.");
      return;
    }
    const parent = await this.prisma.category.findUnique({ where: { id: data.parentId }, select: { id: true, slug: true, kind: true, usage: true, level: true, status: true } });
    const gemstoneCutParent = data.kind === "GEMSTONE" && data.level === 3 && parent?.kind === "GEMSTONE" && parent.level === 2 && (parent.usage === "GEMSTONE_TYPE" || parent.usage === "PRODUCT_CATEGORY");
    const hiddenGemstoneRoot = data.kind === "GEMSTONE" && data.usage === "GEMSTONE_TYPE" && data.level === 2 && parent?.kind === "GEMSTONE" && parent.usage === "PRODUCT_CATEGORY" && parent.level === 1;
    if (!parent || (!allowInactiveParent && parent.status !== "ACTIVE" && !hiddenGemstoneRoot) || (parent.usage !== "PRODUCT_CATEGORY" && !gemstoneCutParent)) throw new BadRequestException("Danh mục cha phải đang hoạt động và đúng loại.");
    if (data.level !== parent.level + 1 || data.kind !== parent.kind) throw new BadRequestException("Cấp và nhóm của danh mục phải khớp với danh mục cha.");

    if (data.kind === "GEMSTONE" && data.level === 3 && !gemstoneCutParent) {
      throw new BadRequestException("Dạng cắt đá quý cấp 3 phải nằm dưới một loại đá quý cấp 2.");
    }

    if (data.kind === "JEWELRY") {
      const root = parent.level === 1 ? parent : await this.prisma.category.findFirst({ where: { id: parent.id, slug: "trang-suc", kind: "JEWELRY", level: 1 }, select: { id: true } });
      const jewelryRoot = parent.level === 1 && parent.slug === "trang-suc" ? parent : root ?? (parent.level > 1 ? await this.findJewelryRootFor(parent.id) : null);
      if (!jewelryRoot) throw new BadRequestException("Danh mục trang sức phải nằm dưới nhóm Trang sức.");
      if (data.level === 3) {
        if (parent.level !== 2 || parent.usage !== "PRODUCT_CATEGORY") throw new BadRequestException("Danh mục cấp 3 phải nằm dưới một danh mục sản phẩm cấp 2 đang hoạt động.");
      }
    }
    if (currentId) {
      let ancestorId: string | null = data.parentId;
      while (ancestorId) {
        if (ancestorId === currentId) throw new BadRequestException("Danh mục không thể chuyển vào bên dưới chính nó.");
        const ancestor: { parentId: string | null } | null = await this.prisma.category.findUnique({ where: { id: ancestorId }, select: { parentId: true } });
        ancestorId = ancestor?.parentId || null;
      }
    }
  }

  private async findJewelryRootFor(categoryId: string) {
    let current = await this.prisma.category.findUnique({ where: { id: categoryId }, select: { id: true, parentId: true, slug: true, kind: true, level: true } });
    while (current?.parentId) current = await this.prisma.category.findUnique({ where: { id: current.parentId }, select: { id: true, parentId: true, slug: true, kind: true, level: true } });
    return current && isRequiredJewelryRoot(current) ? { id: current.id } : null;
  }

}
