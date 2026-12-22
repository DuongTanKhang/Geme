import { NextResponse } from "next/server";
import { getStoreHomeRail } from "../../lib/store-api";

export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const kind = params.get("kind");
  const page = Number(params.get("page"));
  const snapshot = params.get("snapshot") || undefined;
  const scope = params.get("scope") || "all";
  if ((kind !== "new" && kind !== "suggested") || !Number.isSafeInteger(page) || page < 1 || page > 100000 ||
      !["all", "JEWELRY", "GEMSTONE"].includes(scope) || (kind === "new" && scope !== "all") ||
      (snapshot && !/^[0-9a-f-]{36}$/i.test(snapshot)) || (page > 1 && !snapshot)) {
    return NextResponse.json({ error: "Danh sách không hợp lệ." }, { status: 400 });
  }
  const result = await getStoreHomeRail(kind, page, snapshot, scope as "all" | "JEWELRY" | "GEMSTONE");
  return NextResponse.json(result.data || { error: "Không tải được danh sách sản phẩm." }, {
    status: result.status, headers: { "Cache-Control": "no-store" },
  });
}
