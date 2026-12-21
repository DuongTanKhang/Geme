import test from "node:test";
import assert from "node:assert/strict";
import { merchantChannelWarnings, merchantDestinationStatus, merchantIssueSummary, merchantProductState } from "../app/merchant-issue-guidance.ts";

test("approved Vietnam status remains approved when Google omits issues", () => {
  const status = { destinationStatuses: [{ reportingContext: "SHOPPING_ADS", approvedCountries: ["VN"] }] };
  assert.equal(merchantDestinationStatus(status)[0].state, "Đã được duyệt");
  assert.equal(merchantIssueSummary(status), "Google không trả lỗi chi tiết");
});
test("overall status respects reports, archive and explicit destination status", () => {
  assert.equal(merchantProductState({ gemeReportingStatus: "ELIGIBLE", productStatus: {} }).label, "Đủ điều kiện hiển thị");
  assert.equal(merchantProductState({ archived: true, gemeReportingStatus: "PENDING" }).label, "Đã lưu trữ");
  assert.equal(merchantProductState({ productStatus: { destinationStatuses: [{ approvedCountries: ["VN"] }, { pendingCountries: ["VN"] }] } }).tone, "ok");
  assert.equal(merchantProductState({ productStatus: { destinationStatuses: [{ approvedCountries: ["VN"] }, { disapprovedCountries: ["VN"] }] } }).tone, "warning");
  assert.equal(merchantProductState({}).tone, "neutral");
});
test("a product eligible for Shopping still exposes rejected channels", () => {
  const status = { destinationStatuses: [
    { reportingContext: "SHOPPING_ADS", approvedCountries: ["VN"] },
    { reportingContext: "DEMAND_GEN_ADS_DISCOVER_SURFACE", disapprovedCountries: ["VN"] },
  ] };
  assert.equal(merchantProductState({ gemeReportingStatus: "ELIGIBLE", productStatus: status }).tone, "ok");
  assert.deepEqual(merchantChannelWarnings(status), [{ name: "Demand Gen Discover", state: "Bị từ chối" }]);
});
test("pending, rejected and archived information is not inferred from missing issues", () => {
  assert.equal(merchantDestinationStatus({ destinationStatuses: [{ reportingContext: "SHOPPING_ADS", pendingCountries: ["VN"] }] })[0].state, "Đang xét duyệt");
  assert.equal(merchantDestinationStatus({ destinationStatuses: [{ reportingContext: "SHOPPING_ADS", disapprovedCountries: ["VN"] }] })[0].state, "Bị từ chối");
  assert.equal(merchantIssueSummary({ itemLevelIssues: [{ code: "example" }] }), "1 vấn đề");
  assert.equal(merchantIssueSummary({ itemLevelIssues: [] }), "Không có lỗi được Google trả về");
});
