import { HttpException, Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service.js";
import { ChatgptAdsService } from "./chatgpt-ads.service.js";
import { conversionAutomationConfig, paidConversion } from "./chatgpt-conversion-rules.js";

@Injectable()
export class ChatgptConversionWorker implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly prisma: PrismaService, private readonly ads: ChatgptAdsService) {}

  onModuleInit() {
    if (!conversionAutomationConfig()) return;
    this.timer = setInterval(() => void this.tick(), 60_000);
    this.timer.unref?.();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async health() {
    const since = new Date(Date.now() - 30 * 86400000);
    const [consented, attributed, sent, stopped, pending, failures] = await Promise.all([
      this.prisma.marketingSession.count({ where: { startedAt: { gte: since }, openaiAdsConsentAt: { not: null } } }),
      this.prisma.marketingSession.count({ where: { startedAt: { gte: since }, openaiAdsConsentAt: { not: null }, openaiOppref: { not: null } } }),
      this.prisma.chatgptConversionDelivery.count({ where: { sentAt: { gte: since } } }),
      this.prisma.chatgptConversionDelivery.count({ where: { stoppedAt: { gte: since } } }),
      this.prisma.chatgptConversionDelivery.count({ where: { sentAt: null, stoppedAt: null } }),
      this.prisma.chatgptConversionDelivery.groupBy({ by: ["lastError"], where: { stoppedAt: { gte: since }, lastError: { not: null } }, _count: true }),
    ]);
    return { configured: Boolean(conversionAutomationConfig()), periodDays: 30, consented, attributed, sent, stopped, pending,
      failures: failures.map(f => ({ reason: f.lastError, count: f._count })), checkedAt: new Date().toISOString() };
  }

  async tick() {
    const config = conversionAutomationConfig();
    if (!config || this.running) return;
    this.running = true;
    try {
      // Only enqueue fully paid website orders with consent already recorded at checkout.
      const candidates = await this.prisma.$queryRaw<{ id: string }[]>`
        SELECT o.id FROM orders o
        JOIN marketing_sessions s ON s.id = o.marketing_session_id
        WHERE o.sales_channel = 'WEBSITE' AND o.status::text <> 'CANCELLED'
          AND o.placed_at >= ${config.startAt} AND s.openai_ads_consent_at <= o.placed_at
          AND NOT EXISTS (SELECT 1 FROM chatgpt_conversion_deliveries d WHERE d.order_id = o.id)
          AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status::text IN ('REFUNDED', 'PARTIALLY_REFUNDED'))
          AND (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.order_id = o.id AND p.status::text = 'PAID' AND p.paid_at IS NOT NULL) >= o.total_amount
          AND EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id AND p.status::text = 'PAID' AND p.paid_at >= ${config.startAt} AND p.paid_at >= NOW() - INTERVAL '7 days')
          AND o.total_amount > 0
        ORDER BY o.placed_at ASC LIMIT 200
      `;
      if (candidates.length) await this.prisma.chatgptConversionDelivery.createMany({ data: candidates.map(({ id }) => ({ orderId: id })), skipDuplicates: true });
      const now = new Date();
      const due = await this.prisma.chatgptConversionDelivery.findMany({
        where: { sentAt: null, stoppedAt: null, nextAttemptAt: { lte: now }, OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] },
        orderBy: { nextAttemptAt: "asc" }, take: 20,
      });
      for (const delivery of due) {
        const leaseUntil = new Date(Date.now() + 90_000);
        const claimed = await this.prisma.chatgptConversionDelivery.updateMany({
          where: { orderId: delivery.orderId, sentAt: null, stoppedAt: null, OR: [{ leaseUntil: null }, { leaseUntil: { lte: new Date() } }] },
          data: { leaseUntil, attempts: { increment: 1 } },
        });
        if (!claimed.count) continue;
        try {
          const order = await this.prisma.order.findUnique({
            where: { id: delivery.orderId },
            select: { id: true, status: true, salesChannel: true, placedAt: true, totalAmount: true,
              marketingSession: { select: { openaiAdsConsentAt: true, openaiOppref: true } },
              payments: { select: { status: true, amount: true, paidAt: true } } },
          });
          const conversion = order ? paidConversion(order, config) : null;
          if (!conversion) {
            await this.prisma.chatgptConversionDelivery.update({ where: { orderId: delivery.orderId }, data: { stoppedAt: new Date(), leaseUntil: null, lastError: "no_longer_eligible" } });
            continue;
          }
          await this.ads.sendPaidConversion(conversion);
          await this.prisma.chatgptConversionDelivery.update({ where: { orderId: delivery.orderId }, data: { sentAt: new Date(), leaseUntil: null, lastError: null } });
        } catch (error) {
          const attempts = delivery.attempts + 1;
          const response = error instanceof HttpException ? error.getResponse() : null;
          const providerStatus = response && typeof response === "object" && "providerStatus" in response && typeof response.providerStatus === "number" ? response.providerStatus : null;
          const failure = providerStatus ? "openai_http_" + providerStatus : error instanceof HttpException ? "geme_http_" + error.getStatus() : "delivery_failed";
          await this.prisma.chatgptConversionDelivery.update({ where: { orderId: delivery.orderId }, data: {
            leaseUntil: null, lastError: failure, ...(attempts >= 8 ? { stoppedAt: new Date() } : {}),
            nextAttemptAt: new Date(Date.now() + Math.min(6 * 60, 2 ** attempts) * 60_000),
          } });
        }
      }
    } catch {
      // Database or migration may be unavailable during startup. Retry on the next tick.
    } finally { this.running = false; }
  }
}
