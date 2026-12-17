export type CampaignLevel = "campaigns" | "groups" | "ads";
export type AdsRow = Record<string, any>;
export type DateRange = { since: string; until: string };

export const levelName = (level: CampaignLevel) => level === "campaigns" ? "campaign" : level === "groups" ? "ad_group" : "ad";
export const levelId = (level: CampaignLevel) => level === "campaigns" ? "campaign_id" : level === "groups" ? "ad_group_id" : "ad_id";

export function accountDate(date: Date, timezone: string) {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  } catch {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  }
  const part = (name: string) => parts.find((item) => item.type === name)?.value || "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

export function recentRange(days: number, timezone: string, now = new Date()): DateRange {
  const until = accountDate(now, timezone);
  const start = new Date(until + "T12:00:00Z");
  start.setUTCDate(start.getUTCDate() - Math.max(0, days - 1));
  return { since: start.toISOString().slice(0, 10), until };
}

export function validRange(range: DateRange, timezone: string, now = new Date()) {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(range.since) || !datePattern.test(range.until)) return false;
  const start = new Date(range.since + "T00:00:00Z");
  const end = new Date(range.until + "T00:00:00Z");
  return Number.isFinite(start.getTime()) && Number.isFinite(end.getTime()) &&
    start.toISOString().slice(0, 10) === range.since && end.toISOString().slice(0, 10) === range.until &&
    start <= end && (end.getTime() - start.getTime()) / 86400000 < 365 && range.until <= accountDate(now, timezone);
}

export type Attribution = { click: number; view: number; basis: "ad_event_time" | "conversion_time" };
export function insightsQuery(level: CampaignLevel, range: DateRange, timezone: string, attribution?: Attribution) {
  const name = levelName(level);
  return {
    aggregation_level: name,
    time_granularity: "none",
    reporting_timezone: "account",
    "time_ranges[]": [JSON.stringify({ type: "date_range", ...range, timezone })],
    // The default projection includes delivery and conversion metrics for this level.
    "includes[]": ["zero_impression_items"],
    limit: 500,
    ...(attribution ? { attribution_window_days: attribution.click, view_through_attribution_window_days: attribution.view, attribution_time_basis: attribution.basis } : {}),
  };
}

export function pageCursor(page: AdsRow) {
  return page.has_more === true && typeof page.last_id === "string" && page.last_id ? page.last_id : null;
}

export async function readAdsPages(
  fetchPage: (query: AdsRow) => Promise<unknown>,
  query: AdsRow,
): Promise<AdsRow[]> {
  const rows: AdsRow[] = [];
  const cursors = new Set<string>();
  let after: string | null = null;
  for (let pageNumber = 0; pageNumber < 100; pageNumber++) {
    const raw = await fetchPage({ ...query, ...(after ? { after } : {}) });
    const page = raw && typeof raw === "object" ? raw as AdsRow : {};
    if (Array.isArray(raw)) return raw as AdsRow[];
    const data = Array.isArray(page.data) ? page.data : [];
    rows.push(...data.filter((item: unknown) => item && typeof item === "object"));
    if (page.has_more !== true) return rows;
    after = pageCursor(page);
    if (!after || cursors.has(after)) throw new Error("OpenAI chưa trả con trỏ trang tiếp theo. Dữ liệu có thể chưa đầy đủ.");
    cursors.add(after);
  }
  throw new Error("Danh sách vượt giới hạn 100 trang. Vui lòng thu hẹp phạm vi.");
}

export function metricFor(row: AdsRow, level: CampaignLevel, key: string): number | null {
  const raw = row[levelName(level) + "_" + key] ?? row[key];
  if (raw == null || raw === "" || typeof raw === "boolean") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function insightId(row: AdsRow, level: CampaignLevel) {
  return String(row[levelId(level)] || row[levelName(level)]?.id || row.entity_id || "");
}

export function normalizeSearch(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase().trim();
}

export function csvCell(value: unknown) {
  const string = value == null ? "" : String(value);
  // Prevent spreadsheet programs from interpreting user-controlled names as formulas.
  const safe = /^[\s]*[=+\-@\t\r]/.test(string) ? "'" + string : string;
  return '"' + safe.replace(/"/g, '""') + '"';
}
