import { NextRequest, NextResponse } from "next/server";
import { callGemeApi, getCustomerAccessToken } from "../../../lib/customer-session";

export async function GET(request: NextRequest) {
  const token = getCustomerAccessToken(request);
  if (!token) return NextResponse.json({ message: "Bạn chưa đăng nhập." }, { status: 401 });
  try {
    const upstream = await callGemeApi("/account/after-sales", token);
    if (!upstream.ok) {
      const payload = await upstream.json().catch(() => ({}));
      return NextResponse.json({ message: payload.message || "Không tải được yêu cầu hậu mãi." }, { status: upstream.status >= 500 ? 502 : upstream.status });
    }
    return NextResponse.json(await upstream.json(), { headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" } });
  } catch {
    return NextResponse.json({ message: "Dịch vụ hậu mãi hiện chưa kết nối được." }, { status: 503 });
  }
}
