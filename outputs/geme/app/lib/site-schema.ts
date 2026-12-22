import type { StoreSiteSettings } from "./store-api.ts";
import { absolutePublicImageUrl, absoluteSiteUrl } from "./seo.ts";

function publicText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function createSiteStructuredData(settings: StoreSiteSettings) {
  const footer = settings.footerContent && typeof settings.footerContent === "object" ? settings.footerContent : {};
  const home = absoluteSiteUrl("/");
  const organizationId = `${home}#organization`;
  const logo = absolutePublicImageUrl(publicText(footer.logoImageUrl));
  const email = publicText(footer.email);
  const phone = publicText(footer.phone);
  const address = publicText(footer.address);
  const socialLinks = Array.isArray(footer.socialLinks) ? footer.socialLinks : [];
  const sameAs = socialLinks.flatMap((link: unknown) => {
    const href = link && typeof link === "object" && "href" in link ? publicText(link.href) : "";
    try {
      const url = new URL(href);
      return url.protocol === "https:" ? [url.toString()] : [];
    } catch { return []; }
  });
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "OnlineStore", "@id": organizationId, name: "GEME", url: home,
        ...(logo ? { logo } : {}),
        ...(email ? { email } : {}),
        ...(phone ? { telephone: phone } : {}),
        ...(address ? { address: { "@type": "PostalAddress", streetAddress: address } } : {}),
        ...(sameAs.length ? { sameAs: [...new Set(sameAs)] } : {}),
      },
      { "@type": "WebSite", "@id": `${home}#website`, url: home, name: "GEME", inLanguage: "vi", publisher: { "@id": organizationId } },
    ],
  };
}
