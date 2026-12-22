"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { measureChatgptEvent, updateChatgptPixel } from "../lib/chatgpt-measurement";
import { CHATGPT_ADS_CONSENT_KEY } from "../lib/chatgpt-ads-consent";

export function ChatgptMeasurement({ nonce }: { nonce?: string }) {
  const pathname = usePathname();
  const lastPath = useRef("");
  useEffect(() => {
    const sync = () => {
      const allowed = Boolean(pathname && (pathname === "/" || /^\/(san-pham|danh-muc|thanh-toan)(\/|$)/.test(pathname)));
      if (!updateChatgptPixel(nonce, allowed)) return;
      // Do not send account, checkout, admin or policy page identifiers.
      if (!pathname || !(/^\/$/.test(pathname) || /^\/(san-pham|danh-muc)(\/|$)/.test(pathname))) return;
      if (lastPath.current === pathname) return;
      lastPath.current = pathname;
      measureChatgptEvent("page_viewed", [{ id: pathname, content_type: "page" }]);
    };
    sync();
    window.addEventListener("geme:chatgpt-consent", sync);
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === CHATGPT_ADS_CONSENT_KEY) sync();
    };
    window.addEventListener("storage", onStorage);
    return () => { window.removeEventListener("geme:chatgpt-consent", sync); window.removeEventListener("storage", onStorage); };
  }, [pathname, nonce]);
  return null;
}
