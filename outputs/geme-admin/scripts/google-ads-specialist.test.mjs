import test from "node:test";
import assert from "node:assert/strict";
import { scheduleValue, itemTreeOperations, alertValue, flatItemTree, appendItemOperations } from "../app/google-ads-specialist.ts";
const id="6122849388", owner=`customers/${id}/adGroups/123`, root=`customers/${id}/adGroupCriteria/123~456`;
test("schedules use valid quarter hours and reject reversed intervals",()=>{
  assert.deepEqual(scheduleValue("MONDAY","08:15","24:00"),{dayOfWeek:"MONDAY",startHour:8,startMinute:"FIFTEEN",endHour:24,endMinute:"ZERO"});
  for(const [a,b] of [["08:10","10:00"],["10:00","09:00"],["24:00","24:00"]]) assert.throws(()=>scheduleValue("MONDAY",a,b));
});
test("shopping tree includes an other branch and validates ownership and duplicate SKUs",()=>{
  const ops=itemTreeOperations(id,owner,root,"SHOPPING",[{sku:"A",include:true},{sku:"B",include:false}],false,1000);
  assert.equal(ops.length,5);
  assert.equal(ops[0].adGroupCriterionOperation.remove,root);
  assert.equal(ops[2].adGroupCriterionOperation.create.cpcBidMicros,"1000000000");
  assert.equal(ops.at(-1).adGroupCriterionOperation.create.negative,true);
  assert.throws(()=>itemTreeOperations(id,owner,root,"SHOPPING",[{sku:"A",include:true},{sku:"A",include:true}],true));
  assert.throws(()=>itemTreeOperations(id,owner,root.replace("123~","999~"),"SHOPPING",[{sku:"A",include:true}],true));
});
test("PMax tree and missing CTR",()=>{
  const ops=itemTreeOperations(id,`customers/${id}/assetGroups/123`,`customers/${id}/assetGroupListingGroupFilters/123~456`,"PMAX",[{sku:"A",include:true}],true);
  assert.equal(ops[1].assetGroupListingGroupFilterOperation.create.type,"SUBDIVISION");
  assert.equal(ops.at(-1).assetGroupListingGroupFilterOperation.create.type,"UNIT_INCLUDED");
  assert.equal(alertValue("CTR",[]),null);
  assert.equal(alertValue("CTR",[{metrics:{impressions:100,clicks:5}}]),5);
});
test("only flat item trees accept new siblings",()=>{
  const rows=[
    {adGroupCriterion:{resourceName:root,listingGroup:{type:"SUBDIVISION"}}},
    {adGroupCriterion:{listingGroup:{type:"UNIT",parentAdGroupCriterion:root,path:{dimensions:[{productItemId:{value:"A"}}]}}}},
    {adGroupCriterion:{listingGroup:{type:"UNIT",parentAdGroupCriterion:root,path:{dimensions:[{productItemId:{}}]}}}},
  ];
  assert.deepEqual(flatItemTree(rows,"SHOPPING"),{root,skus:["A"]});
  assert.equal(appendItemOperations(id,owner,root,"SHOPPING",[{sku:"B",include:true}],["A"]).length,1);
  assert.throws(()=>appendItemOperations(id,owner,root,"SHOPPING",[{sku:"A",include:true}],["A"]));
  rows[1].adGroupCriterion.listingGroup.path.dimensions=[{productBrand:{value:"A"}}];
  assert.equal(flatItemTree(rows,"SHOPPING"),null);
});
