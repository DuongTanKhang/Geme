"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./admin-global-search.module.css";

export type GlobalSearchResult = {
  type: "product" | "order" | "customer";
  id: string;
  key: string;
  title: string;
  subtitle: string;
  kind?: string;
};

const groups = [
  { type: "product", label: "Sản phẩm" },
  { type: "order", label: "Đơn hàng" },
  { type: "customer", label: "Khách hàng" },
] as const;

export default function AdminGlobalSearch({ request, onSelect }: {
  request: (path: string) => Promise<unknown>;
  onSelect: (result: GlobalSearchResult) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [active, setActive] = useState(-1);
  const container = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const term = query.trim();

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setResults([]);
    setActive(-1);
    if (term.length < 2 || !open) {
      setState("idle");
      return;
    }
    setState("loading");
    const timer = window.setTimeout(() => {
      void request("admin/search?q=" + encodeURIComponent(term)).then((data) => {
        if (!cancelled) {
          setResults(Array.isArray(data) ? data as GlobalSearchResult[] : []);
          setState("ready");
        }
      }).catch(() => { if (!cancelled) setState("error"); });
    }, 300);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [term, open, request]);

  const select = (result: GlobalSearchResult) => {
    setOpen(false);
    setQuery("");
    input.current?.blur();
    onSelect(result);
  };

  return <div className={styles.container} ref={container} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }}>
    <label className="global-search">
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
      <input ref={input} type="search" value={query} placeholder="Tìm kiếm sản phẩm, đơn hàng, khách hàng..."
        aria-label="Tìm kiếm toàn bộ quản trị" role="combobox" aria-expanded={open && term.length >= 2}
        aria-controls="admin-search-results" aria-autocomplete="list"
        aria-activedescendant={active >= 0 && open ? "admin-search-option-" + active : undefined}
        onFocus={() => setOpen(true)}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onKeyDown={(event) => {
          if (event.key === "Escape") { setOpen(false); setActive(-1); }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            if (!results.length) return;
            event.preventDefault(); setOpen(true);
            setActive((index) => event.key === "ArrowDown" ? (index + 1) % results.length : (index <= 0 ? results.length - 1 : index - 1));
          }
          if (event.key === "Enter" && open && active >= 0 && results[active]) {
            event.preventDefault(); select(results[active]);
          }
        }}/>
    </label>
    {open && term.length >= 2 && <div className={styles.dropdown} id="admin-search-results" role="listbox" aria-label="Kết quả tìm kiếm">
      {state === "loading" && <p className={styles.message} role="status">Đang tìm kiếm…</p>}
      {state === "error" && <p className={styles.message} role="status">Không tải được kết quả. Hãy thử nhập lại từ khóa.</p>}
      {state === "ready" && !results.length && <p className={styles.message}>Không tìm thấy kết quả trong phạm vi được cấp quyền.</p>}
      {state === "ready" && groups.map((group) => {
        const items = results.filter((item) => item.type === group.type);
        return items.length > 0 && <div key={group.type} role="group" aria-label={group.label}>
          <div className={styles.group}>{group.label}</div>
          {items.map((item) => {
            const index = results.indexOf(item);
            return <button key={item.type + item.id} id={"admin-search-option-" + index} type="button" role="option"
              aria-selected={active === index} className={styles.option} onMouseEnter={() => setActive(index)}
              onMouseDown={(event) => event.preventDefault()} onClick={() => select(item)}>
              <strong>{item.title}</strong><small>{item.subtitle}</small>
            </button>;
          })}
        </div>;
      })}
    </div>}
  </div>;
}
