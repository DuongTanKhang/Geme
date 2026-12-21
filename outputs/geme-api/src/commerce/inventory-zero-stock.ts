import { BadRequestException } from "@nestjs/common";

type ZeroStockReceiptLine = {
  productId?: unknown;
  quantity?: unknown;
  quantityKg?: unknown;
  sphereItems?: unknown;
  newProduct?: {
    kind?: unknown;
    zeroStockCatalog?: unknown;
    variants?: unknown;
  } | null;
};

export function validateZeroStockReceiptLine(item: ZeroStockReceiptLine): boolean {
  if (item.newProduct?.zeroStockCatalog !== true) return false;
  const variants = Array.isArray(item.newProduct.variants) ? item.newProduct.variants : [];
  const gemstone = (item.newProduct as { kind?: unknown } | null)?.kind === "GEMSTONE";
  const bangle = item.newProduct.kind === "JEWELRY" && variants.length > 0
    && variants.every((v: any) => typeof v.bangleQualityCode === "string" && (/^[ORS]?\d{1,6}$/.test(v.bangleQualityCode) || (v.bangleQualityCode === "A" && v.quality === "A")) && !v.shape && Number(v.quantity) === 0);
  if (item.productId || (variants.length && !gemstone && !bangle)) {
    throw new BadRequestException("Lưu mã hàng tồn 0 chỉ áp dụng cho một SKU mới, không áp dụng cho sản phẩm có sẵn hoặc nhóm biến thể.");
  }
  if (gemstone && (!variants.length || variants.some((v: any) => Number(v.quantity) !== 0)))
    throw new BadRequestException("Mã đá quý tồn 0 cần biến thể có số lượng đúng bằng 0.");
  if (Number(item.quantity) !== 0 || !Number.isInteger(Number(item.quantity))) {
    throw new BadRequestException("Mã hàng lưu tồn 0 phải có số lượng đúng bằng 0.");
  }
  const hasQuantityKg = item.quantityKg !== undefined && item.quantityKg !== null && String(item.quantityKg).trim() !== "";
  if (hasQuantityKg || (Array.isArray(item.sphereItems) && item.sphereItems.length > 0)) {
    throw new BadRequestException("Mã hàng tồn 0 chỉ lưu một SKU trang sức đơn, không kèm khối lượng kg hoặc danh sách từng món.");
  }
  return true;
}

export function validateZeroStockProduct(product: { kind?: unknown; name?: unknown; price?: unknown; allowUnpricedBangle?: boolean }): void {
  const name = typeof product.name === "string" ? product.name.trim() : "";
  const price = Number(product.price);
  const unpricedBangle = product.allowUnpricedBangle === true && product.kind === "JEWELRY" && (product.price == null || product.price === "");
  if (!["JEWELRY", "GEMSTONE"].includes(String(product.kind)) || !name || (!unpricedBangle && (!Number.isSafeInteger(price) || price <= 0))) {
    throw new BadRequestException("Mã hàng lưu tồn 0 cần là trang sức hoặc đá quý, có tên sản phẩm và giá bán tham khảo lớn hơn 0.");
  }
}

export function isUnpricedLegacyChainCatalog(category: { kind: string; slug: string }, product: { allowLegacySku?: unknown; legacySku?: unknown }, variants: unknown[]): boolean {
  return category.kind === "JEWELRY" && category.slug === "vong-chuoi-tay"
    && product.allowLegacySku === true && /^NSB[A-Z]{2,6}[0-9]/i.test(String(product.legacySku || ""))
    && variants.length === 0;
}
