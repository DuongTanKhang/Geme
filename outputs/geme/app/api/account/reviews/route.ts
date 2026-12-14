import { NextRequest, NextResponse } from "next/server";
import { callGemeApi, getCustomerAccessToken, isSameOriginRequest } from "../../../lib/customer-session";

export async function GET(request: NextRequest) {
  const token = getCustomerAccessToken(request);
  if (!token) return NextResponse.json({ message: "Bạn chưa đăng nhập." }, { status: 401 });
  try {
    const upstream = await callGemeApi("/account/reviews", token);
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return NextResponse.json({ message: payload.message || "Không tải được danh sách đánh giá." }, { status: upstream.status >= 500 ? 502 : upstream.status });
    return NextResponse.json(payload, { headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" } });
  } catch {
    return NextResponse.json({ message: "Dịch vụ đánh giá hiện chưa kết nối được." }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request, true)) return NextResponse.json({ message: "Yêu cầu không hợp lệ." }, { status: 403 });
  const token = getCustomerAccessToken(request);
  if (!token) return NextResponse.json({ message: "Bạn chưa đăng nhập." }, { status: 401 });
  try {
    const body = await request.json();
    const upstream = await callGemeApi("/account/reviews", token, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return NextResponse.json({ message: payload.message || "Không gửi được đánh giá." }, { status: upstream.status >= 500 ? 502 : upstream.status });
    return NextResponse.json(payload, { status: upstream.status, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ message: "Dịch vụ đánh giá hiện chưa kết nối được." }, { status: 503 });
  }
}
