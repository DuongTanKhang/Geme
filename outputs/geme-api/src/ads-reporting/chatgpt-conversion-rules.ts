export type PaidConversion = { orderId: string; paidAt: Date; amount: number; oppref?: string };
export type ConversionAutomationConfig = { pixelId: string; sourceUrl: string; startAt: Date };
const WEEK = 7 * 24 * 60 * 60 * 1000;

export function conversionAutomationConfig(env: NodeJS.ProcessEnv = process.env): ConversionAutomationConfig | null {
  if (env.OPENAI_ADS_AUTOMATION_ENABLED !== "true") return null;
  const pixelId = (env.OPENAI_ADS_CONVERSION_PIXEL_ID || "").trim();
  const startAt = new Date(env.OPENAI_ADS_AUTOMATION_START_AT || "");
  if (!/^[A-Za-z0-9._~-]{1,200}$/.test(pixelId) || !Number.isFinite(startAt.getTime())) return null;
  try {
    const url = new URL(env.OPENAI_ADS_CONVERSION_SOURCE_URL || "");
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    return { pixelId, sourceUrl: url.toString(), startAt };
  } catch { return null; }
}

type OrderForConversion = {
  id: string; status: string; salesChannel: string; placedAt: Date; totalAmount: unknown;
  marketingSession: { openaiAdsConsentAt: Date | null; openaiOppref: string | null } | null;
  payments: { status: string; amount: unknown; paidAt: Date | null }[];
};

export function paidConversion(order: OrderForConversion, config: ConversionAutomationConfig, now = Date.now()): PaidConversion | null {
  const consent = order.marketingSession?.openaiAdsConsentAt;
  if (order.salesChannel !== "WEBSITE" || order.status === "CANCELLED" || !consent || consent > order.placedAt || order.placedAt < config.startAt) return null;
  if (order.payments.some((p) => p.status === "REFUNDED" || p.status === "PARTIALLY_REFUNDED")) return null;
  const paid = order.payments.filter((p) => p.status === "PAID" && p.paidAt);
  const amount = Number(order.totalAmount);
  if (!Number.isSafeInteger(amount) || amount <= 0 || paid.reduce((sum, p) => sum + Number(p.amount), 0) < amount || !paid.length) return null;
  const paidAt = new Date(Math.max(...paid.map((p) => p.paidAt!.getTime())));
  if (!Number.isFinite(paidAt.getTime()) || paidAt.getTime() < config.startAt.getTime() || paidAt.getTime() < now - WEEK || paidAt.getTime() > now + 600_000) return null;
  return { orderId: order.id, paidAt, amount, ...(order.marketingSession?.openaiOppref ? { oppref: order.marketingSession.openaiOppref } : {}) };
}
