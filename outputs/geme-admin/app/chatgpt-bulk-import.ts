import type { AdsRow } from "./chatgpt-campaign-utils";

export const bulkHeaders = ["campaign", "group", "ad_title", "ad_body", "target_url", "image_url", "budget", "budget_type", "billing", "countries", "hints"] as const;
export const bulkExample = bulkHeaders.join(",") + "\r\n" +
  'Trang suc bac,Nhom trang suc,Trang suc bac GEME,Kham pha trang suc,https://geme.vn/san-pham,https://geme.vn/logo.png,100,daily,click,VN,"trang suc bac;nhan bac"';

export function parseBulkCsv(source: string): Array<Record<string, string>> {
  const rows: string[][] = []; let row: string[] = []; let field = ""; let quoted = false;
  const input = source.replace(/^\uFEFF/, "");
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') {
      if (quoted && input[i + 1] === '"') { field += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && c === ",") { row.push(field.trim()); field = ""; }
    else if (!quoted && (c === "\n" || c === "\r")) {
      if (c === "\r" && input[i + 1] === "\n") i++;
      row.push(field.trim()); if (row.some(Boolean)) rows.push(row); row = []; field = "";
    } else field += c;
  }
  if (quoted) throw new Error("Tệp CSV có dấu ngoặc kép chưa đóng.");
  row.push(field.trim()); if (row.some(Boolean)) rows.push(row);
  const headers = rows.shift() || [];
  if (new Set(headers).size !== headers.length || bulkHeaders.some((h) => !headers.includes(h))) throw new Error("Tệp cần đủ các cột theo mẫu CSV.");
  if (!rows.length || rows.length > 333) throw new Error("Mỗi tệp cần từ 1 đến 333 dòng quảng cáo.");
  return rows.map((values, index) => {
    if (values.length !== headers.length) throw new Error("Số cột không khớp ở dòng " + (index + 2) + ".");
    return Object.fromEntries(headers.map((h, i) => [h, values[i] || ""]));
  });
}

export function bulkCreateOperations(rows: Array<Record<string, string>>, prefix: string): AdsRow[] {
  return rows.flatMap((r, index) => {
    const fail = (message: string): never => { throw new Error("Dòng " + (index + 2) + ": " + message); };
    if (r.campaign.length < 3 || r.group.length < 3 || r.ad_title.length < 3 || r.ad_title.length > 50 || r.ad_body.length > 100) fail("kiểm tra tên và nội dung quảng cáo.");
    for (const value of [r.target_url, r.image_url]) {
      try { if (new URL(value).protocol !== "https:") fail("đường dẫn phải dùng HTTPS."); }
      catch { fail("đường dẫn HTTPS không hợp lệ."); }
    }
    const budget = Number(r.budget);
    if (!Number.isFinite(budget) || budget < 1 || !Number.isSafeInteger(Math.round(budget * 1_000_000))) fail("ngân sách phải từ 1 đơn vị tiền tệ.");
    if (!["daily", "lifetime"].includes(r.budget_type) || !["click", "impression"].includes(r.billing)) fail("loại ngân sách hoặc cách tính phí chưa hợp lệ.");
    const countries = r.countries.split(";").map((c) => c.trim().toUpperCase()).filter(Boolean);
    if (!countries.length || countries.some((c) => !/^[A-Z]{2}$/.test(c))) fail("nhập mã quốc gia gồm hai chữ cái, cách nhau bằng dấu chấm phẩy.");
    const c = prefix + "-c-" + index; const g = prefix + "-g-" + index; const a = prefix + "-a-" + index;
    return [
      { operation_id: "campaign-" + index, type: "campaign.create", idempotency_key: c, input: { name: r.campaign, max_budget_micros: Math.round(budget * 1_000_000), budget_type: r.budget_type, billing_event_type: r.billing, target_countries: countries, status: "paused" } },
      { operation_id: "group-" + index, type: "ad_group.create", idempotency_key: g, input: { campaign_idempotency_key: c, name: r.group, context_hints: r.hints.split(";").map((s) => s.trim()).filter(Boolean), status: "paused" } },
      { operation_id: "ad-" + index, type: "ad.create", idempotency_key: a, input: { campaign_idempotency_key: c, ad_group_idempotency_key: g, title: r.ad_title, body: r.ad_body, target_url: r.target_url, source_image_url: r.image_url, status: "paused" } },
    ];
  });
}
