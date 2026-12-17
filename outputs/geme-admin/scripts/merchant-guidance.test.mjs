import test from "node:test";
import assert from "node:assert/strict";
import { merchantDestinationStatus, merchantIssueGuidance } from "../app/merchant-issue-guidance.ts";
test("Google destination status is country-specific", () => {
  const result=merchantDestinationStatus({destinationStatuses:[
    {reportingContext:"SHOPPING_ADS",approvedCountries:["US"],disapprovedCountries:["VN"]},
    {reportingContext:"FREE_LISTINGS",pendingCountries:["VN"]}
  ]});
  assert.deepEqual(result.map(x=>x.state),["Bị từ chối","Đang xét duyệt"]);
  assert.deepEqual(merchantDestinationStatus({}),[]);
});
test("issue guidance identifies relevant fields and preserves unknown severity", () => {
  assert.match(merchantIssueGuidance({attribute:"image_link",severity:"DISAPPROVED"}).guidance,/ảnh/);
  assert.equal(merchantIssueGuidance({severity:"UNKNOWN"}).severity,"Chưa xác định mức ảnh hưởng");
});
