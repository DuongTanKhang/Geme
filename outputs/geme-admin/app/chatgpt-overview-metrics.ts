import type { AdsRow } from "./chatgpt-campaign-utils";

export type OverviewMetric = "spend" | "impressions" | "clicks" | "ctr";
export function overviewValue(row: AdsRow, metric: OverviewMetric): number | null {
  const raw = row["ad_account_" + metric] ?? row[metric];
  if (raw == null || raw === "" || typeof raw === "boolean") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function overviewTotal(rows: AdsRow[], metric: OverviewMetric): number | null {
  if (!rows.length) return null;
  if (metric === "ctr") {
    const clicks = overviewTotal(rows, "clicks");
    const impressions = overviewTotal(rows, "impressions");
    return clicks === null || impressions === null || impressions === 0 ? null : clicks / impressions;
  }
  const values = rows.map((row) => overviewValue(row, metric));
  return values.some((value) => value === null) ? null : values.reduce<number>((sum, value) => sum + (value ?? 0), 0);
}
