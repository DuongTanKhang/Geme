"use client";
import { useEffect, useRef, useState } from "react";
import { queryRows } from "./google-ads-manager";
import { googleCsvCell, type GoogleRow } from "./google-ads-manager-utils";
import { OPERATION_VIEWS, googleGoalUpdate, googleSharedBudget, googleSharedKeywords, googleProductUnit, googleExperimentDraft, googleExperimentArms, operationResource, type OperationView } from "./google-ads-operations";
import styles from "./google-ads-manager.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
const names: Record<string, string> = { campaign: "Chiến dịch", category: "Danh mục", origin: "Nguồn", biddable: "Dùng để tối ưu", name: "Tên", status: "Trạng thái", type: "Loại", startDate: "Bắt đầu", endDate: "Kết thúc", amountMicros: "Ngân sách", explicitlyShared: "Dùng chung", assetGroup: "Nhóm thành phần", asset: "Thành phần", fieldType: "Loại thành phần", parentListingGroupFilter: "Nhóm cha", adGroup: "Nhóm quảng cáo", listingGroup: "Thông tin nhóm", id: "Mã", descriptiveName: "Tên tài khoản", currencyCode: "Tiền tệ", timeZone: "Múi giờ", manager: "Tài khoản quản lý", startDateTime: "Bắt đầu", endDateTime: "Kết thúc", emailAddress: "Email", accessRole: "Quyền", invitationStatus: "Trạng thái lời mời", approvedSpendingLimitMicros: "Giới hạn đã duyệt", trafficSplit: "Tỷ lệ (%)", control: "Nhánh đối chứng", inDesignCampaigns: "Chiến dịch thử nghiệm", sharedSet: "Danh sách", keyword: "Từ khóa", experiment: "Thử nghiệm" };
const translations: Record<string, string> = { ENABLED: "Đang bật", PAUSED: "Tạm dừng", REMOVED: "Đã xóa", RUNNING: "Đang chạy", SETUP: "Đang thiết lập", SCHEDULED: "Đã lên lịch", ENDED: "Đã kết thúc", PROMOTED: "Đã áp dụng", SEARCH_CUSTOM: "Tìm kiếm", DISPLAY_CUSTOM: "Hiển thị", NEGATIVE_KEYWORDS: "Từ khóa loại trừ", READ_ONLY: "Chỉ xem", STANDARD: "Tiêu chuẩn", ADMIN: "Quản trị", EMAIL_ONLY: "Chỉ email", PENDING: "Đang chờ", SUBDIVISION: "Nhóm phân chia", UNIT_INCLUDED: "Bao gồm", UNIT_EXCLUDED: "Loại trừ" };
const show = (v: unknown, key: string) => v == null ? "—" : typeof v === "boolean" ? v ? "Có" : "Không" : key.endsWith("Micros") ? new Intl.NumberFormat("vi-VN").format(Number(v) / 1e6) : typeof v === "object" ? JSON.stringify(v) : translations[String(v)] || String(v);
const phrase = "XÁC NHẬN customers.googleAds.mutate";
const roles = ["READ_ONLY", "STANDARD", "ADMIN", "EMAIL_ONLY"] as const;
const months = ["JANUARY", "FEBRUARY", "MARCH", "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER", "OCTOBER", "NOVEMBER", "DECEMBER"];

export default function GoogleOperationsPanel({ request, customerId, configured, canManage, mutationsEnabled, billingEnabled, initial }: {
  request: Request; customerId: string; configured: boolean; canManage: boolean; mutationsEnabled: boolean; billingEnabled: boolean; initial: OperationView;
}) {
  const [view, setView] = useState<OperationView>(initial);
  const [rows, setRows] = useState<GoogleRow[]>([]);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [pending, setPending] = useState<any>(null);
  const [confirmed, setConfirmed] = useState("");
  const [campaigns, setCampaigns] = useState<Array<{ resourceName: string; name: string; advertisingChannelType?: string }>>([]);
  const [arms, setArms] = useState<any[]>([]);
  const [campaign, setCampaign] = useState("");
  const [experiment, setExperiment] = useState<{ method: string; resource: string } | null>(null);
  const [parent, setParent] = useState("");
  const [item, setItem] = useState("");
  const [included, setIncluded] = useState(true);
  const [experimentType, setExperimentType] = useState<"SEARCH_CUSTOM" | "DISPLAY_CUSTOM">("SEARCH_CUSTOM");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [split, setSplit] = useState(50);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<string>("READ_ONLY");
  const [accountAction, setAccountAction] = useState<{ method: string; body: unknown } | null>(null);
  const [invoiceSetup, setInvoiceSetup] = useState("");
  const [invoiceYear, setInvoiceYear] = useState(String(new Date().getFullYear()));
  const [invoiceMonth, setInvoiceMonth] = useState(months[new Date().getMonth()]);
  const [invoices, setInvoices] = useState<any[] | null>(null);
  const [assetGroups, setAssetGroups] = useState<any[]>([]);
  const [assetOptions, setAssetOptions] = useState<any[]>([]);
  const [assetField, setAssetField] = useState("MARKETING_IMAGE");
  const [paymentAccounts, setPaymentAccounts] = useState<any[]>([]);
  const [paymentAccount, setPaymentAccount] = useState("");
  const ref = useRef(request); ref.current = request;
  const spec = OPERATION_VIEWS[view];
  useEffect(() => {
    let active = true; setRows([]); setError(""); setPending(null); setExperiment(null); setAccountAction(null); setInvoices(null); setConfirmed(""); setName(""); setValue(""); setCampaign(""); setParent(""); setItem(""); setEmail(""); setInvoiceSetup("");
    if (!configured || !customerId) { setBusy(false); return; }
    setBusy(true);
    void queryRows(ref.current, customerId, spec.query).then(r => { if (active) setRows(r); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được dữ liệu."); })
      .finally(() => { if (active) setBusy(false); });
    if (view === "lists" || view === "experiments" || view === "budgets") void queryRows(ref.current, customerId, "SELECT campaign.resource_name, campaign.name, campaign.advertising_channel_type FROM campaign WHERE campaign.status != 'REMOVED' LIMIT 5000")
      .then(r => { if (active) setCampaigns(r.map(x => x.campaign).filter(x => x?.resourceName)); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được chiến dịch."); });
    if (view === "experiments") void queryRows(ref.current, customerId, "SELECT experiment_arm.resource_name, experiment_arm.experiment, experiment_arm.control FROM experiment_arm LIMIT 5000")
      .then(r => { if (active) setArms(r.map(x => x.experimentArm).filter(Boolean)); })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Không tải được nhánh thử nghiệm."); });
    if (view === "assetLinks") {
      void queryRows(ref.current, customerId, "SELECT asset_group.resource_name, asset_group.name FROM asset_group WHERE asset_group.status != 'REMOVED' LIMIT 5000")
        .then(r => { if (active) setAssetGroups(r.map(x => x.assetGroup).filter(Boolean)); }).catch(e => { if (active) setError(String(e)); });
      void queryRows(ref.current, customerId, "SELECT asset.resource_name, asset.name, asset.type FROM asset LIMIT 5000")
        .then(r => { if (active) setAssetOptions(r.map(x => x.asset).filter(Boolean)); }).catch(e => { if (active) setError(String(e)); });
    }
    return () => { active = false; };
  }, [customerId, configured, spec, revision, view]);
  async function change(operations: unknown) {
    setBusy(true); setError(""); setNotice(""); setPending(null); setConfirmed("");
    try {
      const result = await request("admin/marketing/google-ads/api-preview", "POST", { methodId: "customers.googleAds.mutate", pathParams: { customerId }, body: operations });
      if (result.kind !== "validated_preview") throw new Error(result.message || "Google chưa xác nhận nội dung.");
      setPending(operations);
    } catch (e) { setError(e instanceof Error ? e.message : "Không kiểm tra được thay đổi."); }
    finally { setBusy(false); }
  }
  async function submit() {
    if (!pending || confirmed !== phrase || !canManage || !mutationsEnabled) return;
    setBusy(true); setError("");
    try {
      await request("admin/marketing/google-ads/api-execute", "POST", { methodId: "customers.googleAds.mutate", pathParams: { customerId }, body: pending, confirmation: confirmed });
      setNotice("Google đã nhận thay đổi."); setPending(null); setConfirmed(""); setRevision(n => n + 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Google không chấp nhận thay đổi."); }
    finally { setBusy(false); }
  }
  async function previewExperiment(action: "end" | "promote" | "schedule", resource: string) {
    setBusy(true); setError(""); setNotice(""); setConfirmed(""); setExperiment(null); setPending(null);
    try {
      operationResource(customerId, "experiments", resource);
      const method = action === "end" ? "customers.experiments.endExperiment" : action === "promote" ? "customers.experiments.promoteExperiment" : "customers.experiments.scheduleExperiment";
      const pathParams = { customerId, [action === "end" ? "experiment" : "resourceName"]: resource };
      const r = await request("admin/marketing/google-ads/api-preview", "POST", { methodId: method, pathParams, body: {} });
      if (r.kind !== "local_preview" && r.kind !== "validated_preview") throw new Error(r.message || "Không chuẩn bị được thao tác.");
      setExperiment({ method, resource });
    } catch (e) { setError(e instanceof Error ? e.message : "Không chuẩn bị được thao tác."); }
    finally { setBusy(false); }
  }
  async function submitExperiment() {
    if (!experiment || !canManage || !mutationsEnabled || confirmed !== `XÁC NHẬN ${experiment.method}`) return;
    setBusy(true); setError("");
    try {
      const pathParams = { customerId, [experiment.method.endsWith("endExperiment") ? "experiment" : "resourceName"]: experiment.resource };
      await request("admin/marketing/google-ads/api-execute", "POST", { methodId: experiment.method, pathParams, body: {}, confirmation: confirmed });
      setExperiment(null); setConfirmed(""); setNotice("Google đã nhận thao tác thử nghiệm."); setRevision(n => n + 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Google không chấp nhận thao tác."); }
    finally { setBusy(false); }
  }
  async function prepareAccess(method: string, body: unknown) {
    setBusy(true); setError(""); setNotice(""); setConfirmed(""); setAccountAction(null);
    try {
      const r = await request("admin/marketing/google-ads/api-preview", "POST", { methodId: method, pathParams: { customerId }, body });
      if (!["local_preview", "validated_preview"].includes(r.kind)) throw new Error(r.message || "Không chuẩn bị được thao tác.");
      setAccountAction({ method, body });
    } catch (e) { setError(e instanceof Error ? e.message : "Không chuẩn bị được thao tác."); }
    finally { setBusy(false); }
  }
  async function submitAccess() {
    if (!accountAction || confirmed !== `XÁC NHẬN ${accountAction.method}` || !canManage || !mutationsEnabled) return;
    setBusy(true); setError("");
    try {
      await request("admin/marketing/google-ads/api-execute", "POST", { methodId: accountAction.method, pathParams: { customerId }, body: accountAction.body, confirmation: confirmed });
      setAccountAction(null); setConfirmed(""); setNotice("Google đã nhận thay đổi quyền."); setRevision(n => n + 1);
    } catch (e) { setError(e instanceof Error ? e.message : "Google không chấp nhận thay đổi quyền."); }
    finally { setBusy(false); }
  }
  async function loadInvoices() {
    setBusy(true); setError(""); setInvoices(null);
    try {
      const r = await request("admin/marketing/google-ads/api-preview", "POST", { methodId: "customers.invoices.list", pathParams: { customerId }, queryParams: { billingSetup: operationResource(customerId, "billingSetups", invoiceSetup), issueYear: invoiceYear, issueMonth: invoiceMonth } });
      if (r.kind !== "read") throw new Error(r.message || "Google chưa cung cấp hóa đơn.");
      setInvoices(r.result?.invoices || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Không tải được hóa đơn."); }
    finally { setBusy(false); }
  }
  async function loadPaymentAccounts() {
    setBusy(true); setError(""); setPaymentAccounts([]); setPaymentAccount("");
    try {
      const r = await request("admin/marketing/google-ads/api-preview", "POST", { methodId: "customers.paymentsAccounts.list", pathParams: { customerId } });
      if (r.kind !== "read") throw new Error(r.message || "Không tải được tài khoản thanh toán.");
      setPaymentAccounts(r.result?.paymentsAccounts || []);
    } catch (e) { setError(e instanceof Error ? e.message : "Không tải được tài khoản thanh toán."); }
    finally { setBusy(false); }
  }
  function exportCsv() {
    const columns: readonly string[] = spec.columns;
    const csv = "\ufeff" + [columns.map(k => names[k] || k), ...rows.map(r => columns.map(k => show(r[spec.root]?.[k], k)))].map(r => r.map(googleCsvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = "google-ads.csv"; a.click(); URL.revokeObjectURL(url);
  }
  return <section className={styles.panel} onChangeCapture={e => {
    if (e.target instanceof HTMLElement && e.target.closest("form")) { setPending(null); setAccountAction(null); setExperiment(null); setConfirmed(""); }
  }}>
    <header><h2>{spec.label}</h2><p>Dữ liệu được lấy từ tài khoản Google Ads đã chọn.</p></header>
    <div className={styles.toolbar}><label>Mục <select value={view} onChange={e => { setView(e.target.value as OperationView); setNotice(""); }}>{Object.entries(OPERATION_VIEWS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
      <button onClick={() => setRevision(n => n + 1)} disabled={busy}>Làm mới</button><button onClick={exportCsv} disabled={!rows.length}>Xuất CSV</button></div>
    {(view === "assets" || view === "shoppingGroups" || view === "assetLinks") && <p>Nhóm sản phẩm hiển thị cấu trúc Google đang sử dụng. Có thể liên kết thành phần đã có vào nhóm thành phần bên dưới.</p>}
    {view === "experiments" && canManage && mutationsEnabled && <form onSubmit={e => {
      e.preventDefault(); try { void change(googleExperimentDraft(customerId, name, experimentType, startDate, endDate)); } catch (err) { setError(String(err)); }
    }}><div className={styles.toolbar}>
      <label>Tên thử nghiệm<input required value={name} onChange={e => setName(e.target.value)}/></label>
      <label>Loại<select value={experimentType} onChange={e => setExperimentType(e.target.value as typeof experimentType)}><option value="SEARCH_CUSTOM">Tìm kiếm</option><option value="DISPLAY_CUSTOM">Hiển thị</option></select></label>
      <label>Bắt đầu<input required type="date" value={startDate} onChange={e => setStartDate(e.target.value)}/></label>
      <label>Kết thúc<input required type="date" value={endDate} onChange={e => setEndDate(e.target.value)}/></label>
      <button disabled={busy}>Kiểm tra bản thiết lập</button></div>
      <small>Sau khi tạo, thêm hai nhánh, chỉnh chiến dịch thử nghiệm rồi mới lên lịch chạy.</small></form>}
    {view === "experiments" && canManage && mutationsEnabled && <div className={styles.toolbar}>
      <label>Chiến dịch gốc<select value={campaign} onChange={e => setCampaign(e.target.value)}><option value="">Chọn chiến dịch</option>{campaigns.filter(c => ["SEARCH", "DISPLAY"].includes(c.advertisingChannelType || "")).map(c => <option key={c.resourceName} value={c.resourceName}>{c.name} · {c.advertisingChannelType}</option>)}</select></label>
      <label>Tỷ lệ nhánh thử nghiệm (%)<input type="number" min="1" max="99" value={split} onChange={e => setSplit(Number(e.target.value))}/></label>
    </div>}
    {canManage && mutationsEnabled && (view === "assets" || view === "shoppingGroups") && <form onSubmit={e => {
      e.preventDefault(); const selected = rows.find(r => r[spec.root]?.resourceName === parent)?.[spec.root];
      if (!selected) { setError("Chọn nhóm cha."); return; }
      try { void change(googleProductUnit(customerId, view === "assets" ? "pmax" : "shopping", parent, view === "assets" ? selected.assetGroup : selected.adGroup, item, included)); }
      catch (err) { setError(err instanceof Error ? err.message : "Nhóm không hợp lệ."); }
    }}><div className={styles.toolbar}>
      <label>Nhóm cha<select required value={parent} onChange={e => setParent(e.target.value)}><option value="">Chọn nhóm phân chia</option>{rows.map(r => r[spec.root]).filter(r => r && (r.type === "SUBDIVISION" || r.listingGroup?.type === "SUBDIVISION")).map(r => <option key={r.resourceName} value={r.resourceName}>{r.assetGroup || r.adGroup} · {r.resourceName}</option>)}</select></label>
      <label>Mã sản phẩm Shopping<input required value={item} onChange={e => setItem(e.target.value)}/></label>
      <label>Phân phối<select value={String(included)} onChange={e => setIncluded(e.target.value === "true")}><option value="true">Bao gồm</option><option value="false">Loại trừ</option></select></label>
      <button disabled={busy}>Kiểm tra với Google</button>
    </div><small>Nhóm cha phải có nhánh “Tất cả sản phẩm khác” hợp lệ. Google kiểm tra cấu trúc trước khi lưu.</small></form>}
    {canManage && mutationsEnabled && (view === "lists" || view === "budgets" || view === "assetLinks") && <form onSubmit={e => { e.preventDefault(); try {
      const body = view === "lists" ? googleSharedKeywords(customerId, name, value.split(/\r?\n/).map(x => x.trim()).filter(Boolean))
        : view === "budgets" ? googleSharedBudget(customerId, name, Number(value))
        : { partialFailure: false, mutateOperations: [{ assetGroupAssetOperation: { create: { assetGroup: operationResource(customerId, "assetGroups", name.trim()), asset: operationResource(customerId, "assets", value.trim()), fieldType: assetField } } }] };
      void change(body);
    } catch (err) { setError(err instanceof Error ? err.message : "Dữ liệu không hợp lệ."); } }}>
      <div className={styles.toolbar}><label>{view === "assetLinks" ? "Nhóm thành phần" : "Tên mới"}{view === "assetLinks" ? <select required value={name} onChange={e => setName(e.target.value)}><option value="">Chọn nhóm</option>{assetGroups.map(a => <option key={a.resourceName} value={a.resourceName}>{a.name}</option>)}</select> : <input required value={name} onChange={e => setName(e.target.value)}/>}</label>
      <label>{view === "lists" ? "Từ khóa loại trừ, mỗi dòng một từ" : view === "budgets" ? "Số tiền/ngày" : "Thành phần có sẵn"}{view === "lists" ? <textarea required value={value} onChange={e => setValue(e.target.value)}/> : view === "assetLinks" ? <select required value={value} onChange={e => setValue(e.target.value)}><option value="">Chọn thành phần</option>{assetOptions.map(a => <option key={a.resourceName} value={a.resourceName}>{a.name || a.resourceName} · {a.type}</option>)}</select> : <input required type="number" min="0.01" step="any" value={value} onChange={e => setValue(e.target.value)}/>}</label>
      {view === "assetLinks" && <label>Loại liên kết<select value={assetField} onChange={e => setAssetField(e.target.value)}>{["MARKETING_IMAGE", "SQUARE_MARKETING_IMAGE", "LOGO", "HEADLINE", "LONG_HEADLINE", "DESCRIPTION", "BUSINESS_NAME"].map(t => <option key={t} value={t}>{t}</option>)}</select></label>}
      <button disabled={busy} type="submit">Kiểm tra với Google</button></div></form>}
    {view === "invitations" && canManage && mutationsEnabled && <form onSubmit={e => {
      e.preventDefault(); void prepareAccess("customers.customerUserAccessInvitations.mutate", { operation: { create: { emailAddress: email.trim(), accessRole: role } } });
    }}><div className={styles.toolbar}><label>Email người được mời<input type="email" required value={email} onChange={e => setEmail(e.target.value)}/></label>
      <label>Quyền<select value={role} onChange={e => setRole(e.target.value)}>{roles.map(r => <option key={r} value={r}>{{ READ_ONLY: "Chỉ xem", STANDARD: "Tiêu chuẩn", ADMIN: "Quản trị", EMAIL_ONLY: "Chỉ email" }[r]}</option>)}</select></label>
      <button disabled={busy}>Xem trước lời mời</button></div></form>}
    {view === "access" && canManage && mutationsEnabled && <label>Quyền mới
      <select value={role} onChange={e => setRole(e.target.value)}>{roles.map(r => <option key={r} value={r}>{{ READ_ONLY: "Chỉ xem", STANDARD: "Tiêu chuẩn", ADMIN: "Quản trị", EMAIL_ONLY: "Chỉ email" }[r]}</option>)}</select></label>}
    {view === "billing" && <div><div className={styles.toolbar}>
      <label>Thiết lập thanh toán<select value={invoiceSetup} onChange={e => setInvoiceSetup(e.target.value)}><option value="">Chọn thiết lập</option>{rows.map(r => r.billingSetup).filter(Boolean).map(r => <option key={r.resourceName} value={r.resourceName}>{r.resourceName} · {r.status}</option>)}</select></label>
      <label>Năm<input type="number" min="2019" max={new Date().getFullYear()} value={invoiceYear} onChange={e => setInvoiceYear(e.target.value)}/></label>
      <label>Tháng<select value={invoiceMonth} onChange={e => setInvoiceMonth(e.target.value)}>{months.map((m, i) => <option key={m} value={m}>Tháng {i + 1}</option>)}</select></label>
      <button disabled={busy || !invoiceSetup || !/^\d{4}$/.test(invoiceYear)} onClick={() => void loadInvoices()}>Xem hóa đơn</button>
    </div>{invoices && (invoices.length ? invoices.map((inv, i) => <p key={i}>Hóa đơn {inv.id || inv.resourceName} · {inv.totalAmountMicros == null ? "—" : Number(inv.totalAmountMicros) / 1e6} {inv.currencyCode} {inv.pdfUrl?.startsWith("https://") && <a href={inv.pdfUrl} target="_blank" rel="noreferrer">Mở PDF ↗</a>}</p>) : <p>Không có hóa đơn trong tháng đã chọn.</p>)}
      <small>Hóa đơn API thường áp dụng cho tài khoản thanh toán theo tháng và cần quyền thanh toán.</small></div>}
    {view === "billing" && canManage && mutationsEnabled && billingEnabled && <div>
      <button disabled={busy} onClick={() => void loadPaymentAccounts()}>Tải tài khoản thanh toán đủ điều kiện</button>
      {!!paymentAccounts.length && <form onSubmit={e => { e.preventDefault(); try {
        void prepareAccess("customers.billingSetups.mutate", { operation: { create: { paymentsAccount: operationResource(customerId, "paymentsAccounts", paymentAccount), startTimeType: "NOW" } } });
      } catch (err) { setError(String(err)); } }}><label>Tài khoản thanh toán<select required value={paymentAccount} onChange={e => setPaymentAccount(e.target.value)}><option value="">Chọn tài khoản</option>{paymentAccounts.map(a => <option key={a.resourceName} value={a.resourceName}>{a.paymentsAccountName || a.resourceName}</option>)}</select></label>
      <button disabled={busy}>Xem trước thiết lập</button></form>}
      <small>Thiết lập mới có thể thay đổi phương thức thanh toán. Google có thể yêu cầu phê duyệt.</small>
    </div>}
    {accountAction && <div><p>Kiểm tra nội dung trước khi gửi. Google có thể chỉ xác nhận khi nhận yêu cầu.</p><pre>{JSON.stringify(accountAction.body, null, 2)}</pre>
      <label>Nhập XÁC NHẬN {accountAction.method}<input value={confirmed} onChange={e => setConfirmed(e.target.value)}/></label>
      <button disabled={busy || confirmed !== `XÁC NHẬN ${accountAction.method}`} onClick={() => void submitAccess()}>Gửi thay đổi</button><button onClick={() => setAccountAction(null)}>Hủy</button></div>}
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
    {(view === "lists" || view === "budgets") && canManage && mutationsEnabled && !!rows.length && <label>Chiến dịch để gắn
      <select value={campaign} onChange={e => setCampaign(e.target.value)}><option value="">Chọn chiến dịch</option>{campaigns.map(c => <option key={c.resourceName} value={c.resourceName}>{c.name}</option>)}</select></label>}
    {experiment && <div><p>Thao tác này có thể kết thúc hoặc áp dụng kết quả thử nghiệm. Google sẽ kiểm tra khi gửi.</p>
      <label>Nhập XÁC NHẬN {experiment.method}<input value={confirmed} onChange={e => setConfirmed(e.target.value)}/></label>
      <button disabled={busy || confirmed !== `XÁC NHẬN ${experiment.method}`} onClick={() => void submitExperiment()}>Xác nhận gửi</button><button onClick={() => setExperiment(null)}>Hủy</button></div>}
    {pending && <div><p>Google đã kiểm tra hợp lệ. Xác nhận để gửi thay đổi.</p><details><summary>Chi tiết thay đổi</summary><pre>{JSON.stringify(pending, null, 2)}</pre></details><label>Nhập {phrase}<input value={confirmed} onChange={e => setConfirmed(e.target.value)}/></label><button disabled={busy || confirmed !== phrase} onClick={() => void submit()}>Gửi thay đổi</button><button onClick={() => setPending(null)}>Hủy</button></div>}
    {busy ? <p>Đang tải…</p> : !rows.length ? <p>{configured ? "Chưa có dữ liệu cho mục này." : "Chưa kết nối Google Ads."}</p> :
      <div style={{ overflowX: "auto" }}><table><thead><tr>{spec.columns.map(k => <th key={k}>{names[k] || k}</th>)}{["goals", "lists", "budgets", "assetLinks", "listLinks", "experiments", "access", "invitations"].includes(view) && canManage && mutationsEnabled && <th>Thao tác</th>}</tr></thead>
      <tbody>{rows.map((r, i) => { const data = r[spec.root] || {}; return <tr key={data.resourceName || i}>{spec.columns.map(k => <td key={k}>{show(data[k], k)}</td>)}
        {view === "goals" && canManage && mutationsEnabled && <td><button disabled={busy} onClick={() => { try { void change({ partialFailure: false, mutateOperations: [{ campaignConversionGoalOperation: googleGoalUpdate(customerId, data.resourceName, !data.biddable) }] }); } catch (e) { setError(String(e)); } }}>{data.biddable ? "Tắt tối ưu" : "Bật tối ưu"}</button></td>}
        {view === "lists" && canManage && mutationsEnabled && <td><button disabled={busy || !campaign || data.type !== "NEGATIVE_KEYWORDS"} onClick={() => { try { void change({ partialFailure: false, mutateOperations: [{ campaignSharedSetOperation: { create: { campaign: operationResource(customerId, "campaigns", campaign), sharedSet: operationResource(customerId, "sharedSets", data.resourceName), status: "ENABLED" } } }] }); } catch (e) { setError(String(e)); } }}>Gắn vào chiến dịch</button></td>}
        {view === "budgets" && canManage && mutationsEnabled && <td><button disabled={busy || !campaign} onClick={() => { try {
          void change({ partialFailure: false, mutateOperations: [{ campaignOperation: { update: { resourceName: operationResource(customerId, "campaigns", campaign), campaignBudget: operationResource(customerId, "campaignBudgets", data.resourceName) }, updateMask: "campaign_budget" } }] });
        } catch (e) { setError(String(e)); } }}>Gắn ngân sách</button></td>}
        {(view === "assetLinks" || view === "listLinks") && canManage && mutationsEnabled && <td><button disabled={busy} onClick={() => { try {
          const resource = operationResource(customerId, view === "assetLinks" ? "assetGroupAssets" : "campaignSharedSets", data.resourceName);
          void change({ partialFailure: false, mutateOperations: [view === "assetLinks" ? { assetGroupAssetOperation: { remove: resource } } : { campaignSharedSetOperation: { remove: resource } }] });
        } catch (e) { setError(String(e)); } }}>Gỡ liên kết</button></td>}
        {view === "experiments" && canManage && mutationsEnabled && <td>
          {data.status === "SETUP" && !arms.some(a => a.experiment === data.resourceName) && <button disabled={busy || !campaign} onClick={() => { try {
            const selected = campaigns.find(c => c.resourceName === campaign);
            if (selected?.advertisingChannelType !== (data.type === "SEARCH_CUSTOM" ? "SEARCH" : "DISPLAY")) throw new Error("Loại chiến dịch gốc phải khớp loại thử nghiệm.");
            void change(googleExperimentArms(customerId, data.resourceName, campaign, split));
          } catch (e) { setError(String(e)); } }}>Tạo hai nhánh</button>}
          {data.status === "SETUP" && arms.some(a => a.experiment === data.resourceName) && <button disabled={busy} onClick={() => void previewExperiment("schedule", data.resourceName)}>Lên lịch chạy</button>}
          <button disabled={busy || data.status !== "RUNNING"} onClick={() => void previewExperiment("end", data.resourceName)}>Kết thúc</button><button disabled={busy || data.status !== "RUNNING"} onClick={() => void previewExperiment("promote", data.resourceName)}>Áp dụng</button></td>}
        {view === "access" && canManage && mutationsEnabled && <td><button disabled={busy} onClick={() => { try { const resourceName = operationResource(customerId, "customerUserAccesses", data.resourceName); void prepareAccess("customers.customerUserAccesses.mutate", { operation: { update: { resourceName, accessRole: role }, updateMask: "accessRole" } }); } catch (e) { setError(String(e)); } }}>Đổi quyền</button>
          <button disabled={busy} onClick={() => { try { void prepareAccess("customers.customerUserAccesses.mutate", { operation: { remove: operationResource(customerId, "customerUserAccesses", data.resourceName) } }); } catch (e) { setError(String(e)); } }}>Thu hồi</button></td>}
        {view === "invitations" && canManage && mutationsEnabled && <td><button disabled={busy || data.invitationStatus !== "PENDING"} onClick={() => { try { void prepareAccess("customers.customerUserAccessInvitations.mutate", { operation: { remove: operationResource(customerId, "customerUserAccessInvitations", data.resourceName) } }); } catch (e) { setError(String(e)); } }}>Hủy lời mời</button></td>}</tr>; })}</tbody></table></div>}
  </section>;
}
