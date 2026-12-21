import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service.js";
import { AdsReportingService } from "./ads-reporting.service.js";

export const spendPlatforms = ["google-ads", "chatgpt-ads"] as const;
export type SpendPlatform = typeof spendPlatforms[number];
export const spendSources: Record<SpendPlatform, string> = { "google-ads": "Google Ads", "chatgpt-ads": "ChatGPT Ads" };
export type SpendCampaign = { id: string; name: string; amount: number };

export function vietnamDay(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const part = (key: string) => parts.find(p => p.type === key)?.value || "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function spendDays(count: number, now = new Date()) {
  const today = new Date(vietnamDay(now) + "T00:00:00Z").getTime();
  return Array.from({ length: Math.max(1, Math.min(31, count)) }, (_, i) => new Date(today - i * 86400000).toISOString().slice(0, 10));
}

@Injectable()
export class AdsSpendSyncService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private initial?: NodeJS.Timeout;
  private running = false;
  constructor(private readonly prisma: PrismaService, private readonly reporting: AdsReportingService) {}
  onModuleInit() {
    this.initial = setTimeout(() => void this.sync(30), 30_000);
    this.timer = setInterval(() => void this.sync(7), 6 * 60 * 60_000);
    this.initial.unref?.(); this.timer.unref?.();
  }
  onModuleDestroy() { if (this.initial) clearTimeout(this.initial); if (this.timer) clearInterval(this.timer); }
  start() {
    if (this.running) return { started: false, message: "Đang đồng bộ chi phí." };
    void this.sync(30);
    return { started: true, message: "Đã bắt đầu đồng bộ 30 ngày gần nhất." };
  }
  async sync(days: number) {
    if (this.running) return;
    this.running = true;
    try {
      for (const platform of spendPlatforms) {
        if (!this.reporting.status(platform).configured) continue;
        for (const date of spendDays(days)) {
          try { await this.syncDay(platform, date); } catch { /* Retry on the next scheduled run. */ }
        }
      }
    } finally { this.running = false; }
  }
  private async syncDay(platform: SpendPlatform, date: string) {
    const day = new Date(date + "T00:00:00Z"), now = new Date(), token = randomUUID();
    await this.prisma.adsSpendDay.createMany({ data: [{ platform, day, attemptedAt: now }], skipDuplicates: true });
    const claimed = await this.prisma.adsSpendDay.updateMany({
      where: { platform, day, OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }] },
      data: { leaseUntil: new Date(now.getTime() + 180_000), leaseToken: token, attemptedAt: now },
    });
    if (!claimed.count) return;
    try {
      const report = await this.reporting.report(platform, date, date);
      const amount = report.totals.spend;
      if (amount == null || !Number.isFinite(amount) || amount < 0 || report.currency !== "VND") {
        throw new Error("currency_or_spend_unavailable");
      }
      const grouped = new Map<string, SpendCampaign>();
      for (const row of report.rows) {
        if (row.spend == null || !Number.isFinite(row.spend) || row.spend < 0 || !row.id) throw new Error("incomplete_report");
        const existing = grouped.get(row.id) || { id: row.id, name: row.name, amount: 0 };
        existing.amount += row.spend;
        grouped.set(row.id, existing);
      }
      await this.prisma.adsSpendDay.updateMany({ where: { platform, day, leaseToken: token }, data: {
        amount: Math.round(amount * 100) / 100, currency: "VND",
        impressions: BigInt(Math.round(report.totals.impressions)), clicks: BigInt(Math.round(report.totals.clicks)),
        campaigns: [...grouped.values()].map(c => ({ ...c, amount: Math.round(c.amount * 100) / 100 })),
        fetchedAt: new Date(), error: null, leaseUntil: null, leaseToken: null,
      } });
    } catch (error) {
      const reason = error instanceof Error && ["currency_or_spend_unavailable", "incomplete_report"].includes(error.message) ? error.message : "provider_unavailable";
      await this.prisma.adsSpendDay.updateMany({ where: { platform, day, leaseToken: token }, data: { error: reason, leaseUntil: null, leaseToken: null } });
    }
  }
}
