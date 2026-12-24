"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
export function CollectionPreviewBridge({ children }: { children: ReactNode }) {
  useEffect(()=>{
    if (window.parent===window) return;
    const origins=new Set(["https://geme.vn","https://admin.geme.vn"]);
    for (const raw of (process.env.NEXT_PUBLIC_COLLECTION_ADMIN_ORIGINS || "").split(",")) {
      try { const u=new URL(raw.trim()); if (u.protocol==="https:" || (process.env.NODE_ENV!=="production" && u.protocol==="http:" && ["localhost","127.0.0.1"].includes(u.hostname))) origins.add(u.origin); } catch {}
    }
    if (process.env.NODE_ENV!=="production") { origins.add("http://localhost:3001"); origins.add("http://127.0.0.1:3001"); }
    for(const origin of origins) window.parent.postMessage({type:"geme:collection-preview-ready"},origin);
    let parentOrigin="";
    const receive=(event:MessageEvent)=>{
      if (event.source!==window.parent || !origins.has(event.origin) || event.data?.type!=="geme:select-collection-block" || typeof event.data.id!=="string" || !/^[0-9a-f-]{36}$/i.test(event.data.id)) return;
      parentOrigin=event.origin;
      document.querySelectorAll("[data-collection-block]").forEach(el=>el.classList.toggle("collection-preview-selected",el.getAttribute("data-collection-block")===event.data.id));
      document.querySelector('[data-collection-block="'+event.data.id+'"]')?.scrollIntoView({block:"nearest",behavior:"auto"});
    };
    const click=(event:MouseEvent)=>{
      const id=(event.target as Element).closest("[data-collection-block]")?.getAttribute("data-collection-block");
      if (id && parentOrigin) window.parent.postMessage({type:"geme:collection-block-click",id},parentOrigin);
    };
    window.addEventListener("message",receive);document.addEventListener("click",click,true);
    return()=>{window.removeEventListener("message",receive);document.removeEventListener("click",click,true);};
  },[]);
  return <CollectionPreviewGuard>{children}</CollectionPreviewGuard>;
}
export function CollectionPreviewGuard({ children }: { children: ReactNode }) {
  return <div onClickCapture={e=>{
    const target=e.target as Element;
    if (target.closest(".collection-rail-controls button") || target.closest(".collection-look-rotation .collection-look-controls button[data-rotation-control]")) return;
    if (target.closest("a,button,form")) { e.preventDefault(); e.stopPropagation(); }
  }} onSubmitCapture={e=>e.preventDefault()}>{children}</div>;
}
export function CollectionRail({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (direction: number) => { const el=ref.current; if (el) el.scrollBy({left:direction*(el.firstElementChild?.getBoundingClientRect().width || 250),behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"}); };
  return <div className="collection-rail-wrap"><div className="collection-rail" ref={ref}>{children}</div><div className="collection-rail-controls"><button type="button" onClick={()=>move(-1)} aria-label="Sản phẩm trước">‹</button><button type="button" onClick={()=>move(1)} aria-label="Sản phẩm tiếp">›</button></div></div>;
}
export function CollectionVideo({url,poster,autoplay}: {url:string;poster?:string;autoplay:boolean}) {
  const ref=useRef<HTMLVideoElement>(null);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    const video=ref.current;if(!video)return;
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    let visible=false;
    const update=()=>{
      if(visible)setReady(true);
      if(visible && ready && autoplay && !motion.matches && !document.hidden)void video.play().catch(()=>{});
      else if(autoplay)video.pause();
    };
    const observer=new IntersectionObserver(entries=>{visible=entries[0]?.isIntersecting || false;update();},{rootMargin:"150px"});
    observer.observe(video);motion.addEventListener("change",update);document.addEventListener("visibilitychange",update);
    return()=>{observer.disconnect();motion.removeEventListener("change",update);document.removeEventListener("visibilitychange",update);video.pause();};
  },[autoplay,ready]);
  return <video ref={ref} className="collection-video" controls muted playsInline preload="none" poster={poster} src={ready?url:undefined}/>;
}
