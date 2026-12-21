export const DAYS = ["MONDAY","TUESDAY","WEDNESDAY","THURSDAY","FRIDAY","SATURDAY","SUNDAY"] as const;
export const DAY_LABELS = ["Thứ hai","Thứ ba","Thứ tư","Thứ năm","Thứ sáu","Thứ bảy","Chủ nhật"];
export const MINUTES: Record<number,string> = {0:"ZERO",15:"FIFTEEN",30:"THIRTY",45:"FORTY_FIVE"};
export function scheduleValue(day: string, start: string, end: string) {
  const parse = (s: string, allow24: boolean) => {
    if (!/^\d\d:\d\d$/.test(s)) throw new Error("Nhập giờ theo định dạng HH:mm.");
    const [h,m] = s.split(":").map(Number);
    if (h > 23 && !(allow24 && h === 24 && m === 0) || !(m in MINUTES)) throw new Error("Giờ phải theo các mốc 15 phút.");
    return h*60+m;
  };
  const a=parse(start,false), b=parse(end,true);
  if (!DAYS.includes(day as typeof DAYS[number]) || a >= b) throw new Error("Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.");
  return {dayOfWeek:day,startHour:Math.floor(a/60),startMinute:MINUTES[a%60],endHour:Math.floor(b/60),endMinute:MINUTES[b%60]};
}
export function itemTreeOperations(customer: string, owner: string, root: string, kind: "SHOPPING"|"PMAX", items: Array<{sku:string; include:boolean}>, other: boolean, bid?:number) {
  if (!/^\d{10}$/.test(customer)) throw new Error("Tài khoản không hợp lệ.");
  const ownerPattern = kind === "SHOPPING" ? new RegExp('^customers/'+customer+'/adGroups/\\d+$') : new RegExp('^customers/'+customer+'/assetGroups/\\d+$');
  const rootPattern = kind === "SHOPPING" ? new RegExp('^customers/'+customer+'/adGroupCriteria/\\d+~\\d+$') : new RegExp('^customers/'+customer+'/assetGroupListingGroupFilters/\\d+~\\d+$');
  if (!ownerPattern.test(owner) || !rootPattern.test(root)) throw new Error("Nhóm sản phẩm không hợp lệ.");
  const ownerId=owner.split("/").at(-1)!;
  if (root.split("/").at(-1)!.split("~")[0] !== ownerId) throw new Error("Nhóm gốc không thuộc nhóm đã chọn.");
  const clean=items.map(x=>({...x,sku:x.sku.trim()}));
  if (!clean.length || clean.length>100 || clean.some(x=>!x.sku || x.sku.length>100) || new Set(clean.map(x=>x.sku)).size!==clean.length) throw new Error("Nhập từ 1 đến 100 mã sản phẩm khác nhau.");
  if (bid!==undefined && (!Number.isFinite(bid) || bid<=0 || !Number.isSafeInteger(Math.round(bid*1e6)))) throw new Error("Giá thầu không hợp lệ.");
  const temp=kind==="SHOPPING" ? `customers/${customer}/adGroupCriteria/${ownerId}~-1` : `customers/${customer}/assetGroupListingGroupFilters/${ownerId}~-1`;
  if (kind==="SHOPPING") return [
    {adGroupCriterionOperation:{remove:root}},
    {adGroupCriterionOperation:{create:{resourceName:temp,adGroup:owner,status:"ENABLED",listingGroup:{type:"SUBDIVISION"}}}},
    ...[...clean.map(x=>({value:x.sku,include:x.include})),{value:"",include:other}].map(x=>({adGroupCriterionOperation:{create:{adGroup:owner,status:"ENABLED",negative:!x.include,...(x.include&&bid!==undefined?{cpcBidMicros:String(Math.round(bid*1e6))}:{}),listingGroup:{type:"UNIT",parentAdGroupCriterion:temp,caseValue:{productItemId:x.value?{value:x.value}:{}}}}}}))
  ];
  return [
    {assetGroupListingGroupFilterOperation:{remove:root}},
    {assetGroupListingGroupFilterOperation:{create:{resourceName:temp,assetGroup:owner,type:"SUBDIVISION",listingSource:"SHOPPING"}}},
    ...[...clean.map(x=>({value:x.sku,include:x.include})),{value:"",include:other}].map(x=>({assetGroupListingGroupFilterOperation:{create:{assetGroup:owner,type:x.include?"UNIT_INCLUDED":"UNIT_EXCLUDED",listingSource:"SHOPPING",parentListingGroupFilter:temp,caseValue:{productItemId:x.value?{value:x.value}:{}}}}}))
  ];
}
export function alertValue(metric: string, rows: Array<{metrics?:Record<string,unknown>}>): number|null {
  const sum=(key:string)=>rows.reduce((n,r)=>n+Number(r.metrics?.[key]||0),0);
  if(metric==="CTR") return sum("impressions") ? sum("clicks")/sum("impressions")*100 : null;
  if(metric==="COST") return sum("costMicros")/1e6;
  if(metric==="CLICKS") return sum("clicks");
  if(metric==="CONVERSIONS") return sum("conversions");
  return null;
}

// Only add siblings when every existing child is a direct item-ID leaf.
export function flatItemTree(rows: any[], kind: "SHOPPING"|"PMAX") {
  const nodes=rows.map(r=>kind==="SHOPPING"?r.adGroupCriterion:r.assetGroupListingGroupFilter).filter(Boolean);
  const parent=(n:any)=>kind==="SHOPPING"?n.listingGroup?.parentAdGroupCriterion:n.parentListingGroupFilter;
  const roots=nodes.filter(n=>!parent(n));
  if(roots.length!==1 || (kind==="SHOPPING"?roots[0].listingGroup?.type:roots[0].type)!=="SUBDIVISION") return null;
  const root=roots[0].resourceName;
  const children=nodes.filter(n=>parent(n)===root);
  if(children.length!==nodes.length-1 || !children.length) return null;
  const skus:string[]=[];
  let other=0;
  for(const n of children) {
    if((kind==="SHOPPING"?n.listingGroup?.type:n.type)!==(kind==="SHOPPING"?"UNIT":"UNIT_INCLUDED") &&
       (kind==="SHOPPING" || n.type!=="UNIT_EXCLUDED")) return null;
    const dimensions=(kind==="SHOPPING"?n.listingGroup?.path:n.path)?.dimensions;
    if(!Array.isArray(dimensions)||dimensions.length!==1||!dimensions[0]||Object.keys(dimensions[0]).length!==1||!("productItemId" in dimensions[0])) return null;
    const value=dimensions[0].productItemId?.value;
    if(value) skus.push(String(value)); else other++;
  }
  return other===1?{root,skus}:null;
}
export function appendItemOperations(customer:string,owner:string,root:string,kind:"SHOPPING"|"PMAX",items:Array<{sku:string;include:boolean}>,existing:string[],bid?:number) {
  // Reuse the resource validation used for a new tree.
  itemTreeOperations(customer,owner,root,kind,items,true,bid);
  if(items.some(x=>existing.includes(x.sku.trim()))) throw new Error("Mã sản phẩm đã có trong cây.");
  return items.map(x=>kind==="SHOPPING"
    ? {adGroupCriterionOperation:{create:{adGroup:owner,status:"ENABLED",negative:!x.include,
        ...(x.include&&bid!==undefined?{cpcBidMicros:String(Math.round(bid*1e6))}:{}),
        listingGroup:{type:"UNIT",parentAdGroupCriterion:root,caseValue:{productItemId:{value:x.sku.trim()}}}}}}
    : {assetGroupListingGroupFilterOperation:{create:{assetGroup:owner,type:x.include?"UNIT_INCLUDED":"UNIT_EXCLUDED",
        listingSource:"SHOPPING",parentListingGroupFilter:root,caseValue:{productItemId:{value:x.sku.trim()}}}}});
}

