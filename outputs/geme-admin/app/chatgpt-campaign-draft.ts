import type { AdsRow } from "./chatgpt-campaign-utils";

export type AdDraft = { key: string; name: string; title: string; body: string; url: string; format: "single" | "multi" | "product"; files: Array<{ id: string; name: string }> };
export type GroupDraft = { key: string; name: string; hints: string; tracking: string; strategy: string; bid: string; multipliers?: Array<{ id: string; value: string }>; ads: AdDraft[] };
export type CampaignDraft = {
  key: string; name: string; mode: "standard" | "product_feed"; objective: "reach" | "clicks" | "conversions";
  budget: string; period: "daily" | "lifetime"; since: string; until: string; countries: string;
  locations: AdsRow[]; excludedLocations: AdsRow[]; platforms: string[]; audiences: string[]; excludedAudiences: string[];
  conversion: string; feed: string; tracking: string; dynamic: boolean; billing?: "click" | "impression"; groups: GroupDraft[];
};
export type DraftProgress = Record<string, string>;
const newKey = () => crypto.randomUUID();
export const newAd = (): AdDraft => ({ key: newKey(), name: "", title: "", body: "", url: "https://geme.vn/", format: "single", files: [] });
export const newGroup = (): GroupDraft => ({ key: newKey(), name: "", hints: "", tracking: "", strategy: "automatic", bid: "", ads: [newAd()] });
export const newCampaign = (): CampaignDraft => ({
  key: newKey(), name: "", mode: "standard", objective: "clicks", budget: "", period: "daily",
  since: "", until: "", countries: "VN", locations: [], excludedLocations: [], platforms: ["web", "ios_app", "android_app"],
  audiences: [], excludedAudiences: [], conversion: "", feed: "", tracking: "utm_source=chatgpt_ads&utm_campaign={campaign_id}",
  dynamic: false, billing: "click", groups: [newGroup()],
});
export function localMidnight(date: string, timezone: string, end = false) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Ngày không hợp lệ.");
  const target = Date.parse(date + (end ? "T23:59:59Z" : "T00:00:00Z"));
  if (!Number.isFinite(target) || new Date(target).toISOString().slice(0, 10) !== date) throw new Error("Ngày không hợp lệ.");
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
  let guess = target;
  for (let i = 0; i < 3; i++) {
    const parts = formatter.formatToParts(new Date(guess));
    const part = (name: string) => parts.find((p) => p.type === name)?.value;
    const represented = Date.parse(part("year") + "-" + part("month") + "-" + part("day") + "T" + part("hour") + ":" + part("minute") + ":" + part("second") + "Z");
    guess += target - represented;
  }
  return Math.floor(guess / 1000);
}
export function validateDraft(draft: CampaignDraft) {
  if (draft.name.trim().length < 3) return "Nhập tên chiến dịch ít nhất 3 ký tự.";
  if (!Number.isFinite(Number(draft.budget)) || Number(draft.budget) < 1 || !Number.isSafeInteger(Math.round(Number(draft.budget) * 1_000_000))) return "Nhập ngân sách hợp lệ, tối thiểu 1 đơn vị tiền tệ.";
  if (draft.since && draft.until && draft.until < draft.since) return "Ngày kết thúc phải từ ngày bắt đầu trở đi.";
  if (draft.objective === "conversions" && !draft.conversion) return "Chọn sự kiện chuyển đổi đang hoạt động.";
  if (draft.mode === "product_feed" && (!draft.feed || draft.locations.length || draft.excludedLocations.length)) return "Chọn nguồn sản phẩm và nhắm theo quốc gia.";
  if (!draft.platforms.length || (!draft.locations.length && !/^[A-Z]{2}(,\s*[A-Z]{2})*$/.test(draft.countries.trim()))) return "Chọn nền tảng và nhập mã quốc gia hợp lệ.";
  if (!draft.groups.length) return "Thêm ít nhất một nhóm quảng cáo.";
  for (const group of draft.groups) {
    if (group.name.trim().length < 3 || !group.ads.length) return "Mỗi nhóm cần tên và ít nhất một quảng cáo.";
    if (["fixed_bid", "target_cpc", "target_cpa"].includes(group.strategy) && (!Number.isFinite(Number(group.bid)) || Number(group.bid) <= 0)) return "Nhập giá thầu lớn hơn 0.";
    if ((draft.objective === "reach" || (draft.objective === "conversions" && draft.billing === "impression")) && group.strategy !== "fixed_bid") return "Nhóm tính phí theo lượt hiển thị cần giá thầu cố định.";
    if (group.strategy === "fixed_bid" && group.multipliers?.some((m) => !m.id || !Number.isFinite(Number(m.value)) || Number(m.value) < 0.1 || Number(m.value) > 10)) return "Hệ số giá thầu đối tượng phải từ 0,1 đến 10.";
    if (draft.mode === "product_feed" && group.ads.length !== 1) return "Mỗi nhóm sản phẩm chỉ dùng một mẫu quảng cáo.";
    for (const ad of group.ads) {
      if (ad.name.trim().length < 3 || ad.title.trim().length < 3 || ad.title.length > 50 || ad.body.length > 100) return "Kiểm tra tên, tiêu đề và mô tả quảng cáo.";
      if (draft.mode !== "product_feed") {
        try { if (new URL(ad.url).protocol !== "https:") return "Đường dẫn quảng cáo phải dùng HTTPS."; } catch { return "Đường dẫn quảng cáo không hợp lệ."; }
        if (ad.format === "single" && ad.files.length !== 1) return "Tải một ảnh cho quảng cáo một hình.";
        if (ad.format === "multi" && (ad.files.length < 4 || ad.files.length > 6 || new Set(ad.files.map((f) => f.id)).size !== ad.files.length)) return "Quảng cáo nhiều hình cần 4–6 ảnh khác nhau.";
      }
    }
  }
  return "";
}
export function campaignPayload(draft: CampaignDraft, timezone: string): AdsRow {
  const locations = draft.locations.length ? { include: draft.locations.map((p) => ({ id: String(p.id) })) } : { countries: draft.countries.toUpperCase().split(",").map((c) => c.trim()) };
  const targeting: AdsRow = {
    locations, platforms: { included: draft.platforms },
    ...(draft.excludedLocations.length ? { excluded_locations: { include: draft.excludedLocations.map((p) => ({ id: String(p.id) })) } } : {}),
    ...(draft.audiences.length ? { custom_audiences: { ids: draft.audiences } } : {}),
    ...(draft.excludedAudiences.length ? { excluded_custom_audiences: { ids: draft.excludedAudiences } } : {}),
  };
  return {
    name: draft.name.trim(), status: "paused", objective: draft.objective,
    bidding_type: draft.objective === "reach" ? "impressions" : draft.objective,
    billing_event_type: draft.objective === "reach" ? "impression" : draft.objective === "conversions" ? draft.billing || "click" : "click",
    budget: { [draft.period === "daily" ? "daily_spend_limit_micros" : "lifetime_spend_limit_micros"]: Math.round(Number(draft.budget) * 1_000_000) },
    targeting, enable_dynamic_creative: draft.dynamic,
    ...(draft.mode === "product_feed" ? { mode: "product_feed", product_feed_id: draft.feed } : {}),
    ...(draft.conversion && draft.objective === "conversions" ? { conversion_event_setting_ids: [draft.conversion] } : {}),
    ...(draft.since ? { start_time: localMidnight(draft.since, timezone) } : {}),
    ...(draft.until ? { end_time: localMidnight(draft.until, timezone, true) } : {}),
    ...(draft.tracking ? { landing_page_configuration: { query_string_template: draft.tracking } } : {}),
  };
}
export function groupPayload(group: GroupDraft, draft: CampaignDraft, campaignId: string): AdsRow {
  const bidding: AdsRow = { billing_event_type: draft.objective === "reach" ? "impression" : draft.objective === "conversions" ? draft.billing || "click" : "click" };
  if (group.strategy === "fixed_bid") { bidding.strategy = "fixed_bid"; bidding.max_bid_micros = Math.round(Number(group.bid) * 1_000_000); }
  else if (group.strategy !== "automatic") {
    bidding.strategy = group.strategy;
    if (group.strategy === "target_cpc" || group.strategy === "target_cpa") bidding.target_micros = Math.round(Number(group.bid) * 1_000_000);
  }
  if (group.strategy === "fixed_bid" && group.multipliers?.length) bidding.custom_audience_bid_multipliers = group.multipliers.map((m) => ({
    custom_audience_id: m.id, bid_multiplier_micros: Math.round(Number(m.value) * 1_000_000),
  }));
  return {
    campaign_id: campaignId, name: group.name.trim(), status: "paused", bidding_config: bidding,
    ...(group.hints ? { context_hints: group.hints.split(/\r?\n/).map((s) => s.trim()).filter(Boolean) } : {}),
    ...(group.tracking ? { landing_page_configuration: { query_string_template: group.tracking } } : {}),
    // Omit product_set to inherit the campaign feed without additional filters.
  };
}
export function adPayload(ad: AdDraft, draft: CampaignDraft, groupId: string): AdsRow {
  const creative = draft.mode === "product_feed"
    ? { type: "product_ad_template", title: ad.title, body: ad.body, price: "{{product.price}}" }
    : { type: "chat_card", title: ad.title, body: ad.body, target_url: ad.url,
      ...(ad.format === "multi" ? { file_ids: ad.files.map((file) => file.id) } : { file_id: ad.files[0]?.id }) };
  return { ad_group_id: groupId, name: ad.name.trim(), status: "paused", creative };
}
