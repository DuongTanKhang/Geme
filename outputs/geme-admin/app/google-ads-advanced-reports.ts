import { validGoogleRange } from "./google-ads-manager-utils.ts";

export const ADVANCED_REPORTS = {
  daily: { label: "Theo ngày", resource: "campaign", dimensions: ["segments.date", "campaign.name"] },
  hourly: { label: "Theo giờ", resource: "campaign", dimensions: ["segments.date", "segments.hour", "campaign.name"] },
  channel: { label: "Theo kênh", resource: "campaign", dimensions: ["segments.ad_network_type", "campaign.name"] },
  landing: { label: "Trang đích", resource: "landing_page_view", dimensions: ["landing_page_view.unexpanded_final_url", "campaign.name"] },
} as const;
export type AdvancedReport = keyof typeof ADVANCED_REPORTS;
export function advancedReportQuery(type: AdvancedReport, range: { since: string; until: string }) {
  if (!(type in ADVANCED_REPORTS) || !validGoogleRange(range)) throw new Error("Khoảng ngày báo cáo không hợp lệ.");
  const report = ADVANCED_REPORTS[type];
  return `SELECT ${[...report.dimensions, "metrics.impressions", "metrics.clicks", "metrics.cost_micros", "metrics.conversions", "metrics.conversions_value"].join(", ")} FROM ${report.resource} WHERE segments.date BETWEEN '${range.since}' AND '${range.until}' LIMIT 50000`;
}
export const REPORT_LABELS: Record<string, string> = {
  "segments.date": "Ngày", "segments.hour": "Giờ", "segments.ad_network_type": "Kênh",
  "campaign.name": "Chiến dịch", "landing_page_view.unexpanded_final_url": "Trang đích",
};
