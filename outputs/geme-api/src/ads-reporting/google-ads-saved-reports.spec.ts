import test from "node:test";
import assert from "node:assert/strict";
import { reportQuery, reportTotals } from "./google-ads-saved-reports.service.js";
test("saved reports allow only predefined queries",()=>{
  for(const type of ["campaign","daily","channel","landing"]) assert.match(reportQuery(type),/LAST_7_DAYS/);
  assert.throws(()=>reportQuery("campaign; DELETE"));
});
test("thresholds distinguish missing CTR from zero and aggregate micros",()=>{
  assert.equal(reportTotals([],"CTR",0).triggered,null);
  const r=reportTotals([{metrics:{impressions:100,clicks:5,costMicros:"2500000",conversions:2}}],"COST",2);
  assert.equal(r.cost,2.5); assert.equal(r.ctr,5); assert.equal(r.triggered,true);
  assert.equal(reportTotals([{metrics:{impressions:100,clicks:0}}],"CTR",1).ctr,0);
});
