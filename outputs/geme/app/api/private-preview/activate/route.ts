import { NextRequest, NextResponse } from "next/server";
import { canActivateFrom, previewCookie, privatePreviewBase, privatePreviewHeaders, privatePreviewPaths } from "../../../lib/private-preview";
export const dynamic = "force-dynamic";
const fail = (status: number) => new Response("Không thể kích hoạt xem trước. Hãy mở lại từ Admin.", { status, headers: privatePreviewHeaders });
export async function POST(request: NextRequest) {
  if (!canActivateFrom(request.headers.get("origin"))) return fail(403);
  if (Number(request.headers.get("content-length") || 0) > 512) return fail(413);
  try {
    const text = await request.text();
    if (text.length > 512 || !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) return fail(400);
    const code = new URLSearchParams(text).get("code");
    if (!code || !/^[A-Za-z0-9_-]{43}$/.test(code)) return fail(400);
    const upstream = await fetch(privatePreviewBase() + "/private-preview/exchange", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }), cache: "no-store", signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok) return fail(403);
    const result = await upstream.json() as { session: string; feature: string; path: string; expiresIn: number };
    if (!/^[A-Za-z0-9_-]{43}$/.test(result.session) || !Object.hasOwn(privatePreviewPaths,result.feature) || result.path !== privatePreviewPaths[result.feature] || !Number.isSafeInteger(result.expiresIn) || result.expiresIn <= 0) return fail(502);
    // Relative Location avoids trusting forwarded host headers.
    const response = new NextResponse(null, { status: 303, headers: { ...privatePreviewHeaders, Location: result.path } });
    response.cookies.set(previewCookie, result.session, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: Math.min(28800, result.expiresIn) });
    return response;
  } catch { return fail(503); }
}
