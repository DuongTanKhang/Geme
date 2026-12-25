import { NextRequest, NextResponse } from "next/server";
import { previewCookie, previewSessionHeaders, privatePreviewBase, privatePreviewHeaders } from "../../../lib/private-preview";
export const dynamic = "force-dynamic";
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  const allowed = process.env.NODE_ENV === "production" ? (process.env.GEME_PRIVATE_PREVIEW_STOREFRONT_ORIGIN || "https://geme.vn") : request.nextUrl.origin;
  if (origin !== allowed) return new Response(null, { status: 403, headers: privatePreviewHeaders });
  try {
    const upstream = await fetch(privatePreviewBase() + "/private-preview/revoke", { method: "POST", headers: await previewSessionHeaders(), cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!upstream.ok) throw new Error();
  } catch { return new Response("Chưa thể thu hồi phiên. Hãy thử lại hoặc thu hồi từ Admin.", { status: 503, headers: privatePreviewHeaders }); }
  const response = new NextResponse(null, { status: 303, headers: { ...privatePreviewHeaders, Location: "/" } });
  response.cookies.set(previewCookie, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 0 });
  return response;
}
