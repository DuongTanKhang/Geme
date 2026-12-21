"use client";
import { useEffect, useRef, useState } from "react";
import { queryRows } from "./google-ads-manager";
import styles from "./google-ads-manager.module.css";

const reasons:Record<string,string>={
  ELIGIBLE:"Đủ điều kiện",LIMITED:"Bị giới hạn",NOT_ELIGIBLE:"Chưa đủ điều kiện",PAUSED:"Tạm dừng",PENDING:"Đang chờ",ENDED:"Đã kết thúc",LEARNING:"Đang học",
  MISCONFIGURED:"Thiết lập chưa hợp lệ",BUDGET_CONSTRAINED:"Ngân sách bị giới hạn",BUDGET_MISCONFIGURED:"Ngân sách chưa hợp lệ",
  BIDDING_STRATEGY_LEARNING:"Chiến lược giá thầu đang học",BIDDING_STRATEGY_LIMITED:"Giá thầu bị giới hạn",
  BIDDING_STRATEGY_MISCONFIGURED:"Giá thầu chưa hợp lệ",MISSING_LOCATION_TARGETING:"Thiếu khu vực nhắm mục tiêu",
  NO_AD_GROUPS:"Chưa có nhóm quảng cáo",NO_ASSET_GROUPS:"Chưa có nhóm thành phần",NO_AD_GROUP_ADS:"Chưa có quảng cáo",
  NO_KEYWORDS:"Chưa có từ khóa",HAS_ADS_DISAPPROVED:"Có quảng cáo bị từ chối",HAS_ADS_LIMITED_BY_POLICY:"Có quảng cáo bị giới hạn chính sách",
  HAS_ASSET_GROUPS_DISAPPROVED:"Có nhóm thành phần bị từ chối",HAS_ASSET_GROUPS_LIMITED_BY_POLICY:"Nhóm thành phần bị giới hạn chính sách",
  MOST_ADS_UNDER_REVIEW:"Phần lớn quảng cáo đang xét duyệt",MOST_ASSET_GROUPS_UNDER_REVIEW:"Phần lớn nhóm thành phần đang xét duyệt",
  CAMPAIGN_PAUSED:"Chiến dịch tạm dừng",CAMPAIGN_ENDED:"Chiến dịch đã kết thúc",CAMPAIGN_PENDING:"Chiến dịch chưa bắt đầu",
  ASSET_GROUP_DISAPPROVED:"Nhóm thành phần bị từ chối",ASSET_GROUP_LIMITED:"Nhóm thành phần bị giới hạn",
  ASSET_GROUP_PAUSED:"Nhóm thành phần tạm dừng",ASSET_GROUP_UNDER_REVIEW:"Nhóm thành phần đang xét duyệt",
};
export const deliveryReason=(v:string)=>reasons[v]||v.replaceAll("_"," ");
export default function GoogleAdsDeliveryHealth({request,customerId,configured}:{request:(p:string,m?:string,b?:unknown)=>Promise<any>;customerId:string;configured:boolean}) {
  const ref=useRef(request);ref.current=request;
  const [type,setType]=useState<"campaign"|"asset_group">("campaign"),[revision,setRevision]=useState(0);
  const [rows,setRows]=useState<any[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  useEffect(()=>{
    let live=true;setRows([]);setError("");
    if(!configured||!customerId){setBusy(false);return;}
    setBusy(true);
    const query=type==="campaign"
      ?"SELECT campaign.name, campaign.primary_status, campaign.primary_status_reasons FROM campaign WHERE campaign.status != 'REMOVED' LIMIT 5000"
      :"SELECT campaign.name, asset_group.name, asset_group.primary_status, asset_group.primary_status_reasons FROM asset_group WHERE asset_group.status != 'REMOVED' LIMIT 5000";
    void queryRows(ref.current,customerId,query).then(r=>{if(live)setRows(r);}).catch(e=>{if(live)setError(e instanceof Error?e.message:"Không tải được trạng thái.");}).finally(()=>{if(live)setBusy(false);});
    return()=>{live=false;};
  },[type,revision,customerId,configured]);
  return <div className={styles.form}>
    <strong>Chẩn đoán phân phối</strong>
    <div className={styles.actions}><select value={type} onChange={e=>setType(e.target.value as typeof type)}><option value="campaign">Chiến dịch</option><option value="asset_group">Nhóm thành phần PMax</option></select><button disabled={busy} onClick={()=>setRevision(v=>v+1)}>Làm mới</button></div>
    {error&&<p className={styles.error}>{error}</p>}
    <div className={styles.tableWrap}><table><thead><tr><th>Tên</th><th>Trạng thái</th><th>Lý do Google cung cấp</th></tr></thead><tbody>
      {rows.map((r,i)=>{const x=r[type]||{};return <tr key={i}><td>{r.campaign?.name}{type==="asset_group"&&<> · {x.name}</>}</td><td>{deliveryReason(x.primaryStatus||"Chưa có")}</td><td>{(x.primaryStatusReasons||[]).map(deliveryReason).join(" · ")||"Không có lý do được trả về"}</td></tr>;})}
      {!rows.length&&<tr><td colSpan={3} className={styles.empty}>{busy?"Đang tải…":"Chưa có dữ liệu."}</td></tr>}
    </tbody></table></div>
  </div>;
}
