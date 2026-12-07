import { usesPhysicalItemInventory } from "./physical-item-inventory.js";

const KG_SCALE = 1000;
const kgTotal = (items: Array<{ weightKg: unknown }>) => Math.round(items.reduce((sum, item) => sum + (Number(item.weightKg) || 0), 0) * KG_SCALE) / KG_SCALE;

export type StockHealthProduct = {
  id: string;
  kind: string;
  sku: string;
  name: string;
  stock: number;
  stockKg?: unknown;
  category?: { name?: string | null } | null;
  sphereQuality?: string | null;
  sphereStoneType?: { name?: string | null; group?: { name?: string | null } | null } | null;
  sphereItems?: Array<{ id?: string; status?: unknown; weightKg: unknown }>;
  activeSphereReservations?: Array<{ sphereItemId: string | null; quantity: unknown; quantityKg?: unknown }>;
  variants?: Array<{ stock: number; stockKg?: unknown }>;
};

export type StockHealthIssue = {
  productId: string;
  sku: string;
  name: string;
  category: string;
  stoneGroup: string;
  stoneType: string;
  quality: string;
  problems: string[];
  expectedCount: number | null;
  actualCount: number;
  expectedKg: number | null;
  actualKg: number;
};

export function findInventoryStockIssues(products: StockHealthProduct[]): StockHealthIssue[] {
  const issues: StockHealthIssue[] = [];
  for (const product of products) {
    const physical = product.kind === "OTHER" && usesPhysicalItemInventory(product);
    const items = product.sphereItems || [];
    const availableItems = items.filter((item) => String(item.status || "AVAILABLE") === "AVAILABLE");
    const reservedItems = items.filter((item) => String(item.status || "AVAILABLE") === "RESERVED");
    const activeSphereReservations = product.activeSphereReservations || [];
    const variants = product.variants || [];
    const problems: string[] = [];
    let expectedCount: number | null = null;
    let expectedKg: number | null = null;
    let actualCount = Number(product.stock) || 0;
    let actualKg = Number(product.stockKg) || 0;

    if (variants.length) {
      expectedCount = variants.reduce((sum, item) => sum + (Number(item.stock) || 0), 0);
      if (actualCount !== expectedCount) problems.push("Tồn tổng không bằng tổng tồn biến thể.");
      if (physical) {
        expectedKg = Math.round(variants.reduce((sum, item) => sum + (Number(item.stockKg) || 0), 0) * KG_SCALE) / KG_SCALE;
        if (Math.abs(actualKg - expectedKg) >= 0.0005) problems.push("Tổng kg không bằng tổng kg biến thể.");
      }
    } else if (physical) {
      expectedCount = availableItems.length;
      expectedKg = kgTotal(availableItems);
      if (actualCount !== expectedCount) problems.push("Số lượng không bằng số món còn khả dụng.");
      if (Math.abs(actualKg - expectedKg) >= 0.0005) problems.push("Tổng kg không bằng tổng kg từng món.");
      if (availableItems.some((item) => !(Number(item.weightKg) > 0))) problems.push("Có món còn tồn nhưng kg không hợp lệ.");
    }

    if (physical && (reservedItems.length || activeSphereReservations.length)) {
      const reservationsBySphere = new Map<string, typeof activeSphereReservations>();
      for (const reservation of activeSphereReservations) {
        const sphereItemId = String(reservation.sphereItemId || "");
        if (!sphereItemId) {
          problems.push("Có lượt giữ tồn vật phẩm không gắn với quả cụ thể.");
          continue;
        }
        const rows = reservationsBySphere.get(sphereItemId) || [];
        rows.push(reservation);
        reservationsBySphere.set(sphereItemId, rows);
      }

      const sphereItemsById = new Map(items.filter((item) => item.id).map((item) => [item.id!, item]));
      for (const item of reservedItems) {
        const rows = item.id ? reservationsBySphere.get(item.id) || [] : [];
        if (rows.length !== 1) {
          problems.push(rows.length ? "Một món đang bị giữ bởi nhiều lượt đặt hàng." : "Có món mang trạng thái đang giữ nhưng không có đơn giữ tồn tương ứng.");
        }
      }
      for (const [sphereItemId, rows] of reservationsBySphere) {
        const item = sphereItemsById.get(sphereItemId);
        if (!item) {
          problems.push("Có đơn giữ tồn nhưng không tìm thấy quả tương ứng trong kho.");
          continue;
        }
        if (String(item.status || "AVAILABLE") !== "RESERVED") {
          problems.push("Có đơn giữ tồn nhưng quả không ở trạng thái đang giữ.");
        }
        if (rows.length > 1) problems.push("Một món đang bị giữ bởi nhiều lượt đặt hàng.");
        if (rows.length === 1 && Number(rows[0].quantity) !== 1) problems.push("Lượt giữ một quả phải có số lượng bằng 1.");
        if (rows.length === 1 && Math.abs((Number(rows[0].quantityKg) || 0) - (Number(item.weightKg) || 0)) >= 0.0005) {
          problems.push("Kg của lượt giữ không khớp kg quả đang được giữ.");
        }
      }
    }

    if (!problems.length) continue;
    issues.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category?.name || "Chưa phân danh mục",
      stoneGroup: product.sphereStoneType?.group?.name || "",
      stoneType: product.sphereStoneType?.name || "",
      quality: product.sphereQuality || "",
      problems,
      expectedCount,
      actualCount,
      expectedKg,
      actualKg,
    });
  }
  return issues;
}

export function sumSphereWeights(items: Array<{ weightKg: number }>) {
  return Math.round(items.reduce((sum, item) => sum + item.weightKg, 0) * KG_SCALE) / KG_SCALE;
}

export function availableSphereWeight(items: Array<{ weightKg: unknown }>) {
  return kgTotal(items);
}

export function physicalSphereInventoryMatches(product: { stock?: unknown; stockKg?: unknown; sphereItems?: Array<{ weightKg: unknown }> }) {
  return Number(product.stock) === (product.sphereItems || []).length
    && Math.abs((Number(product.stockKg) || 0) - availableSphereWeight(product.sphereItems || [])) < 0.0005;
}

export function weightedProductPublicationIssue(product: {
  stock?: unknown;
  stockKg?: unknown;
  sphereItems?: Array<{ label?: string | null; weightKg: unknown; price: unknown; imageUrls?: string[]; status?: unknown }>;
}) {
  const available = (product.sphereItems || []).filter((item) => String(item.status || "AVAILABLE") === "AVAILABLE");
  if (!available.length) return "chưa có món nào còn hàng.";
  const inventoryKg = availableSphereWeight(available);
  if (Number(product.stock) !== available.length || Math.abs((Number(product.stockKg) || 0) - inventoryKg) >= 0.0005) {
    return "tồn số lượng hoặc tổng kg chưa khớp danh sách từng món.";
  }
  const missingWeight = available.filter((item) => !(Number(item.weightKg) > 0));
  if (missingWeight.length) return `${missingWeight.length} món chưa có khối lượng hợp lệ.`;
  const missingPrice = available.filter((item) => !(Number(item.price) > 0));
  if (missingPrice.length) return `${missingPrice.length} món chưa có giá bán.`;
  const missingImage = available.filter((item) => !Array.isArray(item.imageUrls) || item.imageUrls.length === 0);
  if (missingImage.length) return `${missingImage.length} món chưa có ảnh.`;
  return null;
}
