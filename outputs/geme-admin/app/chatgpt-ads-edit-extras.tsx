"use client";

import { useState, type ChangeEvent } from "react";
import { accountDate, type AdsRow } from "./chatgpt-campaign-utils";

import styles from "./chatgpt-ads-workspace.module.css";

const platforms = [["web", "Web"], ["ios_app", "Ứng dụng iOS"], ["android_app", "Ứng dụng Android"], ["desktop_web", "Web máy tính"], ["ios_web", "Web iOS"], ["android_web", "Web Android"]];
const dateValue = (value: unknown, timezone: string) => typeof value === "number" && value > 0 ? accountDate(new Date(value * 1000), timezone) : "";

export function AdsEditExtras({ kind, row, timezone, currency, fileId, uploading, upload }: {
  kind: "campaign" | "group" | "ad"; row: AdsRow; timezone: string; currency: string;
  fileId: string; uploading: boolean; upload: (event: ChangeEvent<HTMLInputElement>) => void;
}) {
  const [schedule, setSchedule] = useState(false);
  const [geo, setGeo] = useState(false);
  const [platform, setPlatform] = useState(false);
  const [bid, setBid] = useState(false);
  const [audience, setAudience] = useState(false);
  const [dynamic, setDynamic] = useState(false);
  const input = (label: string, name: string, value: string, type = "text") => <label className={styles.formField}><span>{label}</span><input name={name} type={type} defaultValue={value} maxLength={type === "text" ? 2048 : undefined} step={type === "number" ? "any" : undefined}/></label>;
  const tracking = row.landing_page_configuration?.query_string_template || "";
  return <div className={styles.wideField + " " + styles.wizardFields}>
    {input("Tham số theo dõi đường dẫn", "edit_tracking", String(tracking))}
    {kind !== "ad" && <label className={styles.formField}><span>Mô tả nội bộ</span><textarea name="edit_description" defaultValue={row.description || ""} rows={2}/></label>}
    {kind === "campaign" && <>
      <label><input type="checkbox" checked={schedule} onChange={(e) => setSchedule(e.target.checked)}/> Thay đổi lịch chạy</label>
      {schedule && <div className={styles.formGrid}>{input("Ngày bắt đầu", "edit_start", dateValue(row.start_time, timezone), "date")}{input("Ngày kết thúc (để trống để bỏ ngày kết thúc)", "edit_end", dateValue(row.end_time, timezone), "date")}</div>}
      <label><input type="checkbox" checked={geo} onChange={(e) => setGeo(e.target.checked)}/> Thay vị trí bằng danh sách quốc gia</label>
      {geo && <>{input("Mã quốc gia, ví dụ VN, SG", "edit_countries", (row.targeting?.locations?.countries || []).join(", "))}{input("Quốc gia loại trừ", "edit_excluded_countries", (row.targeting?.excluded_locations?.countries || []).join(", "))}<small>Thay thế vị trí cụ thể đã chọn trước đây.</small></>}
      <label><input type="checkbox" checked={platform} onChange={(e) => setPlatform(e.target.checked)}/> Thay nền tảng hiển thị</label>
      {platform && <fieldset><input type="hidden" name="edit_platform_enabled" value="true"/>{platforms.map(([id, label]) => <label key={id}><input type="checkbox" name="edit_platforms" value={id} defaultChecked={row.targeting?.platforms?.included?.includes(id) ?? true}/> {label} </label>)}</fieldset>}
      <label><input type="checkbox" checked={audience} onChange={(e) => setAudience(e.target.checked)}/> Thay nhóm đối tượng</label>
      {audience && <>{input("Mã nhóm bao gồm, cách nhau bằng dấu phẩy", "edit_audiences", (row.targeting?.custom_audiences?.ids || []).join(", "))}{input("Mã nhóm loại trừ", "edit_excluded_audiences", (row.targeting?.excluded_custom_audiences?.ids || []).join(", "))}<small>Xóa nội dung để bỏ lựa chọn hiện tại. Kiểm tra điều kiện sử dụng nhóm trong mục Đối tượng khách hàng.</small></>}
    </>}
    {kind !== "ad" && <><label><input type="checkbox" checked={dynamic} onChange={(e) => setDynamic(e.target.checked)}/> Thay chế độ cải tiến mẫu tự động</label>
      {dynamic && <select name="edit_dynamic" defaultValue={String(Boolean(row.enable_dynamic_creative))}><option value="true">Bật</option><option value="false">Tắt</option></select>}</>}
    {kind === "group" && <>
      <label><input type="checkbox" checked={bid} onChange={(e) => setBid(e.target.checked)}/> Thay chiến lược giá thầu</label>
      {bid && <div className={styles.formGrid}>
        <label className={styles.formField}><span>Chiến lược</span><select name="edit_bid_strategy" defaultValue={row.bidding_config?.target_strategy || row.bidding_config?.strategy || "fixed_bid"}>
          <option value="fixed_bid">Giá cố định</option><option value="target_cpc">Chi phí mỗi nhấp mục tiêu</option><option value="target_cpa">Chi phí mỗi chuyển đổi mục tiêu</option><option value="maximize_clicks">Tối đa lượt nhấp</option><option value="maximize_conversions">Tối đa chuyển đổi</option>
        </select></label>
        <label className={styles.formField}><span>Hình thức tính phí</span><select name="edit_billing" defaultValue={row.bidding_config?.billing_event_type || "click"}><option value="click">Lượt nhấp</option><option value="impression">Lượt hiển thị</option></select></label>
        {input("Giá (" + currency + ") cho giá cố định hoặc mục tiêu", "edit_bid_amount", "", "number")}
      </div>}
    </>}
    {kind === "ad" && row.creative?.type !== "product_ad_template" && <label className={styles.formField}><span>Thay ảnh đơn (không bắt buộc)</span><input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={upload}/><small>{fileId ? "Ảnh mới đã tải lên." : "Giữ trống để giữ ảnh hiện tại."}</small></label>}
  </div>;
}
