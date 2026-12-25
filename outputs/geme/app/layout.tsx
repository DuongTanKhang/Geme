import { connection } from "next/server";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { CatalogLiveSync } from "./components/catalog-live-sync";
import { StorefrontCacheLifecycle } from "./components/storefront-cache-lifecycle";
import { WishlistProvider } from "./components/wishlist-provider";
import { MarketingTracker } from "./components/marketing-tracker";
import { ChatgptMeasurement } from "./components/chatgpt-measurement";
import { Ga4Consent } from "./components/ga4-consent";
import { getPublicSiteUrl } from "./lib/seo";
import "./globals.css";
import "./collections.css";

export const metadata: Metadata = {
  metadataBase: getPublicSiteUrl(),
  title: { default: "GEME — Đá quý tự nhiên, dấu ấn riêng", template: "%s | GEME" },
  description: "Trang sức đá quý tự nhiên, tinh tế và độc bản từ GEME.",
  icons: { icon: "/geme-favicon-transparent.png", shortcut: "/geme-favicon-transparent.png" },
  verification: { google: "EbQhwQJeGomGzp5D7QteZA53wNabo7d_sNnkfJkKZyY" },
  openGraph: {
    type: "website",
    siteName: "GEME",
    locale: "vi_VN",
    title: "GEME — Đá quý tự nhiên, dấu ấn riêng",
    description: "Trang sức đá quý tự nhiên, tinh tế và độc bản từ GEME.",
  },
  twitter: { card: "summary_large_image", title: "GEME — Đá quý tự nhiên, dấu ấn riêng", description: "Trang sức đá quý tự nhiên, tinh tế và độc bản từ GEME." },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  await connection(); // Per-request CSP nonce; explicit data caches remain available.
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") || undefined;
  const preview = requestHeaders.get("x-geme-collection-preview") === "1" || requestHeaders.get("x-geme-private-preview") === "1";
  return (
    <html lang="vi" suppressHydrationWarning>
      <body>
        {!preview && <>
          <CatalogLiveSync />
          <StorefrontCacheLifecycle />
          <MarketingTracker />
          <ChatgptMeasurement nonce={nonce} />
          <Ga4Consent measurementId={process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || ""} nonce={nonce} />
        </>}
        <WishlistProvider preview={preview}>{children}</WishlistProvider>
      </body>
    </html>
  );
}
