export function isReturnEligible(
  order: { status: string; carrierShipmentStatus?: string | null; deliveredAt: Date | null },
  now = Date.now(),
) {
  if (order.status !== "DELIVERED" && order.carrierShipmentStatus !== "DELIVERED") return false;
  if (!order.deliveredAt) return false;
  const delivered = order.deliveredAt.getTime();
  return Number.isFinite(delivered) && delivered <= now && now - delivered <= 24 * 60 * 60_000;
}
