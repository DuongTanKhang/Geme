import { AuthPage } from "../components/account-pages";
import { SiteFooter } from "../components/site-footer";
import { SiteHeader } from "../components/site-header";
import { getStoreBanner, getStorePolicy, getStoreRegistrationPrivacyPolicy, getStoreSiteSettings } from "../lib/store-api";

export const metadata: Metadata = { title: "Đăng ký", robots: { index: false, follow: false } };

export default async function RegisterPage() {
  const [{ settings }, { policy: privacyPolicy }, { policy: terms }] = await Promise.all([getStoreSiteSettings(), getStoreRegistrationPrivacyPolicy(), getStorePolicy("dieu-khoan-su-dung")]);
  const bannerImage = getStoreBanner(settings, "Đăng nhập - Banner", "/assets/category-jewelry-final.jpg");
  return <><SiteHeader /><AuthPage mode="register" bannerImage={bannerImage} privacyPolicy={privacyPolicy} termsPublished={terms?.status === "PUBLISHED"} /><SiteFooter /></>;
}
import type { Metadata } from "next";
