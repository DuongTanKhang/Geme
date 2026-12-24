import { getStoreSiteSettings } from "../lib/store-api";
import { googleMapsForAddress } from "../lib/google-maps";

type FooterLink = { label: string; href: string };

const defaults = {
  brandDescription: "",
  address: "",
  phone: "",
  email: "",
  openingHours: "",
  aboutLinks: [] as FooterLink[],
  supportLinks: [] as FooterLink[],
  socialLinks: [] as FooterLink[],
  paymentMethods: [] as string[],
  copyright: "",
};

function links(value: unknown, fallback: FooterLink[]) {
  return Array.isArray(value) ? value.filter((item): item is FooterLink => Boolean(item && typeof item === "object" && "label" in item)).map((item) => ({ label: String(item.label), href: String(item.href || "#") })) : fallback;
}

function normalizeTermsLink(items: FooterLink[]) {
  const isTerms = (item: FooterLink) => item.label.normalize("NFC").trim().toLocaleLowerCase("vi") === "điều khoản sử dụng";
  const href = "/chinh-sach/dieu-khoan-su-dung";
  if (!items.some(isTerms)) return [...items, { label: "Điều khoản sử dụng", href }];
  return items.map(item => isTerms(item) && item.href === "/ve-geme" ? { ...item, href } : item);
}

function FooterSocialIcon({ label }: { label: string }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const platform = label.toLocaleLowerCase("vi");
  if (platform.includes("instagram")) return <svg {...common}><rect x="3.2" y="3.2" width="17.6" height="17.6" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.7" cy="6.5" r=".8" fill="currentColor" stroke="none" /></svg>;
  if (platform.includes("facebook")) return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.7 21v-8h2.7l.4-3.1h-3.1v-2c0-.9.3-1.5 1.6-1.5H17V3.6c-.3 0-1.3-.1-2.4-.1-2.4 0-4 1.5-4 4.2v2.2H8V13h2.7v8h3Z" /></svg>;
  if (platform.includes("tiktok")) return <svg {...common}><path d="M14 3v11.2a3.8 3.8 0 1 1-3.1-3.7" /><path d="M14 5c1 2.2 2.7 3.5 5 3.8" /></svg>;
  if (platform.includes("youtube")) return <svg {...common}><rect x="2.7" y="5" width="18.6" height="14" rx="4" /><path d="m10 9 5.2 3-5.2 3V9Z" fill="currentColor" stroke="none" /></svg>;
  return <span aria-hidden="true">{label.slice(0, 1).toLocaleUpperCase("vi")}</span>;
}

export async function SiteFooter({ variant = "default", showLocationMap = true, useCheckoutPaymentMethods = false }: { variant?: "default" | "catalog" | "contact" | "journal"; showLocationMap?: boolean; useCheckoutPaymentMethods?: boolean }) {
  const { settings } = await getStoreSiteSettings();
  const saved: Record<string, unknown> = settings.footerContent && typeof settings.footerContent === "object" ? settings.footerContent : {};
  const publicFooter = { ...saved };
  delete publicFooter.businessName;
  delete publicFooter.taxId;
  const footer = { ...defaults, ...publicFooter } as typeof defaults & Record<string, unknown>;
  const aboutLinks = normalizeTermsLink(links(saved.aboutLinks, []));
  const supportLinks = links(saved.supportLinks, []);
  const socialLinks = links(saved.socialLinks, []).filter((item) => {
    if (!/^https?:\/\//i.test(item.href) || /facebook|^fb$/i.test(item.label.trim())) return false;
    try {
      return !/(^|\.)(facebook\.com|fb\.com)$/i.test(new URL(item.href).hostname);
    } catch {
      return false;
    }
  });
  const qr = settings.bankQr;
  const qrReady = Boolean(qr?.enabled && /^[a-z0-9.-]{2,20}$/i.test(qr.bankCode.trim()) && /^[0-9]{6,20}$/.test(qr.accountNumber.trim()) && qr.accountName.trim());
  const paymentMethods = useCheckoutPaymentMethods
    ? ["COD", ...(qrReady ? ["VietQR"] : [])]
    : Array.isArray(saved.paymentMethods) ? saved.paymentMethods.map(String) : [];
  const background = String(saved.backgroundImageUrl || "");
  const address = typeof saved.address === "string" ? saved.address.trim() : "";
  const configuredMap = googleMapsForAddress(address);
  const map = configuredMap || googleMapsForAddress("Thành phố Hồ Chí Minh, Việt Nam");

  const footerClass = variant === "catalog" ? " site-footer--catalog" : variant === "contact" ? " site-footer--contact" : variant === "journal" ? " site-footer--journal" : "";

  return <footer className={`site-footer${footerClass}`} style={variant !== "default" || !background ? undefined : { backgroundImage: `linear-gradient(90deg, rgb(249 248 245 / 96%), rgb(249 248 245 / 90%)), url("${background}")` }}>
    <div className="footer-main content-width">
      <div className="footer-brand"><a className="footer-wordmark" href="/">{saved.logoImageUrl ? <img src={String(saved.logoImageUrl)} alt="GEME"/> : <><span>✦</span> GEME</>}</a><div>{String(footer.brandDescription)}</div>{address && <small>{address}</small>}{!showLocationMap && configuredMap?.directionsUrl && <a href={configuredMap.directionsUrl} target="_blank" rel="noopener noreferrer">Chỉ đường ↗</a>}{footer.phone && <a href={`tel:${String(footer.phone).replace(/[^+\d]/g, "")}`}>{String(footer.phone)}</a>}{footer.email && <a href={`mailto:${String(footer.email)}`}>{String(footer.email)}</a>}{footer.openingHours && <small>{String(footer.openingHours)}</small>}</div>
      <div className="footer-column"><strong>VỀ GEME</strong>{aboutLinks.map((item, index) => <a key={`about-${index}`} href={item.href}>{item.label}</a>)}</div>
      <div className="footer-column"><strong>HỖ TRỢ KHÁCH HÀNG</strong>{supportLinks.map((item, index) => <a key={`support-${index}`} href={item.href}>{item.label}</a>)}</div>
      <div className="footer-connect" id="lien-he"><strong>KẾT NỐI VỚI GEME</strong>{socialLinks.length > 0 && <div className="socials">
        {socialLinks.map((item, index) => <a key={"social-" + index} href={item.href} aria-label={item.label} target="_blank" rel="noreferrer"><FooterSocialIcon label={item.label} /></a>)}
      </div>}{variant !== "journal" && <form className="newsletter"><input type="email" placeholder="Nhập email của bạn" aria-label="Email nhận tin" /><button aria-label="Đăng ký nhận tin" type="button">→</button></form>}<div className="footer-payments" aria-label="Phương thức thanh toán">{paymentMethods.map((item, index) => <span key={`${item}-${index}`}>{item}</span>)}</div>
        <a className="footer-dmca-badge" href="https://www.dmca.com/Protection/Status.aspx?id=7da20f75-2bb1-4877-b900-3cb3b6ed978b&refurl=https%3A%2F%2Fgeme.vn%2F" target="_blank" rel="noopener noreferrer">
          <img src="https://images.dmca.com/Badges/dmca_protected_sml_120n.png?ID=7da20f75-2bb1-4877-b900-3cb3b6ed978b" alt="DMCA Protected" width="120" />
        </a>
      </div>
    </div>
    {showLocationMap && map && <section className="footer-location content-width" aria-label="Bản đồ cửa hàng GEME">
      <div className="footer-location-heading"><div><strong>{configuredMap ? "VỊ TRÍ GEME" : "BẢN ĐỒ KHU VỰC"}</strong><p>{address || "Đang cập nhật"}</p></div></div>
      <iframe title="Bản đồ địa chỉ GEME" src={map.embedUrl} loading="lazy" referrerPolicy="no-referrer-when-downgrade" />
    </section>}
    <div className="footer-bottom content-width"><span>{String(footer.copyright)}</span><span>Natural Gemstones <i>·</i> Fine Jewelry <i>·</i> For You</span></div>
  </footer>;
}
