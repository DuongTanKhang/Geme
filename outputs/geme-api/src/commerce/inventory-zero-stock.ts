import { BadRequestException } from "@nestjs/common";

type ZeroStockReceiptLine = {
  productId?: unknown;
  quantity?: unknown;
  quantityKg?: unknown;
  sphereItems?: unknown;
  newProduct?: {
    zeroStockCatalog?: unknown;
    variants?: unknown;
  } | null;
};

export function validateZeroStockReceiptLine(item: ZeroStockReceiptLine): boolean {
  if (item.newProduct?.zeroStockCatalog !== true) return false;
  const variants = Array.isArray(item.newProduct.variants) ? item.newProduct.variants : [];
  if (item.productId || variants.length) {
    throw new BadRequestException("Lưu mã hàng tồn 0 chỉ áp dụng cho một SKU mới, không áp dụng cho sản phẩm có sẵn hoặc nhóm biến thể.");
  }
  if (Number(item.quantity) !== 0 || !Number.isInteger(Number(item.quantity))) {
    throw new BadRequestException("Mã hàng lưu tồn 0 phải có số lượng đúng bằng 0.");
  }
  const hasQuantityKg = item.quantityKg !== undefined && item.quantityKg !== null && String(item.quantityKg).trim() !== "";
  if (hasQuantityKg || (Array.isArray(item.sphereItems) && item.sphereItems.length > 0)) {
    throw new BadRequestException("Mã hàng tồn 0 chỉ lưu một SKU trang sức đơn, không kèm khối lượng kg hoặc danh sách từng món.");
  }
  return true;
}

export function validateZeroStockProduct(product: { kind?: unknown; name?: unknown; price?: unknown }): void {
  const name = typeof product.name === "string" ? product.name.trim() : "";
  const price = Number(product.price);
  if (product.kind !== "JEWELRY" || !name || !Number.isSafeInteger(price) || price <= 0) {
    throw new BadRequestException("Mã hàng lưu tồn 0 cần là trang sức, có tên sản phẩm và giá bán tham khảo lớn hơn 0.");
  }
}
