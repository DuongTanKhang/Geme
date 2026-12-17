import assert from "node:assert/strict";
import test from "node:test";
import { accountDate, csvCell, insightId, insightsQuery, metricFor, normalizeSearch, readAdsPages, recentRange, validRange } from "../app/chatgpt-campaign-utils.ts";
import { adPayload, campaignPayload, groupPayload, localMidnight, newCampaign, validateDraft } from "../app/chatgpt-campaign-draft.ts";
import { bulkCreateOperations, bulkExample, parseBulkCsv } from "../app/chatgpt-bulk-import.ts";
import { editExtras } from "../app/chatgpt-ads-edit-utils.ts";
import { contentSecurityPolicy } from "../lib/csp.ts";

test("dates follow the account timezone and reject invalid ranges", () => {
  const now = new Date("2026-12-15T18:00:00Z");
  assert.equal(accountDate(now, "Asia/Ho_Chi_Minh"), "2026-12-16");
  assert.deepEqual(recentRange(7, "Asia/Ho_Chi_Minh", now), { since: "2026-12-10", until: "2026-12-16" });
  assert.equal(validRange({ since: "2026-02-30", until: "2026-03-01" }, "UTC", now), false);
  assert.equal(validRange({ since: "2026-12-16", until: "2026-12-17" }, "Asia/Ho_Chi_Minh", now), false);
  assert.equal(validRange({ since: "2026-01-01", until: "2026-12-15" }, "UTC", now), true);
  assert.equal(validRange({ since: "2025-01-01", until: "2026-01-01" }, "UTC", now), false);
  assert.equal(localMidnight("2026-12-16", "Asia/Ho_Chi_Minh"), Date.parse("2026-12-15T17:00:00Z") / 1000);
  assert.throws(() => localMidnight("2026-02-30", "UTC"));
});

test("pagination follows cursors and rejects incomplete or repeating results", async () => {
  const calls = [];
  const rows = await readAdsPages(async (query) => {
    calls.push(query);
    return query.after ? { data: [{ id: "2" }], has_more: false } : { data: [{ id: "1" }], has_more: true, last_id: "1" };
  }, { limit: 1 });
  assert.deepEqual(rows.map((row) => row.id), ["1", "2"]);
  assert.deepEqual(calls, [{ limit: 1 }, { limit: 1, after: "1" }]);
  await assert.rejects(() => readAdsPages(async () => ({ data: [], has_more: true }), {}), /con trỏ/);
  await assert.rejects(() => readAdsPages(async () => ({ data: [], has_more: true, last_id: "same" }), {}), /con trỏ/);
});

test("insights, search and CSV use real response fields safely", () => {
  assert.equal(insightId({ ad_group_id: "grp_1" }, "groups"), "grp_1");
  assert.equal(metricFor({ campaign_spend: 123.45 }, "campaigns", "spend"), 123.45);
  assert.equal(metricFor({ clicks: 0 }, "ads", "clicks"), 0);
  assert.equal(metricFor({}, "ads", "clicks"), null);
  assert.equal(insightsQuery("groups", { since: "2026-12-01", until: "2026-12-07" }, "UTC").aggregation_level, "ad_group");
  assert.equal(insightsQuery("ads", { since: "2026-12-01", until: "2026-12-07" }, "UTC", { click: 7, view: 0, basis: "conversion_time" }).view_through_attribution_window_days, 0);
  assert.equal(normalizeSearch("  Đá Ngọc Bích "), "da ngoc bich");
  assert.equal(csvCell('=HYPERLINK("x")'), "\"'=HYPERLINK(\"\"x\"\")\"");
});

test("bulk CSV validates dependencies and creates only paused resources", () => {
  const rows = parseBulkCsv("\ufeff" + bulkExample);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].hints, "trang suc bac;nhan bac");
  const operations = bulkCreateOperations(rows, "test");
  assert.equal(operations.length, 3);
  assert.ok(operations.every((op) => op.input.status === "paused"));
  assert.equal(operations[1].input.campaign_idempotency_key, operations[0].idempotency_key);
  assert.equal(operations[2].input.ad_group_idempotency_key, operations[1].idempotency_key);
  assert.throws(() => parseBulkCsv(bulkExample + '"'), /ngoặc kép/);
  assert.throws(() => bulkCreateOperations([{ ...rows[0], target_url: "http://geme.vn" }], "test"), /HTTPS/);
  assert.throws(() => bulkCreateOperations([{ ...rows[0], budget: "-5" }], "test"), /ngân sách/);
});

test("draft creates paused resources and validates creative and budget", () => {
  const draft = newCampaign();
  assert.ok(validateDraft(draft));
  draft.name = "Trang sức GEME"; draft.budget = "100"; draft.groups[0].name = "Nhóm bạc";
  const ad = draft.groups[0].ads[0];
  ad.name = "Mẫu bạc"; ad.title = "Trang sức bạc"; ad.body = "Khám phá GEME"; ad.files = [{ id: "file_1", name: "image.png" }];
  assert.equal(validateDraft(draft), "");
  assert.equal(campaignPayload(draft, "Asia/Ho_Chi_Minh").status, "paused");
  assert.equal(campaignPayload(draft, "Asia/Ho_Chi_Minh").budget.daily_spend_limit_micros, 100_000_000);
  assert.equal(groupPayload(draft.groups[0], draft, "cmp_1").campaign_id, "cmp_1");
  assert.equal(adPayload(ad, draft, "grp_1").creative.file_id, "file_1");
  ad.format = "multi";
  assert.ok(validateDraft(draft));
  ad.files = [1, 2, 3, 4].map((id) => ({ id: "file_" + id, name: String(id) }));
  assert.equal(validateDraft(draft), "");
  assert.deepEqual(adPayload(ad, draft, "grp_1").creative.file_ids, ["file_1", "file_2", "file_3", "file_4"]);
  draft.objective = "conversions";
  assert.ok(validateDraft(draft));
  draft.conversion = "ces_1"; draft.mode = "product_feed"; draft.feed = "pf_1";
  assert.equal(validateDraft(draft), "");
  assert.equal(campaignPayload(draft, "UTC").product_feed_id, "pf_1");
  assert.equal(adPayload(ad, draft, "grp_1").creative.type, "product_ad_template");
});

test("impression and optimized bids use the correct bidding fields", () => {
  const draft = newCampaign();
  draft.name = "GEME reach"; draft.budget = "100";
  const group = draft.groups[0]; group.name = "GEME group";
  const ad = group.ads[0]; ad.name = "GEME ad"; ad.title = "GEME ad"; ad.files = [{ id: "file_1", name: "image" }];
  draft.objective = "reach";
  assert.match(validateDraft(draft), /hiển thị/);
  group.strategy = "fixed_bid"; group.bid = "2"; group.multipliers = [{ id: "aud_1", value: "1.5" }];
  assert.equal(validateDraft(draft), "");
  assert.equal(groupPayload(group, draft, "cmp_1").bidding_config.billing_event_type, "impression");
  assert.equal(groupPayload(group, draft, "cmp_1").bidding_config.custom_audience_bid_multipliers[0].bid_multiplier_micros, 1_500_000);
  draft.objective = "clicks"; group.strategy = "maximize_clicks";
  assert.equal(validateDraft(draft), "");
  assert.equal(groupPayload(group, draft, "cmp_1").bidding_config.target_micros, undefined);
});

test("editing bids clears incompatible multipliers and preserves other targeting", () => {
  const form = new FormData();
  form.set("edit_bid_strategy", "maximize_clicks"); form.set("edit_billing", "click");
  const result = editExtras(form, { bidding_config: { custom_audience_bid_multipliers: [{ custom_audience_id: "aud_1", bid_multiplier_micros: 1000000 }] } }, "UTC");
  assert.deepEqual(result.bidding_config.custom_audience_bid_multipliers, []);
  const targeting = new FormData();
  targeting.set("edit_countries", "VN"); targeting.set("edit_excluded_countries", "");
  const updated = editExtras(targeting, { targeting: { platforms: { included: ["web"] } } }, "UTC");
  assert.deepEqual(updated.targeting.platforms, { included: ["web"] });
  assert.deepEqual(updated.targeting.locations, { countries: ["VN"] });
});

test("admin permits only the trusted OpenAI preview frame origin", () => {
  const policy = contentSecurityPolicy("abcdefghijklmnopqrstuv", { NODE_ENV: "production" });
  const frame = policy.split("; ").find((directive) => directive.startsWith("frame-src "));
  assert.ok(frame.includes("https://ads.openai.com"));
  assert.ok(!frame.includes("*"));
});
