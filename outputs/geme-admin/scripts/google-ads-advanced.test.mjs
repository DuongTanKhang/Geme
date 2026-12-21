import test from "node:test";
import assert from "node:assert/strict";
import { ADVANCED_REPORTS, advancedReportQuery } from "../app/google-ads-advanced-reports.ts";
import { googleVisualCampaign } from "../app/google-ads-visual-campaign.ts";
import { googleGoalUpdate, googleProductUnit, googleSharedBudget, googleSharedKeywords, googleExperimentDraft, googleExperimentArms, operationResource } from "../app/google-ads-operations.ts";

const customer = "6122849388";
test("report queries use allowlisted dimensions and validated dates", () => {
  for (const type of Object.keys(ADVANCED_REPORTS)) assert.match(advancedReportQuery(type, { since: "2026-11-01", until: "2026-11-30" }), /WHERE segments.date BETWEEN/);
  assert.throws(() => advancedReportQuery("daily", { since: "2026-11-01' OR TRUE", until: "2026-11-30" }));
});
test("visual campaigns are paused and use account-owned assets", () => {
  const asset = id => `customers/${customer}/assets/${id}`;
  const draft = { business: "GEME", landscape: asset(1), square: asset(2), logo: asset(3), longHeadline: "Trang sức GEME" };
  const common = { name: "GEME", budget: 100000, group: "Nhóm", url: "https://geme.vn", headlines: ["GEME"], descriptions: ["Trang sức bạc"], declaration: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING", location: "geoTargetConstants/2704" };
  for (const type of ["DISPLAY", "DEMAND_GEN"]) {
    const body = googleVisualCampaign(customer, type, draft, common);
    assert.equal(body.mutateOperations[1].campaignOperation.create.status, "PAUSED");
    assert.ok(body.mutateOperations.at(-1).adGroupAdOperation.create.ad);
  }
  assert.throws(() => googleVisualCampaign(customer, "DISPLAY", { ...draft, logo: "customers/1234567890/assets/1" }, common));
  assert.throws(() => googleVisualCampaign(customer, "DISPLAY", draft, { ...common, url: "http://geme.vn" }));
  const upload = { ...draft, landscape: "data:image/png;base64,YWJj" };
  assert.deepEqual(googleVisualCampaign(customer, "DISPLAY", upload, common), googleVisualCampaign(customer, "DISPLAY", upload, common));
  assert.ok(googleVisualCampaign(customer, "DISPLAY", upload, common).mutateOperations[0].assetOperation);
  const video = googleVisualCampaign(customer, "DEMAND_GEN", { ...draft, format: "video", youtubeId: "https://youtu.be/dQw4w9WgXcQ" }, common);
  assert.equal(video.mutateOperations[0].assetOperation.create.youtubeVideoAsset.youtubeVideoId, "dQw4w9WgXcQ");
  assert.deepEqual(video.mutateOperations.at(-1).adGroupAdOperation.create.ad.demandGenVideoResponsiveAd.businessName, { text: "GEME" });
  assert.throws(() => googleVisualCampaign(customer, "DEMAND_GEN", { ...draft, format: "video", youtubeId: "https://evil.example/dQw4w9WgXcQ" }, common));
});
test("management operations reject foreign resources and invalid values", () => {
  assert.throws(() => operationResource(customer, "campaigns", "customers/1234567890/campaigns/1"));
  assert.equal(googleGoalUpdate(customer, `customers/${customer}/campaignConversionGoals/1~PURCHASE~WEBSITE`, true).update.biddable, true);
  assert.throws(() => googleSharedBudget(customer, "Budget", -1));
  assert.equal(googleSharedKeywords(customer, "Danh sách", ["a", "a"]).mutateOperations.length, 2);
  assert.throws(() => googleProductUnit(customer, "pmax", "bad", "bad", "SKU", true));
  const draft = googleExperimentDraft(customer, "A/B", "SEARCH_CUSTOM", "2027-01-01", "2027-02-01");
  assert.equal(draft.mutateOperations[0].experimentOperation.create.status, "SETUP");
  const arms = googleExperimentArms(customer, `customers/${customer}/experiments/1`, `customers/${customer}/campaigns/2`, 40);
  assert.equal(arms.mutateOperations[0].experimentArmOperation.create.trafficSplit, 60);
  assert.throws(() => googleExperimentDraft(customer, "A/B", "SEARCH_CUSTOM", "2027-02-01", "2027-01-01"));
});
