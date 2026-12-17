"use client";
import { useCallback, useEffect, useState } from "react";
import styles from "./merchant-workspace.module.css";

type Request = (path: string, method?: string, body?: unknown) => Promise<any>;
type Row = Record<string, any>;
type Props = { section: "shipping" | "returns"; request: Request; merchantId: string | null; canManage: boolean; writesEnabled: boolean };
const initialTime = { minHandlingDays: 0, maxHandlingDays: 1, minTransitDays: 1, maxTransitDays: 3 };
const initialReturn = { uri: "", countries: "VN", type: "NUMBER_OF_DAYS_AFTER_DELIVERY", days: 1, defectiveOnly: false, exchange: false, mail: true, store: false, label: "" };
const errorMessage = (e: unknown) => e instanceof Error ? e.message : "Không thực hiện được yêu cầu. Vui lòng thử lại.";
const countries = (s: string) => s.split(",").map(x => x.trim().toUpperCase()).filter(Boolean);
const basicRate = (s: Row) => Array.isArray(s.rateGroups) && s.rateGroups.length === 1 && s.rateGroups[0]?.singleValue?.flatRate && !s.rateGroups[0]?.mainTable && !s.rateGroups[0]?.subtables?.length;
const basicTime = (s: Row) => !s.deliveryTime?.transitTimeTable && !s.deliveryTime?.warehouseBasedDeliveryTimes?.length;

export default function MerchantSettingsPanel({ section, request, merchantId, canManage, writesEnabled }: Props) {
  const [data, setData] = useState<Row | null>(null);
  const [policies, setPolicies] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState<Row | null>(null);
  const [pending, setPending] = useState<Row | null>(null);
  const [token, setToken] = useState("");
  const load = useCallback(async (pageToken = "") => {
    if (!merchantId) return;
    setLoading(true); setError("");
    try {
      const account = "accounts/" + merchantId;
      const result = await request("admin/marketing/gmc/api-preview", "POST", section === "shipping"
        ? { methodId: "accounts_v1.accounts.shippingSettings.getShippingSettings", pathParams: { name: account + "/shippingSettings" } }
        : { methodId: "accounts_v1.accounts.onlineReturnPolicies.list", pathParams: { parent: account }, queryParams: pageToken ? { pageToken } : {} });
      const payload = result.result || {};
      if (section === "shipping") setData(payload);
      else { setPolicies(old => pageToken ? [...old, ...(payload.onlineReturnPolicies || [])] : payload.onlineReturnPolicies || []); setToken(payload.nextPageToken || ""); }
    } catch (e) { setError(errorMessage(e)); }
    finally { setLoading(false); }
  }, [request, merchantId, section]);
  useEffect(() => { setDraft(null); setPending(null); setNotice(""); setData(null); setPolicies([]); setToken(""); void load(); }, [load]);
  const editable = canManage && writesEnabled;
  const startShipping = (index: number) => {
    const s = index < 0 ? {} : data?.services?.[index] || {};
    const t = s.deliveryTime || {};
    setError(""); setNotice("");
    setDraft({ index, etag: data?.etag, timeChanged: false, rateChanged: false, name: s.serviceName || "", active: s.active ?? true,
      countries: (s.deliveryCountries || ["VN"]).join(", "), currency: s.currencyCode || "VND",
      simpleTime: index < 0 || basicTime(s) ? { ...initialTime, ...Object.fromEntries(Object.keys(initialTime).map(k => [k, t[k] ?? initialTime[k as keyof typeof initialTime]])) } : null,
      flatRate: index < 0 ? 0 : basicRate(s) ? Number(s.rateGroups[0].singleValue.flatRate.amountMicros || 0) / 1e6 : null });
  };
  const preview = async (change: Row) => {
    setBusy(true); setError(""); setNotice("");
    try { await request("admin/marketing/gmc/settings-preview", "POST", change); setPending(change); }
    catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const save = async () => {
    if (!pending || !editable) return;
    setBusy(true); setError("");
    try {
      await request("admin/marketing/gmc/settings-save", "POST", { ...pending, confirmed: true });
      setPending(null); setDraft(null); setNotice("Đã gửi thay đổi lên Google. Dữ liệu có thể cần thời gian để cập nhật."); await load();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const update = (key: string, value: unknown) => setDraft(old => old ? { ...old, [key]: value } : old);
  const submit = () => {
    if (!draft) return;
    if (section === "shipping") void preview({ operation: "shipping.update", settings: { ...draft, countries: countries(draft.countries),
      simpleTime: draft.index < 0 || draft.timeChanged ? draft.simpleTime : null,
      flatRate: draft.index < 0 || draft.rateChanged ? draft.flatRate : null } });
    else void preview({ operation: "returns.create", settings: { ...draft, countries: countries(draft.countries), methods: [...(draft.mail ? ["BY_MAIL"] : []), ...(draft.store ? ["IN_STORE"] : [])] } });
  };
  return <section className={styles.workspace}><div className={styles.content}>
    <div className={styles.methodHeader}><div><h2>{section === "shipping" ? "Dịch vụ vận chuyển" : "Chính sách đổi trả"}</h2><p className={styles.friendlySubtitle}>Thông tin hiện được Google lưu cho tài khoản GEME.</p></div></div>
    <div className={styles.runActions}><button onClick={() => void load()} disabled={loading}>{loading ? "Đang tải…" : "Làm mới"}</button>
      <button className={styles.primary} disabled={!editable || loading || (section === "shipping" && !data?.etag)} onClick={() => { setError(""); setNotice(""); setPending(null); if (section === "shipping") startShipping(-1); else setDraft({ ...initialReturn }); }}>+ {section === "shipping" ? "Thêm dịch vụ" : "Tạo chính sách"}</button></div>
    {!editable && <p className={styles.notice}>{!canManage ? "Bạn chưa có quyền quản lý GMC." : "Máy chủ đang khóa thay đổi GMC. Quản trị viên kỹ thuật cần bật quyền ghi trước khi lưu."}</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}{notice && <p role="status" className={styles.notice}>{notice}</p>}
    {section === "shipping" && <div className={styles.settingsList}>{(data?.services || []).map((s: Row, i: number) => <article key={i}><div><strong>{s.serviceName}</strong><small>{s.active ? "Đang bật" : "Đang tắt"} · {(s.deliveryCountries || []).join(", ")} · {s.currencyCode}</small></div><button disabled={!editable} onClick={() => { setPending(null); startShipping(i); }}>Chỉnh sửa</button></article>)}
      {!loading && data && !data.services?.length && <p>Chưa có dịch vụ vận chuyển.</p>}</div>}
    {section === "returns" && <div className={styles.settingsList}>{policies.map((p, i) => <article key={p.name || i}><div><strong>{p.label || "Chính sách mặc định"}</strong><small>{(p.countries || []).join(", ")} · {p.policy?.type === "NUMBER_OF_DAYS_AFTER_DELIVERY" ? p.policy.days + " ngày sau khi nhận" : p.policy?.type === "NO_RETURNS" ? "Không nhận trả" : p.policy?.type === "LIFETIME_RETURNS" ? "Trọn đời" : "Chưa có thời hạn"}</small><small>{p.acceptDefectiveOnly ? "Chỉ nhận hàng lỗi" : "Xem điều kiện trên website"} · {p.acceptExchange ? "Có đổi hàng" : "Không đổi hàng"}</small></div><button disabled={!editable || !p.returnPolicyId} onClick={() => { setDraft(null); void preview({ operation: "returns.delete", policyId: p.returnPolicyId }); }}>Xóa</button></article>)}
      {!loading && !policies.length && <p>Chưa có chính sách được Google trả về.</p>}
      {token && <button onClick={() => void load(token)} disabled={loading}>Tải thêm</button>}</div>}
    {draft && !pending && <form className={styles.settingsForm} onSubmit={e => { e.preventDefault(); submit(); }}>
      <h3>{section === "shipping" ? draft.index < 0 ? "Thêm dịch vụ vận chuyển" : "Chỉnh dịch vụ vận chuyển" : "Tạo chính sách đổi trả"}</h3>
      {section === "shipping" ? <>
        <label>Tên dịch vụ<input required maxLength={100} value={draft.name} onChange={e => update("name", e.target.value)}/></label>
        <label className={styles.checkLabel}><input type="checkbox" checked={draft.active} onChange={e => update("active", e.target.checked)}/> Bật dịch vụ</label>
        {draft.index < 0 && <><label>Quốc gia giao hàng<input required value={draft.countries} onChange={e => update("countries", e.target.value)}/></label><label>Tiền tệ<input required value={draft.currency} onChange={e => update("currency", e.target.value.toUpperCase())}/></label></>}
        {draft.simpleTime && <div className={styles.settingsGrid}>{Object.entries({ minHandlingDays: "Xử lý tối thiểu", maxHandlingDays: "Xử lý tối đa", minTransitDays: "Giao tối thiểu", maxTransitDays: "Giao tối đa" }).map(([key, label]) => <label key={key}>{label} (ngày)<input type="number" required min={0} max={365} value={draft.simpleTime[key]} onChange={e => setDraft(old => old ? { ...old, timeChanged: true, simpleTime: { ...old.simpleTime, [key]: Number(e.target.value) } } : old)}/></label>)}</div>}
        {draft.flatRate != null && <label>Phí giao cố định ({draft.currency})<input type="number" required min={0} step="any" value={draft.flatRate} onChange={e => setDraft(old => old ? { ...old, rateChanged: true, flatRate: Number(e.target.value) } : old)}/></label>}
        {draft.simpleTime == null && <p>Lịch giao nâng cao được giữ nguyên.</p>}{draft.flatRate == null && <p>Biểu phí nâng cao được giữ nguyên.</p>}
      </> : <>
        <label>Liên kết chính sách trên website<input type="url" required placeholder="https://geme.vn/chinh-sach/doi-tra" value={draft.uri} onChange={e => update("uri", e.target.value)}/></label>
        <label>Quốc gia áp dụng<input required value={draft.countries} onChange={e => update("countries", e.target.value)}/></label>
        <label>Nhãn riêng (nếu có)<input maxLength={50} value={draft.label} onChange={e => update("label", e.target.value)}/></label>
        <label>Thời hạn<select value={draft.type} onChange={e => update("type", e.target.value)}><option value="NUMBER_OF_DAYS_AFTER_DELIVERY">Theo số ngày sau khi nhận</option><option value="NO_RETURNS">Không nhận trả</option><option value="LIFETIME_RETURNS">Trọn đời</option></select></label>
        {draft.type === "NUMBER_OF_DAYS_AFTER_DELIVERY" && <label>Số ngày<input type="number" min={1} max={365} required value={draft.days} onChange={e => update("days", Number(e.target.value))}/></label>}
        {draft.type !== "NO_RETURNS" && <>{[["mail","Gửi qua bưu điện"],["store","Trả tại cửa hàng"],["defectiveOnly","Chỉ nhận sản phẩm lỗi"],["exchange","Cho phép đổi hàng"]].map(([key, label]) => <label className={styles.checkLabel} key={key}><input type="checkbox" checked={!!draft[key]} onChange={e => update(key, e.target.checked)}/>{label}</label>)}</>}
      </>}
      <div className={styles.runActions}><button type="button" onClick={() => setDraft(null)}>Hủy</button><button className={styles.primary} disabled={busy}>Kiểm tra trước khi gửi</button></div>
    </form>}
    {pending && <div className={styles.settingsForm} role="alert"><h3>Xác nhận thay đổi</h3><p>{pending.operation === "returns.delete" ? "Chính sách này sẽ bị xóa khỏi Merchant Center." : "Thay đổi sẽ được gửi đến Merchant Center. Hãy kiểm tra thông tin trước khi lưu."}</p>
      {pending.settings && (pending.operation === "shipping.update" ? <div className={styles.settingsSummary}>
        <p><b>{pending.settings.name}</b> · {pending.settings.active ? "Bật" : "Tắt"}</p>
        {pending.settings.simpleTime && <p>Xử lý {pending.settings.simpleTime.minHandlingDays}–{pending.settings.simpleTime.maxHandlingDays} ngày · Giao {pending.settings.simpleTime.minTransitDays}–{pending.settings.simpleTime.maxTransitDays} ngày</p>}
        {pending.settings.flatRate != null && <p>Phí cố định {Number(pending.settings.flatRate).toLocaleString("vi-VN")} {pending.settings.currency}</p>}
        {pending.settings.index < 0 && <p>Quốc gia {pending.settings.countries.join(", ")}</p>}
      </div> : <div className={styles.settingsSummary}>
        <p>{pending.settings.uri} · {pending.settings.countries.join(", ")}</p>
        <p>{pending.settings.type === "NUMBER_OF_DAYS_AFTER_DELIVERY" ? pending.settings.days + " ngày sau khi nhận" : pending.settings.type === "NO_RETURNS" ? "Không nhận trả" : "Trọn đời"}</p>
        <p>{pending.settings.defectiveOnly ? "Chỉ nhận hàng lỗi" : "Không giới hạn riêng hàng lỗi"} · {pending.settings.exchange ? "Có đổi hàng" : "Không đổi hàng"}</p>
        {pending.settings.type !== "NO_RETURNS" && <p>{[pending.settings.mail ? "Qua bưu điện" : "", pending.settings.store ? "Tại cửa hàng" : ""].filter(Boolean).join(", ")}</p>}
        {pending.settings.label && <p>Nhãn: {pending.settings.label}</p>}
      </div>)}
      <div className={styles.runActions}><button onClick={() => { setPending(null); setError(""); }}>Quay lại</button><button className={styles.primary} disabled={busy || !editable} onClick={() => void save()}>{busy ? "Đang gửi…" : "Xác nhận và gửi"}</button></div></div>}
  </div></section>;
}
