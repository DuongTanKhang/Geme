import { connection } from "next/server";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { CatalogLiveSync } from "./components/catalog-live-sync";
import { StorefrontCacheLifecycle } from "./components/storefront-cache-lifecycle";
import { StructuredData } from "./components/structured-data";
import { WishlistProvider } from "./components/wishlist-provider";
import { MarketingTracker } from "./components/marketing-tracker";
import { ChatgptMeasurement } from "./components/chatgpt-measurement";
import { Ga4Consent } from "./components/ga4-consent";
import { absoluteSiteUrl, getPublicSiteUrl } from "./lib/seo";
import "./globals.css";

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
  const nonce = (await headers()).get("x-nonce") || undefined;
  const organization = { "@context": "https://schema.org", "@type": "Organization", "@id": `${absoluteSiteUrl("/")}#organization`, name: "GEME", url: absoluteSiteUrl("/") };
  return (
    <html lang="vi">
      <body>
        <StructuredData value={organization} />
        <CatalogLiveSync />
        <StorefrontCacheLifecycle />
        <MarketingTracker />
        <ChatgptMeasurement nonce={nonce} />
        <Ga4Consent measurementId={process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || ""} nonce={nonce} />
        <WishlistProvider>{children}</WishlistProvider>
      </body>
    </html>
  );
}
