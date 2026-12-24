"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { normalizeLookRotation, type LookRotation, type Media } from "../lib/collection-contract";
import { lookGroupIndices, uniqueLookItems } from "../lib/collection-look-groups";
import type { LookContext, LookPool } from "../lib/collections-api";
import type { StoreProduct, StorePromotion } from "../lib/store-api";
import { StoreProductCard } from "./store-product-grid";

type Hotspot = { productId:string; x:number; y:number; href:string; name:string };
export function CollectionLookMedia({children,media,hotspots}: {children:ReactNode;media?:Media;hotspots:Hotspot[]}) {
  const ref=useRef<HTMLDivElement>(null);
  const [points,setPoints]=useState<Array<{left:number;top:number;spot:Hotspot}>>([]);
  useEffect(()=>{
    const box=ref.current, img=box?.querySelector("img");
    if(!box || !img || !media) return;
    const measure=()=>{
      const w=box.clientWidth,h=box.clientHeight,nw=img.naturalWidth,nh=img.naturalHeight;
      if(!w || !h || !nw || !nh) {setPoints([]);return;}
      const scale=(media.fit==="contain"?Math.min:Math.max)(w/nw,h/nh);
      const rw=nw*scale,rh=nh*scale,dx=(w-rw)*media.focusX/100,dy=(h-rh)*media.focusY/100;
      setPoints(hotspots.flatMap(spot=>{
        const left=dx+rw*spot.x/100,top=dy+rh*spot.y/100;
        return left>=0 && left<=w && top>=0 && top<=h ? [{left,top,spot}] : [];
      }));
    };
    const observer=new ResizeObserver(measure);observer.observe(box);
    img.addEventListener("load",measure);measure();
    return()=>{observer.disconnect();img.removeEventListener("load",measure);};
  },[media,hotspots]);
  return <div className="collection-look-media" ref={ref}>{children}
    {points.map(({left,top,spot})=><a className="collection-hotspot" key={spot.productId} style={{left,top}} href={spot.href} aria-label={spot.name}>+</a>)}
  </div>;
}

type PoolState = { items:Map<number,StoreProduct>; total:number };
export function CollectionLookRotation({blockId,revision,context,rotation,initialProducts,pool,promotions,variant="look",display,heading}: {
  blockId:string;revision:number;context?:LookContext;rotation?:LookRotation;
  initialProducts:StoreProduct[];pool?:LookPool;promotions:StorePromotion[];
  variant?:"look"|"feature"; display?:{showPrice:boolean;showWishlist:boolean;showQuickAdd:boolean}; heading?:ReactNode;
}) {
  const settings=normalizeLookRotation(rotation), k=settings.visibleCount;
  const router=useRouter();
  const initial=uniqueLookItems(initialProducts);
  const pageSize=pool?.pageSize || 24;
  const [data,setData]=useState<PoolState>(()=>({items:new Map(initial.map((p,i)=>[i,p])),total:pool?.total ?? initial.length}));
  const dataRef=useRef(data), root=useRef<HTMLDivElement>(null);
  const pending=useRef(new Map<number,Promise<boolean>>()), requests=useRef(new Set<AbortController>());
  const retryDirection=useRef(1);
  const failures=useRef(0);
  const alive=useRef(true), busy=useRef(false), transitionTimer=useRef<number|undefined>(undefined);
  const touchTimer=useRef<number|undefined>(undefined);
  const [group,setGroup]=useState(0), [phase,setPhase]=useState<"idle"|"out"|"in">("idle");
  const [inView,setInView]=useState(false), [hidden,setHidden]=useState(false), [reduced,setReduced]=useState(false);
  const [hover,setHover]=useState(false), [focus,setFocus]=useState(false), [touch,setTouch]=useState(false);
  const [picker,setPicker]=useState(false), [userPaused,setUserPaused]=useState(false);
  const [error,setError]=useState(false), [announcement,setAnnouncement]=useState("");
  const [retryAttempt,setRetryAttempt]=useState(0);

  useEffect(()=>{
    alive.current=true;
    return()=>{alive.current=false;requests.current.forEach(r=>r.abort());requests.current.clear();pending.current.clear();
      clearTimeout(transitionTimer.current);clearTimeout(touchTimer.current);busy.current=false;};
  },[]);
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>{setReduced(motion.matches);setHidden(document.hidden);};
    sync();motion.addEventListener("change",sync);document.addEventListener("visibilitychange",sync);
    const observer=new IntersectionObserver(entries=>setInView(Boolean(entries[0]?.isIntersecting)));
    observer.observe(el);
    const mutations=new MutationObserver(()=>setPicker(Boolean(el.querySelector(".product-card-cart-picker"))));
    mutations.observe(el,{childList:true,subtree:true});
    return()=>{observer.disconnect();mutations.disconnect();motion.removeEventListener("change",sync);document.removeEventListener("visibilitychange",sync);};
  },[]);

  const loadPage=useCallback(async (offset:number):Promise<boolean>=>{
    const existing=pending.current.get(offset);
    if(existing) return existing;
    if(!context) return false;
    const controller=new AbortController();requests.current.add(controller);
    const work=(async()=>{
      try {
        const response=await fetch("/api/collection-look",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({context,blockId,revision,offset}),signal:controller.signal,cache:"no-store"});
        if(response.status===409 && context.kind!=="preview") {router.refresh();throw new Error("revision");}
        if(!response.ok) throw new Error("load");
        const page=await response.json() as {products:StoreProduct[];ids:string[];total:number;nextOffset:number;hasMore:boolean};
        const old=dataRef.current;
        if(!Array.isArray(page.products) || !Array.isArray(page.ids) || page.total!==old.total ||
          page.nextOffset!==Math.min(offset+pageSize,old.total) ||
          page.ids.length!==Math.min(pageSize,old.total-offset)) {
          router.refresh();throw new Error("changed page");
        }
        const byId=new Map(page.products.map(p=>[p.id,p]));
        const items=new Map(old.items);
        const ids=new Set([...items.values()].map(p=>p.id));
        page.ids.forEach((id,i)=>{
          const product=byId.get(id);
          if(!product || ids.has(id)) {router.refresh();throw new Error("changed membership");}
          ids.add(id);items.set(offset+i,product);
        });
        const next={items,total:old.total};
        if(!alive.current) return false;
        dataRef.current=next;setData(next);failures.current=0;setError(false);return true;
      } catch {if(alive.current && !controller.signal.aborted){failures.current++;setRetryAttempt(n=>n+1);setError(true);}return false;}
    })();
    pending.current.set(offset,work);
    try{return await work;}finally{requests.current.delete(controller);pending.current.delete(offset);}
  },[context,blockId,revision,router,pageSize]);

  const ensureGroup=useCallback(async (index:number)=>{
    const state=dataRef.current;
    const offsets=new Set(lookGroupIndices(state.total,k,index)
      .filter(i=>!state.items.has(i)).map(i=>Math.floor(i/pageSize)*pageSize));
    const results=await Promise.all([...offsets].map(loadPage));
    return results.every(Boolean);
  },[k,pageSize,loadPage]);

  const go=useCallback(async (direction:number,manual:boolean)=>{
    if(busy.current) return;
    busy.current=true;
    try {
      const state=dataRef.current;
      const pages=Math.max(1,Math.ceil(state.total/k));
      const next=((group+direction)%pages+pages)%pages;
      retryDirection.current=direction;
      if(!await ensureGroup(next) || !alive.current || state.total<=k) {busy.current=false;return;}
      const fade=settings.transition==="fade" && !reduced;
      if(fade) setPhase("out");
      const show=()=>{
        if(!alive.current)return;
        setGroup(next);setPhase(fade?"in":"idle");
        if(manual)setAnnouncement("Nhóm "+(next+1)+" trên "+pages);
        if(fade) transitionTimer.current=window.setTimeout(()=>{setPhase("idle");busy.current=false;},250);
        else busy.current=false;
      };
      if(fade) transitionTimer.current=window.setTimeout(show,150); else show();
    } catch {busy.current=false;}
  },[group,k,ensureGroup,settings.transition,reduced]);

  useEffect(()=>{
    if(data.total<=k || error || !inView || hidden) return;
    const next=(group+1)%Math.ceil(data.total/k);
    void ensureGroup(next);
  },[data.total,error,inView,hidden,group,k,ensureGroup]);
  useEffect(()=>{
    if(!settings.autoplay || userPaused || !inView || hidden || reduced || hover || focus || touch || picker || data.total<=k) return;
    const timer=window.setTimeout(()=>{
      // Media and visibility events can be delivered after a pending timeout.
      if(document.hidden || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      void go(1,false);
    },settings.intervalSec*1000);
    return()=>clearTimeout(timer);
  },[settings.autoplay,settings.intervalSec,userPaused,inView,hidden,reduced,hover,focus,touch,picker,data.total,k,group,go]);

  useEffect(()=>{
    if(!error || !inView || hidden) return;
    const timer=window.setTimeout(()=>{
      const pages=Math.max(1,Math.ceil(dataRef.current.total/k));
      void ensureGroup(((group+retryDirection.current)%pages+pages)%pages).then(ok=>{if(ok){failures.current=0;setError(false);}});
    },Math.min(30000,2000*2**Math.min(failures.current,4)));
    return()=>clearTimeout(timer);
  },[error,retryAttempt,inView,hidden,group,k,ensureGroup]);
  const touchStart=()=>{clearTimeout(touchTimer.current);setTouch(true);};
  const touchEnd=()=>{clearTimeout(touchTimer.current);touchTimer.current=window.setTimeout(()=>setTouch(false),3000);};
  const shown=lookGroupIndices(data.total,k,group).flatMap(i=>data.items.has(i)?[data.items.get(i)!]:[]);
  const pages=Math.max(1,Math.ceil(data.total/k));
  const controls=data.total>k && <div className="collection-look-controls" aria-label="Điều khiển sản phẩm">
    <button type="button" data-look-control data-rotation-control onClick={()=>void go(-1,true)} aria-label="Nhóm sản phẩm trước">‹</button>
    <span aria-hidden="true">{String(Math.min(group+1,pages)).padStart(2,"0")} / {String(pages).padStart(2,"0")}</span>
    <button type="button" data-look-control data-rotation-control onClick={()=>void go(1,true)} aria-label="Nhóm sản phẩm sau">›</button>
    {settings.autoplay && <button type="button" data-look-control data-rotation-control onClick={()=>setUserPaused(v=>!v)} aria-label={userPaused?"Tiếp tục tự chuyển":"Tạm dừng tự chuyển"}>{userPaused?"▶":"Ⅱ"}</button>}
  </div>;
  return <div ref={root} className={"collection-look-rotation"+(variant==="feature"?" collection-feature-rotation":"")}
    onPointerEnter={e=>{if(e.pointerType==="mouse")setHover(true);}}
    onPointerLeave={e=>{if(e.pointerType==="mouse")setHover(false);}}
    onTouchStart={touchStart} onTouchEnd={touchEnd} onTouchCancel={touchEnd}
    onFocusCapture={e=>{if((e.target as Element).matches(":focus-visible"))setFocus(true);}}
    onBlurCapture={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setFocus(false);}}>
    {variant==="feature" && (heading || controls) && <div className="collection-feature-shelf-heading">{heading}{controls}</div>}
    <div className={"collection-look-products collection-look-count-"+shown.length+" collection-look-phase-"+phase}>
      {shown.map(p=><StoreProductCard key={p.id} product={p} promotions={promotions} compact display={display}/>)}
    </div>
    {variant!=="feature" && controls}
    <span className="collection-look-announcement" aria-live="polite">{announcement}</span>
    {error && <div className="collection-look-controls"><button type="button" data-look-control data-rotation-control className="collection-look-retry" onClick={()=>{setError(false);void go(retryDirection.current,true);}}>Thử lại</button></div>}
  </div>;
}
