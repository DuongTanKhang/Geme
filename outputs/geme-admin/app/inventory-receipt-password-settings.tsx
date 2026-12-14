"use client";

import { FormEvent, useEffect, useState } from "react";

type ApiRequest = (path: string, method?: string, body?: unknown, extraHeaders?: Record<string, string>) => Promise<unknown>;
type PasswordStatus = { configured: boolean; updatedAt?: string | null };

export default function InventoryReceiptPasswordSettings({ request }: { request: ApiRequest }) {
  const [status, setStatus] = useState<PasswordStatus | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void request("inventory/receipt-password").then((result) => {
      if (active) setStatus(result as PasswordStatus);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Không đọc được trạng thái mật khẩu.");
    });
    return () => { active = false; };
  }, [request]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMessage("");
    setError("");
    if (newPassword.length < 12 || newPassword.length > 128) {
      setError("Mật khẩu phải dài từ 12 đến 128 ký tự.");
      return;
    }
    if (newPassword !== confirmation) {
      setError("Mật khẩu xác nhận chưa khớp.");
      return;
    }
    setBusy(true);
    try {
      const result = await request("inventory/receipt-password", "PATCH", { currentPassword, newPassword, confirmation }) as PasswordStatus;
      setStatus(result);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmation("");
      setMessage("Đã lưu mật khẩu chốt phiếu nhập. Mật khẩu được lưu dạng mã hóa.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể lưu mật khẩu chốt phiếu.");
    } finally {
      setBusy(false);
    }
  };

  return <section className="panel setting-card inventory-receipt-password-card">
    <h2>Mật khẩu chốt phiếu nhập kho</h2>
    <p>Admin phải xác nhận mật khẩu này khi hoàn tất phiếu nhập. Nhập đúng mật khẩu mới ghi phiếu và cập nhật tồn kho.</p>
    <div className="notice-card"><span className={`activity-icon ${status?.configured ? "" : "amber"}`}>{status?.configured ? "✓" : "!"}</span><span>{status?.configured ? "Đã thiết lập" : status ? "Chưa thiết lập" : "Đang kiểm tra…"}<small>{status?.configured ? "Mật khẩu không hiển thị lại trên trang. Khi đổi, cần nhập mật khẩu hiện tại." : "Tạo mật khẩu trước khi chốt phiếu nhập đầu tiên."}</small></span></div>
    <form onSubmit={(event) => void save(event)}>
      {status?.configured && <label className="field"><span>Mật khẩu hiện tại</span><input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required/></label>}
      <label className="field"><span>{status?.configured ? "Mật khẩu mới" : "Tạo mật khẩu"}</span><input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required/><small>Từ 12 đến 128 ký tự.</small></label>
      <label className="field"><span>Nhập lại mật khẩu</span><input type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirmation} onChange={(event) => setConfirmation(event.target.value)} required/></label>
      {error && <p className="inventory-receipt-password-error" role="alert">{error}</p>}
      {message && <p className="inventory-receipt-password-success" role="status">{message}</p>}
      <div className="settings-actions"><button className="button button-primary" type="submit" disabled={busy || !status}>{busy ? "Đang lưu…" : status?.configured ? "Đổi mật khẩu" : "Tạo mật khẩu"}</button></div>
    </form>
  </section>;
}
