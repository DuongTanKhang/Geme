import { spendSources, type SpendPlatform } from "../ads-reporting/ads-spend-sync.service.js";

type Day = { platform: string; day: Date; currency: string | null; amount: unknown; campaigns: unknown; fetchedAt: Date | null; error: string | null };
type Manual = { spentOn: Date; source: string; campaign: string; amount: unknown };
export type CostRow = { source: string; campaign: string; campaignId?: string; amount: number };
const dateKey = (date: Date) => date.toISOString().slice(0, 10);
const sourceKey = (source: string) => {
  const s = source.trim().toLowerCase();
  if (/^(google ads|adwords|googleads)$/.test(s)) return "Google Ads";
  if (s === "google") return "Google";
  if (/^(facebook|facebook ads)$/.test(s)) return "Facebook";
  if (s === "meta" || s === "meta ads") return "Meta";
  if (/^(chatgpt ads|openai ads)$/.test(s)) return "ChatGPT Ads";
  if (/^(chatgpt|openai)$/.test(s)) return "ChatGPT";
  return source.trim();
};

export function mergeAdsSpend(days: Day[], manual: Manual[]) {
  const covered = new Set<string>();
  const rows: CostRow[] = [];
  for (const day of days) {
    const source = spendSources[day.platform as SpendPlatform];
    if (!source || !day.fetchedAt || day.error || day.currency !== "VND" || day.amount == null) continue;
    const total = Number(day.amount);
    if (!Number.isFinite(total) || total < 0) continue;
    covered.add(source + ":" + dateKey(day.day));
    const campaigns = Array.isArray(day.campaigns) ? day.campaigns : [];
    let sum = 0;
    for (const item of campaigns) {
      if (!item || typeof item !== "object") continue;
      const amount = Number(item.amount);
      if (!Number.isFinite(amount) || amount < 0) continue;
      sum += amount;
      rows.push({ source, campaign: String(item.name || item.id || "Chưa gắn chiến dịch"), campaignId: String(item.id || ""), amount });
    }
    if (total > sum + 0.01) rows.push({ source, campaign: "Chưa gắn chiến dịch", amount: total - sum });
  }
  for (const item of manual) {
    const source = sourceKey(item.source);
    const day = dateKey(item.spentOn);
    if (!covered.has(source + ":" + day) && !((source === "Facebook" || source === "Instagram") && covered.has("Meta:" + day))) {
      rows.push({ source, campaign: item.campaign || "Chưa gắn chiến dịch", amount: Number(item.amount) || 0 });
    }
  }
  return rows;
}
