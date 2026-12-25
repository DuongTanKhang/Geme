import type { AdminProduct } from "./products-workspace";
import { listOfflineOrders, queueOfflineOrder, verifyLocalOfflineGrant, type OfflinePosGrant } from "./offline-pos-store";

export async function enqueueOfflinePosOrder(order: Record<string, unknown>, key: string, products: AdminProduct[], reserves: Record<string, number>, grant: OfflinePosGrant) {
  if (!navigator.locks) throw new Error("Trình duyệt chưa hỗ trợ khóa POS offline giữa các tab.");
  return navigator.locks.request(`geme-pos-queue:${grant.adminId}:${grant.deviceId}`, () => enqueueLocked(order, key, products, reserves, grant));
}

async function enqueueLocked(order: Record<string, unknown>, key: string, products: AdminProduct[], reserves: Record<string, number>, grant: OfflinePosGrant) {
  if (!await verifyLocalOfflineGrant(grant)) throw new Error("Quyền POS offline đã hết hạn. Kết nối mạng để cấp lại.");
  const pending = (await listOfflineOrders()).filter(row => row.status !== "SYNCED" && row.adminId === grant.adminId && row.deviceId === grant.deviceId);
  const items = Array.isArray(order.items) ? order.items as Record<string, unknown>[] : [];
  if (!items.length) throw new Error("Đơn hàng chưa có sản phẩm.");
  for (const item of items) {
    const product = products.find(p => p.apiId === String(item.productId || "") || p.id === String(item.sku || ""));
    if (!product) throw new Error("Sản phẩm không có trong danh mục POS offline.");
    const variant = product.priceVariants?.find(v => v.id === String(item.variantId || ""));
    const sphere = product.sphereItems?.find(v => v.id === String(item.sphereItemId || ""));
    const priorItems = pending.flatMap(row => Array.isArray(row.payload.items) ? row.payload.items as Record<string, unknown>[] : []);
    if (sphere) {
      const available = (product.sphereItems || []).filter(v => v.status === "AVAILABLE").sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0));
      const reserve = Math.max(0, Number(reserves[product.id]) || 0);
      if (!reserve || !available.slice(-reserve).some(v => v.id === sphere.id) || priorItems.some(v => v.sphereItemId === sphere.id))
        throw new Error("Món này không còn trong tồn dự phòng offline.");
    } else {
      const sku = variant?.sku || product.id;
      const cap = Math.min(variant?.stock ?? product.stock, Math.max(0, Number(reserves[sku]) || 0));
      const used = priorItems.filter(v => String(v.productId || "") === String(product.apiId || "") && String(v.variantId || "") === String(item.variantId || ""))
        .reduce((sum, v) => sum + (Number(v.quantity) || 0), 0);
      const quantity = Number(item.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > cap - used) throw new Error(`SKU ${sku} không đủ tồn dự phòng offline.`);
    }
  }
  const id = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const record = { id, idempotencyKey: key, createdAt, adminId: grant.adminId, deviceId: grant.deviceId, status: "QUEUED" as const,
    payload: { ...order, offlineClientOrderId: id, offlineCreatedAt: createdAt } };
  await queueOfflineOrder(record,grant);
  return record;
}
