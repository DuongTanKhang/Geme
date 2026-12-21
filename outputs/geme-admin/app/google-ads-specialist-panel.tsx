"use client";
import { useEffect, useRef, useState } from "react";
import { queryRows } from "./google-ads-manager";
import GoogleAdsDeliveryHealth, { deliveryReason } from "./google-ads-delivery-health";
import { DAYS, DAY_LABELS, scheduleValue, itemTreeOperations, flatItemTree, appendItemOperations } from "./google-ads-specialist";
import styles from "./google-ads-manager.module.css";

type Request=(path:string,method?:string,body?:unknown)=>Promise<any>;
export type SpecialistSection="listingGroups"|"policyHealth"|"targetSchedule"|"savedReports";
const phrase="XÁC NHẬN customers.googleAds.mutate";
const labels:Record<string,string>={APPROVED:"Đã duyệt",APPROVED_LIMITED:"Được duyệt có giới hạn",DISAPPROVED:"Bị từ chối",AREA_OF_INTEREST_ONLY:"Giới hạn khu vực",UNDER_REVIEW:"Đang xét duyệt",REVIEW_IN_PROGRESS:"Đang xét duyệt",UNDER_APPEAL:"Đang khiếu nại",ELIGIBLE_MAY_SERVE:"Có thể phân phối",ZERO:"00",FIFTEEN:"15",THIRTY:"30",FORTY_FIVE:"45",MONDAY:"Thứ hai",TUESDAY:"Thứ ba",WEDNESDAY:"Thứ tư",THURSDAY:"Thứ năm",FRIDAY:"Thứ sáu",SATURDAY:"Thứ bảy",SUNDAY:"Chủ nhật",REVIEWED:"Đã xét duyệt",ELIGIBLE:"Đủ điều kiện",LIMITED:"Bị giới hạn",NOT_ELIGIBLE:"Chưa đủ điều kiện",PAUSED:"Tạm dừng",REMOVED:"Đã xóa",ENABLED:"Đang bật",SUBDIVISION:"Nhóm phân chia",UNIT:"Sản phẩm",UNIT_INCLUDED:"Bao gồm",UNIT_EXCLUDED:"Loại trừ",MALE:"Nam",FEMALE:"Nữ",UNDETERMINED:"Chưa xác định"};
Object.assign(labels,{AD_GROUP_AD_DISAPPROVED:"Quảng cáo bị từ chối",AD_GROUP_AD_PAUSED:"Quảng cáo tạm dừng",AD_GROUP_PAUSED:"Nhóm quảng cáo tạm dừng",CAMPAIGN_PAUSED:"Chiến dịch tạm dừng",CAMPAIGN_ENDED:"Chiến dịch đã kết thúc",CAMPAIGN_PENDING:"Chiến dịch chưa bắt đầu",AD_GROUP_AD_UNDER_REVIEW:"Đang xét duyệt",AD_GROUP_AD_UNDER_APPEAL:"Đang khiếu nại",AD_GROUP_AD_POOR_QUALITY:"Chất lượng quảng cáo thấp"});
const label=(v:any)=>labels[String(v)]||String(v||"—").replaceAll("_"," ");
const message=(e:unknown)=>e instanceof Error?e.message:"Không tải được dữ liệu.";
const reportTypes:Record<string,string>={campaign:"Theo chiến dịch",daily:"Theo ngày",channel:"Theo kênh",landing:"Theo trang đích"};
const metricNames:Record<string,string>={CTR:"CTR (%)",COST:"Chi phí (tiền tài khoản)",CLICKS:"Lượt nhấp",CONVERSIONS:"Chuyển đổi"};
const base="admin/marketing/google-ads";
const campaignQuery="SELECT campaign.resource_name, campaign.name, campaign.advertising_channel_type FROM campaign WHERE campaign.status != 'REMOVED' LIMIT 5000";
const adGroupQuery="SELECT ad_group.resource_name, ad_group.name, campaign.resource_name, campaign.name FROM ad_group WHERE ad_group.status != 'REMOVED' LIMIT 5000";
const assetGroupQuery="SELECT asset_group.resource_name, asset_group.name, campaign.resource_name, campaign.name FROM asset_group WHERE asset_group.status != 'REMOVED' LIMIT 5000";
export default function GoogleAdsSpecialist({section,request,customerId,configured,canManage,mutationsEnabled}:{section:SpecialistSection;request:Request;customerId:string;configured:boolean;canManage:boolean;mutationsEnabled:boolean}) {
  const req=useRef(request); req.current=request;
  const [revision,setRevision]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [campaigns,setCampaigns]=useState<any[]>([]),[groups,setGroups]=useState<any[]>([]),[assets,setAssets]=useState<any[]>([]);
  const [campaign,setCampaign]=useState(""),[owner,setOwner]=useState(""),[kind,setKind]=useState<"SHOPPING"|"PMAX">("SHOPPING");
  const [rows,setRows]=useState<any[]>([]),[filter,setFilter]=useState("all"),[search,setSearch]=useState("");
  const [items,setItems]=useState(""),[other,setOther]=useState(true),[bid,setBid]=useState("");
  const [target,setTarget]=useState("schedule"),[day,setDay]=useState("MONDAY"),[start,setStart]=useState("08:00"),[end,setEnd]=useState("18:00"),[value,setValue]=useState(""),[negative,setNegative]=useState(false);
  const [pending,setPending]=useState<any>(null),[validated,setValidated]=useState(false),[confirm,setConfirm]=useState("");
  const [reports,setReports]=useState<any[]>([]),[name,setName]=useState(""),[reportType,setReportType]=useState("campaign"),[metric,setMetric]=useState(""),[threshold,setThreshold]=useState(""),[interval,setIntervalValue]=useState(1440);
  const reset=()=>{setPending(null);setValidated(false);setConfirm("");setNotice("");setError("");};
  useEffect(()=>{
    let live=true; setError("");setNotice("");setRows([]);setCampaigns([]);setGroups([]);setAssets([]);setReports([]);setCampaign("");setOwner("");reset();
    if(!configured||!customerId){setBusy(false);return;}
    setBusy(true);
    const load=async()=>{
      if(section==="savedReports"){const r=await req.current(base+"/saved-reports?customerId="+customerId);if(live)setReports(r);return;}
      if(section==="policyHealth"){
        const r=await queryRows(req.current,customerId,"SELECT campaign.name, ad_group.name, ad_group_ad.ad.id, ad_group_ad.status, ad_group_ad.policy_summary.approval_status, ad_group_ad.policy_summary.review_status, ad_group_ad.policy_summary.policy_topic_entries, ad_group_ad.primary_status, ad_group_ad.primary_status_reasons FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED' LIMIT 5000");
        if(live)setRows(r);return;
      }
      const c=await queryRows(req.current,customerId,campaignQuery); const [gr,ar]=await Promise.allSettled([queryRows(req.current,customerId,adGroupQuery),queryRows(req.current,customerId,assetGroupQuery)]); const g=gr.status==="fulfilled"?gr.value:[]; const a=ar.status==="fulfilled"?ar.value:[]; if(live && (gr.status==="rejected"||ar.status==="rejected")) setError("Không tải được một số nhóm quảng cáo. Hãy kiểm tra quyền và kết nối Google.");
      if(live){setCampaigns(c.map(r=>r.campaign));setGroups(g.map(r=>({...r.adGroup,campaign:r.campaign})));setAssets(a.map(r=>({...r.assetGroup,campaign:r.campaign})));}
    };
    void load().catch(e=>{if(live)setError(message(e));}).finally(()=>{if(live)setBusy(false);});
    return()=>{live=false;};
  },[section,customerId,configured,revision]);
  useEffect(()=>{
    let live=true;setRows([]);setBusy(false);reset();
    if(!configured||!customerId||section==="policyHealth"||section==="savedReports")return;
    if(section==="listingGroups"&&!owner || section==="targetSchedule"&&!campaign)return;
    if(section==="targetSchedule"&&target!=="schedule"&&!owner)return;
    const load=async()=>{
      let q="";
      if(section==="listingGroups") {
        if(kind==="SHOPPING") q=`SELECT ad_group_criterion.resource_name, ad_group_criterion.type, ad_group_criterion.negative, ad_group_criterion.cpc_bid_micros, ad_group_criterion.listing_group.type, ad_group_criterion.listing_group.path, ad_group_criterion.listing_group.parent_ad_group_criterion, ad_group_criterion.listing_group.case_value.product_item_id.value FROM ad_group_criterion WHERE ad_group.resource_name = '${owner}' AND ad_group_criterion.type = 'LISTING_GROUP' AND ad_group_criterion.status != 'REMOVED'`;
        else q=`SELECT asset_group_listing_group_filter.resource_name, asset_group_listing_group_filter.type, asset_group_listing_group_filter.path, asset_group_listing_group_filter.parent_listing_group_filter, asset_group_listing_group_filter.case_value.product_item_id.value FROM asset_group_listing_group_filter WHERE asset_group_listing_group_filter.asset_group = '${owner}'`;
      } else if(target==="schedule") q=`SELECT campaign_criterion.resource_name, campaign_criterion.ad_schedule.day_of_week, campaign_criterion.ad_schedule.start_hour, campaign_criterion.ad_schedule.start_minute, campaign_criterion.ad_schedule.end_hour, campaign_criterion.ad_schedule.end_minute FROM campaign_criterion WHERE campaign.resource_name = '${campaign}' AND campaign_criterion.type = 'AD_SCHEDULE'`;
      else q=`SELECT ad_group_criterion.resource_name, ad_group_criterion.type, ad_group_criterion.negative, ad_group_criterion.age_range.type, ad_group_criterion.gender.type, ad_group_criterion.placement.url FROM ad_group_criterion WHERE ad_group.resource_name = '${owner}' AND ad_group_criterion.type = '${target==="age"?"AGE_RANGE":target==="gender"?"GENDER":"PLACEMENT"}' AND ad_group_criterion.status != 'REMOVED'`;
      setBusy(true);const r=await queryRows(req.current,customerId,q);if(live)setRows(r);
    };
    void load().catch(e=>{if(live)setError(message(e));}).finally(()=>{if(live)setBusy(false);});
    return()=>{live=false;};
  },[section,customerId,configured,owner,kind,campaign,target,revision]);
  const prepare=(operations:any[])=>{reset();setPending({methodId:"customers.googleAds.mutate",pathParams:{customerId},body:{partialFailure:false,mutateOperations:operations}});};
  const preview=async()=>{setBusy(true);setError("");try{const r=await request(base+"/api-preview","POST",pending);if(r.kind!=="validated_preview")throw new Error(r.message||"Google chưa kiểm tra thay đổi.");setValidated(true);setNotice("Google đã kiểm tra. Chưa gửi thay đổi.");}catch(e){setError(message(e));}finally{setBusy(false);}};
  const execute=async()=>{setBusy(true);setError("");try{await request(base+"/api-execute","POST",{...pending,confirmation:confirm});setRevision(x=>x+1);}catch(e){setError(message(e));}finally{setBusy(false);}};
  const criterion=(r:any)=>r.adGroupCriterion||r.assetGroupListingGroupFilter||r.campaignCriterion||{};
  const root=rows.length===1?criterion(rows[0]):null;
  const rootOnly=!!root && (kind==="SHOPPING"?root.listingGroup?.type==="UNIT"&&!root.negative&&!root.listingGroup?.parentAdGroupCriterion:root.type==="UNIT_INCLUDED"&&!root.parentListingGroupFilter);
  const flatTree=flatItemTree(rows,kind);
  const prepareTree=()=>{try{if(!rootOnly&&!flatTree)throw new Error("Cây hiện có được giữ nguyên.");const parsed=items.split(/\r?\n/).filter(x=>x.trim()).map(x=>({sku:x.trim().replace(/^[-+]\s*/,""),include:!x.trim().startsWith("-")}));prepare(rootOnly?itemTreeOperations(customerId,owner,root.resourceName,kind,parsed,other,bid.trim()?Number(bid):undefined):appendItemOperations(customerId,owner,flatTree!.root,kind,parsed,flatTree!.skus,bid.trim()?Number(bid):undefined));}catch(e){setError(message(e));}};
  const prepareTarget=()=>{try{
    if(target==="schedule"){
      if(!campaign)throw new Error("Chọn chiến dịch.");
      const schedule=scheduleValue(day,start,end);
      if(rows.filter(r=>criterion(r).adSchedule?.dayOfWeek===day).length>=6)throw new Error("Google cho phép tối đa 6 khung giờ mỗi ngày.");
      prepare([{campaignCriterionOperation:{create:{campaign,adSchedule:schedule}}}]);
    } else {
      if(!owner)throw new Error("Chọn nhóm quảng cáo.");
      const field=target==="age"?"ageRange":target==="gender"?"gender":"placement";
      if(target==="placement"){if(!/^https?:\/\//i.test(value))throw new Error("Nhập URL vị trí đầy đủ.");}
      else if(!value)throw new Error("Chọn đối tượng.");
      prepare([{adGroupCriterionOperation:{create:{adGroup:owner,negative,[field]:target==="placement"?{url:value}:{type:value}}}}]);
    }
  }catch(e){setError(message(e));}};
  const removeTarget=(r:any)=>{const c=criterion(r);if(!c.resourceName)return;prepare([target==="schedule"?{campaignCriterionOperation:{remove:c.resourceName}}:{adGroupCriterionOperation:{remove:c.resourceName}}]);};
  const saveReport=async()=>{setBusy(true);setError("");try{await request(base+"/saved-reports","POST",{customerId,name,reportType,metric:metric||null,threshold:metric?Number(threshold):null,intervalMinutes:interval});setName("");setMetric("");setRevision(x=>x+1);}catch(e){setError(message(e));}finally{setBusy(false);}};
  const reportAction=async(id:string,enabled?:boolean)=>{setBusy(true);setError("");try{await request(base+"/saved-reports/"+id+(enabled===undefined?"/run":""),enabled===undefined?"POST":"PATCH",enabled===undefined?{}:{enabled});setRevision(x=>x+1);}catch(e){setError(message(e));}finally{setBusy(false);}};
  const groupOptions=(kind==="PMAX"&&section==="listingGroups"?assets:groups).filter(g=>!campaign||g.campaign?.resourceName===campaign);
  const titles:Record<SpecialistSection,string>={listingGroups:"Nhóm sản phẩm Shopping & PMax",policyHealth:"Chính sách & phân phối",targetSchedule:"Nhắm mục tiêu & lịch quảng cáo",savedReports:"Báo cáo lưu sẵn & cảnh báo"};
  return <section className={styles.panel}>
    <div className={styles.toolbar}><div><span className={styles.eyebrow}>GOOGLE ADS · GEME</span><h2>{titles[section]}</h2><p>{section==="listingGroups"?"Xem cây sản phẩm và phân chia theo mã hàng.":section==="policyHealth"?"Xem kết quả xét duyệt và lý do do Google cung cấp.":section==="targetSchedule"?"Quản lý lịch theo múi giờ tài khoản và đối tượng theo nhóm quảng cáo. Khi không có lịch, Google có thể phân phối cả ngày.":"Lưu báo cáo 7 ngày và kiểm tra định kỳ trên máy chủ."}</p></div><button onClick={()=>setRevision(x=>x+1)} disabled={busy||!configured}>{busy?"Đang tải…":"Làm mới"}</button></div>
    {!configured&&<p className={styles.warning}>Chưa kết nối Google Ads.</p>}
    {error&&<p className={styles.error} role="alert">{error}</p>}{notice&&<p className={styles.notice}>{notice}</p>}
    {section==="policyHealth"&&<>
      <GoogleAdsDeliveryHealth request={request} customerId={customerId} configured={configured}/>
      <div className={styles.metrics}>{[["Tổng quảng cáo",rows.length],["Bị từ chối",rows.filter(r=>r.adGroupAd?.policySummary?.approvalStatus==="DISAPPROVED").length],["Đang xét duyệt",rows.filter(r=>r.adGroupAd?.policySummary?.reviewStatus==="REVIEW_IN_PROGRESS").length]].map(([l,n])=><article key={l}><span>{l}</span><strong>{n}</strong></article>)}</div>
      <div className={styles.filters}><input placeholder="Tìm chiến dịch hoặc mã quảng cáo" value={search} onChange={e=>setSearch(e.target.value)}/><select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Mọi trạng thái</option><option value="DISAPPROVED">Bị từ chối</option><option value="APPROVED">Đã duyệt</option><option value="REVIEW_IN_PROGRESS">Đang xét duyệt</option><option value="APPROVED_LIMITED">Duyệt có giới hạn</option></select></div>
      <div className={styles.tableWrap}><table><thead><tr><th>Chiến dịch</th><th>Quảng cáo</th><th>Trạng thái</th><th>Chi tiết</th></tr></thead><tbody>{rows.filter(r=>{const a=r.adGroupAd?.policySummary||{};return (filter==="all"||a.approvalStatus===filter||a.reviewStatus===filter)&&JSON.stringify([r.campaign?.name,r.adGroupAd?.ad?.id]).toLowerCase().includes(search.toLowerCase());}).map((r,i)=>{const p=r.adGroupAd?.policySummary||{};return <tr key={i}><td>{r.campaign?.name}<br/>{r.adGroup?.name}</td><td>{r.adGroupAd?.ad?.id}</td><td>{label(p.approvalStatus)} · {label(p.reviewStatus)}<br/>Phân phối: {label(r.adGroupAd?.primaryStatus)}</td><td><details><summary>Xem lý do</summary>{(r.adGroupAd?.primaryStatusReasons||[]).map((reason:string,j:number)=><p key={"reason"+j}>Phân phối: {deliveryReason(reason)}</p>)}{(p.policyTopicEntries||[]).map((t:any,j:number)=><p key={j}>{label(t.topic)} · {label(t.type)}</p>)}{!p.policyTopicEntries?.length&&<p>Google chưa cung cấp chủ đề chính sách.</p>}<a href="https://support.google.com/adspolicy/" target="_blank" rel="noreferrer">Trợ giúp chính sách Google ↗</a></details></td></tr>})}{!rows.length&&<tr><td colSpan={4} className={styles.empty}>Chưa có quảng cáo để hiển thị.</td></tr>}</tbody></table></div>
      <p className={styles.footer}>Trạng thái duyệt có thể khác trạng thái phân phối. Xem thêm Chẩn đoán Shopping để kiểm tra sản phẩm và chiến dịch.</p>
    </>}
    {(section==="listingGroups"||section==="targetSchedule")&&<>
      <div className={styles.filters}>
        {section==="listingGroups"?<label>Loại nhóm <select value={kind} onChange={e=>{setKind(e.target.value as any);setOwner("");setCampaign("");}}><option value="SHOPPING">Shopping</option><option value="PMAX">Tối đa hiệu suất</option></select></label>:<label>Nội dung <select value={target} onChange={e=>{setTarget(e.target.value);setOwner("");setValue("");}}><option value="schedule">Lịch quảng cáo</option><option value="age">Độ tuổi</option><option value="gender">Giới tính</option><option value="placement">Vị trí hiển thị</option></select></label>}
        <label>Chiến dịch <select value={campaign} onChange={e=>{setCampaign(e.target.value);setOwner("");}}><option value="">Chọn chiến dịch</option>{campaigns.filter(c=>section!=="listingGroups"||c.advertisingChannelType===(kind==="SHOPPING"?"SHOPPING":"PERFORMANCE_MAX")).map(c=><option key={c.resourceName} value={c.resourceName}>{c.name}</option>)}</select></label>
        {(section==="listingGroups"||target!=="schedule")&&<label>{section==="listingGroups"&&kind==="PMAX"?"Nhóm thành phần":"Nhóm quảng cáo"} <select value={owner} disabled={!campaign} onChange={e=>setOwner(e.target.value)}><option value="">Chọn nhóm</option>{groupOptions.filter(g=>g.campaign?.resourceName===campaign).map(g=><option key={g.resourceName} value={g.resourceName}>{g.name}</option>)}</select></label>}
      </div>
      <div className={styles.tableWrap}><table><thead><tr><th>Nhóm / tiêu chí</th><th>Trạng thái</th>{section==="targetSchedule"&&<th>Thao tác</th>}</tr></thead><tbody>{rows.map((r,i)=>{const c=criterion(r),s=c.adSchedule;return <tr key={i}><td>{s?`${label(s.dayOfWeek)} · ${s.startHour}:${label(s.startMinute)} – ${s.endHour}:${label(s.endMinute)}`:c.placement?.url||c.ageRange?.type||c.gender?.type||c.listingGroup?.caseValue?.productItemId?.value||c.caseValue?.productItemId?.value||c.resourceName}</td><td>{label(c.listingGroup?.type||c.type|| (c.negative?"UNIT_EXCLUDED":"UNIT_INCLUDED"))}</td>{section==="targetSchedule"&&<td><button disabled={!canManage} onClick={()=>removeTarget(r)}>Gỡ</button></td>}</tr>})}{!rows.length&&<tr><td className={styles.empty} colSpan={3}>Chọn nhóm hoặc chiến dịch để xem dữ liệu.</td></tr>}</tbody></table></div>
      {section==="listingGroups"&&owner&&<div className={styles.form} onChange={reset}><strong>Chia theo mã sản phẩm</strong>{(rootOnly||flatTree)?<><p>Nhập mỗi SKU một dòng. Thêm dấu − bằng ký tự “-” trước mã để loại trừ.</p><textarea value={items} onChange={e=>setItems(e.target.value)} placeholder={"NSSR001\n-NSSR002"}/>{kind==="SHOPPING"&&<label>CPC tối đa (nếu dùng giá thầu thủ công) <input type="number" min="0.000001" step="any" value={bid} onChange={e=>setBid(e.target.value)} placeholder="Để trống nếu không áp dụng"/></label>}{rootOnly&&<label><input type="checkbox" checked={other} onChange={e=>setOther(e.target.checked)}/> Bao gồm các sản phẩm còn lại</label>}<button disabled={!canManage||!items.trim()} onClick={prepareTree}>{rootOnly?"Xem trước cây mới":"Xem trước thêm mã"}</button></>:<p>Cây đã phân chia hoặc chưa có nhóm gốc. GEME hiển thị dữ liệu hiện có và giữ nguyên cấu trúc này để tránh mất nhóm.</p>}</div>}
      {section==="targetSchedule"&&campaign&&(target==="schedule"||owner)&&<div className={styles.form} onChange={reset}><strong>Thêm tiêu chí</strong>{target==="schedule"?<><select value={day} onChange={e=>setDay(e.target.value)}>{DAYS.map((d,i)=><option key={d} value={d}>{DAY_LABELS[i]}</option>)}</select><label>Bắt đầu <input type="time" step="900" value={start} onChange={e=>setStart(e.target.value)}/></label><label>Kết thúc <input type="text" placeholder="HH:mm, tối đa 24:00" value={end} onChange={e=>setEnd(e.target.value)}/></label></>:target==="placement"?<input placeholder="https://example.com" value={value} onChange={e=>setValue(e.target.value)}/>:<select value={value} onChange={e=>setValue(e.target.value)}><option value="">Chọn đối tượng</option>{(target==="age"?["AGE_RANGE_18_24","AGE_RANGE_25_34","AGE_RANGE_35_44","AGE_RANGE_45_54","AGE_RANGE_55_64","AGE_RANGE_65_UP","AGE_RANGE_UNDETERMINED"]:["MALE","FEMALE","UNDETERMINED"]).map(v=><option key={v} value={v}>{label(v)}</option>)}</select>}{target!=="schedule"&&<label><input type="checkbox" checked={negative} onChange={e=>setNegative(e.target.checked)}/> Loại trừ</label>}<button disabled={!canManage} onClick={prepareTarget}>Xem trước</button></div>}
    </>}
    {section==="savedReports"&&<>
      <div className={styles.form}><strong>Tạo lịch báo cáo</strong><label>Tên <input value={name} onChange={e=>setName(e.target.value)} maxLength={120}/></label><label>Phân nhóm <select value={reportType} onChange={e=>setReportType(e.target.value)}>{Object.entries(reportTypes).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label><label>Chu kỳ <select value={interval} onChange={e=>setIntervalValue(Number(e.target.value))}><option value={60}>Mỗi giờ</option><option value={1440}>Mỗi ngày</option></select></label><label>Cảnh báo khi đạt ngưỡng <select value={metric} onChange={e=>setMetric(e.target.value)}><option value="">Chỉ lưu báo cáo</option>{Object.entries(metricNames).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>{metric&&<label>Ngưỡng tối thiểu <input type="number" min="0" step="any" value={threshold} onChange={e=>setThreshold(e.target.value)}/></label>}<button disabled={!canManage||!name.trim()||!!metric&&!threshold||busy} onClick={()=>void saveReport()}>Lưu lịch</button></div>
      {reports.map(r=><article key={r.id} className={styles.form}><strong>{r.name}</strong><p>{reportTypes[r.reportType]} · {r.intervalMinutes===60?"Mỗi giờ":"Mỗi ngày"} · {r.enabled?"Đang chạy":"Đã tạm dừng"}</p><p>Lần tiếp theo {new Date(r.nextRunAt).toLocaleString("vi-VN")}</p><div className={styles.actions}><button disabled={!canManage||busy} onClick={()=>void reportAction(r.id)}>Chạy ngay</button><button disabled={!canManage||busy} onClick={()=>void reportAction(r.id,!r.enabled)}>{r.enabled?"Tạm dừng":"Bật lại"}</button></div>{r.runs?.map((run:any)=><details key={run.id}><summary>{new Date(run.createdAt).toLocaleString("vi-VN")} · {run.status==="ALERT"?"Đạt ngưỡng":run.status==="OK"?"Hoàn tất":run.status==="NO_DATA"?"Chưa có dữ liệu":"Có lỗi"}</summary>{run.error&&<p>{run.error}</p>}{run.result?.totals&&<p>Nhấp {run.result.totals.clicks} · Chi phí {run.result.totals.cost} · CTR {run.result.totals.ctr==null?"Chưa có":run.result.totals.ctr.toFixed(2)+"%"}</p>}<button onClick={async()=>{try{const result=await request(base+"/saved-reports/"+r.id+"/runs/"+run.id);const blob=new Blob([JSON.stringify(result?.rows||[],null,2)],{type:"application/json"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="google-ads-report.json";a.click();URL.revokeObjectURL(url);}catch(e){setError(message(e));}}}>Tải dữ liệu</button></details>)}</article>)}
      <p className={styles.footer}>Lịch chỉ đọc dữ liệu 7 ngày gần nhất. Cảnh báo hiển thị tại đây và không tự thay đổi quảng cáo.</p>
    </>}
    {pending&&<div className={styles.form}><strong>Kiểm tra thay đổi</strong><p>Thao tác sẽ được gửi cùng một lần sau khi Google kiểm tra và bạn xác nhận.</p><div className={styles.actions}><button disabled={busy} onClick={()=>void preview()}>Kiểm tra với Google</button><button onClick={reset}>Hủy</button></div>{validated&&<><label>Nhập {phrase}<input value={confirm} onChange={e=>setConfirm(e.target.value)}/></label><button disabled={busy||!canManage||!mutationsEnabled||confirm!==phrase} onClick={()=>void execute()}>{mutationsEnabled?"Gửi thay đổi":"Gửi đang bị khóa"}</button></>}</div>}
  </section>;
}






