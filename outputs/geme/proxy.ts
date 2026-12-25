import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { collectionVisibility, isCollectionPath } from "./app/lib/collection-visibility";
import { contentSecurityPolicy } from "./security/csp";

export async function proxy(request: NextRequest) {
  const nonce = randomBytes(24).toString("base64");
  const preview = /^\/collections-preview\/[A-Za-z0-9_-]{43}$/.test(request.nextUrl.pathname);
  const privatePage = isCollectionPath(request.nextUrl.pathname) && await collectionVisibility() !== "public";
  const policy = contentSecurityPolicy(nonce, process.env, preview);
  const headers = new Headers(request.headers);
  // Overwrite supplied values; only this server may choose a nonce/policy.
  headers.set("x-nonce", nonce);
  headers.set("x-geme-private-preview", privatePage ? "1" : "0");
  headers.set("x-geme-collection-preview", preview ? "1" : "0");
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  if (privatePage) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  if (!preview) response.headers.set("X-Frame-Options", "DENY");
  else response.headers.set("Referrer-Policy", "no-referrer");
  // HTML/RSC with a nonce must never be reused for another document.
  response.headers.set("Cache-Control", "private, no-store");
  response.headers.set("CDN-Cache-Control", "no-store");
  response.headers.set("Surrogate-Control", "no-store");
  return response;
}

export const config = {
  matcher: ["/((?!api(?:/|$)|_next/static|_next/image|media(?:/|$)|assets(?:/|$)|geme-assets(?:/|$)|geme-images(?:/|$)|images(?:/|$)|fonts(?:/|$)|favicon.ico|robots.txt|sitemap\\.xml$|sitemap-.*\\.xml$).*)"],
};
