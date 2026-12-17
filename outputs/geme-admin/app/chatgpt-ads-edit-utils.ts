import type { AdsRow } from "./chatgpt-campaign-utils";
import { localMidnight } from "./chatgpt-campaign-draft.ts";

export function editExtras(form: FormData, row: AdsRow, timezone: string): AdsRow {
  const get = (key: string) => String(form.get(key) || "").trim();
  const result: AdsRow = {};
  if (form.has("edit_tracking") && get("edit_tracking") !== String(row.landing_page_configuration?.query_string_template || "")) {
    result.landing_page_configuration = get("edit_tracking") ? { query_string_template: get("edit_tracking") } : null;
  }
  if (form.has("edit_description") && get("edit_description") !== String(row.description || "")) result.description = get("edit_description") || null;
  if (form.has("edit_dynamic")) result.enable_dynamic_creative = get("edit_dynamic") === "true";
  if (form.has("edit_start")) {
    const start = get("edit_start"); const end = get("edit_end");
    if (start && end && start > end) throw new Error("Ngày kết thúc phải sau ngày bắt đầu.");
    if (start) result.start_time = localMidnight(start, timezone);
    result.end_time = end ? localMidnight(end, timezone, true) : null;
  }
  const targeting: AdsRow = {};
  if (form.has("edit_countries")) {
    const codes = (s: string) => s.split(",").map((v) => v.trim().toUpperCase()).filter(Boolean);
    const countries = codes(get("edit_countries")); const excluded = codes(get("edit_excluded_countries"));
    if (!countries.length || [...countries, ...excluded].some((c) => !/^[A-Z]{2}$/.test(c))) throw new Error("Nhập mã quốc gia gồm hai chữ cái.");
    targeting.locations = { countries }; targeting.excluded_locations = excluded.length ? { countries: excluded } : null;
  }
  if (form.has("edit_platform_enabled")) {
    const included = form.getAll("edit_platforms").map(String);
    if (!included.length) throw new Error("Chọn ít nhất một nền tảng hiển thị.");
    targeting.platforms = { included };
  }
  if (form.has("edit_audiences")) {
    const ids = (s: string) => s.split(",").map((v) => v.trim()).filter(Boolean);
    const included = ids(get("edit_audiences")); const excluded = ids(get("edit_excluded_audiences"));
    if (included.some((id) => excluded.includes(id))) throw new Error("Một nhóm không thể vừa bao gồm vừa loại trừ.");
    targeting.custom_audiences = { ids: included };
    targeting.excluded_custom_audiences = { ids: excluded };
  }
  if (Object.keys(targeting).length) {
    const previous: AdsRow = {};
    for (const key of ["locations", "excluded_locations", "platforms", "custom_audiences", "excluded_custom_audiences"]) {
      if (row.targeting?.[key] != null) previous[key] = row.targeting[key];
    }
    result.targeting = { ...previous, ...targeting };
  }
  if (form.has("edit_bid_strategy")) {
    const strategy = get("edit_bid_strategy"); const amount = Number(get("edit_bid_amount"));
    const bidding: AdsRow = { billing_event_type: get("edit_billing"), strategy };
    if (["fixed_bid", "target_cpc", "target_cpa"].includes(strategy)) {
      if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 1_000_000))) throw new Error("Nhập giá thầu lớn hơn 0.");
      bidding[strategy === "fixed_bid" ? "max_bid_micros" : "target_micros"] = Math.round(amount * 1_000_000);
    }
    if (row.bidding_config?.custom_audience_bid_multipliers?.length) {
      bidding.custom_audience_bid_multipliers = strategy === "fixed_bid" ? row.bidding_config.custom_audience_bid_multipliers : [];
    }
    result.bidding_config = bidding;
  }
  return result;
}
