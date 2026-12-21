import { NextRequest, NextResponse } from "next/server";
import { callGemeApi, getCustomerAccessToken, isSameOriginRequest } from "../../../lib/customer-session";

export async function PATCH(request: NextRequest) {
  if (!isSameOriginRequest(request, true)) return NextResponse.json({ message: "Yêu cầu không hợp lệ." }, { status: 403 });
  const token = getCustomerAccessToken(request);
  if (!token) return NextResponse.json({ message: "Bạn chưa đăng nhập." }, { status: 401 });
  try {
    const body = await request.json();
    if (typeof body.consent !== "boolean") return NextResponse.json({ message: "Lựa chọn không hợp lệ." }, { status: 400 });
    const upstream = await callGemeApi("/account/google-ads-consent", token, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ consent: body.consent }),
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return NextResponse.json({ message: "Không lưu được lựa chọn." }, { status: upstream.status >= 500 ? 502 : upstream.status });
    return NextResponse.json(payload, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ message: "Dịch vụ tài khoản hiện chưa kết nối được." }, { status: 503 });
  }
}
