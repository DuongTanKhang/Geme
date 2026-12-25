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
type RotationResult = "changed" | "blocked" | "failed" | "cancelled";
type RotationOperation = { controller:AbortController; automatic:boolean };

function waitForTransition(ms:number, signal:AbortSignal):Promise<boolean> {
  if(signal.aborted) return Promise.resolve(false);
  return new Promise(resolve=>{
    const finish=(completed:boolean)=>{
      clearTimeout(timer);
      signal.removeEventListener("abort",cancel);
      resolve(completed);
    };
    const cancel=()=>finish(false);
    const timer=setTimeout(()=>finish(true),ms);
    signal.addEventListener("abort",cancel,{once:true});
  });
}

function waitForGroup(work:Promise<boolean>, signal:AbortSignal):Promise<boolean> {
  if(signal.aborted) return Promise.resolve(false);
  return new Promise(resolve=>{
    const finish=(ready:boolean)=>{
      signal.removeEventListener("abort",cancel);
      resolve(ready);
    };
    const cancel=()=>finish(false);
    signal.addEventListener("abort",cancel,{once:true});
    void work.then(finish,()=>finish(false));
  });
}

export function CollectionLookRotation({blockId,revision,context,rotation,initialProducts,pool,promotions,variant="look",display,heading}: {
  blockId:string;revision:number;context?:LookContext;rotation?:LookRotation;
  initialProducts:StoreProduct[];pool?:LookPool;promotions:StorePromotion[];
  variant?:"look"|"feature"; display?:{showPrice:boolean;showWishlist:boolean;showQuickAdd:boolean}; heading?:ReactNode;
}) {
  const settings=normalizeLookRotation(rotation), maxVisible=variant==="feature"?4:6;
  const k=Math.min(maxVisible,settings.visibleCount);
  const router=useRouter();
  const initial=uniqueLookItems(initialProducts);
  const pageSize=pool?.pageSize || 24;
  const [data,setData]=useState<PoolState>(()=>({items:new Map(initial.map((p,i)=>[i,p])),total:pool?.total ?? initial.length}));
  const dataRef=useRef(data), root=useRef<HTMLDivElement>(null);
  const pending=useRef(new Map<number,Promise<boolean>>()), requests=useRef(new Set<AbortController>());
  const alive=useRef(false), operation=useRef<RotationOperation|null>(null);
  const refreshed=useRef(false), generation=useRef(0), failures=useRef(0);
  const autoTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const groupRef=useRef(0), goRef=useRef<(direction:number, automatic:boolean)=>Promise<RotationResult>>(async()=>"cancelled");
  const [group,setGroup]=useState(0), [phase,setPhase]=useState<"idle"|"out"|"in">("idle");
  const [inView,setInView]=useState(false), [hidden,setHidden]=useState(false), [reduced,setReduced]=useState(false);
  const [focus,setFocus]=useState(false);
  const [picker,setPicker]=useState(false);
  const canAutoplay=settings.autoplay && inView && !hidden && !reduced &&
    !focus && !picker && data.total>k;
  const canAutoplayRef=useRef(canAutoplay);
  canAutoplayRef.current=canAutoplay;

  useEffect(()=>{
    alive.current=true;
    return()=>{
      alive.current=false;
      operation.current?.controller.abort();operation.current=null;
      requests.current.forEach(r=>r.abort());requests.current.clear();pending.current.clear();
    };
  },[]);
  useEffect(()=>{
    const el=root.current;if(!el)return;
    const motion=matchMedia("(prefers-reduced-motion: reduce)");
    const sync=()=>{setReduced(motion.matches);setHidden(document.hidden);};
    sync();motion.addEventListener("change",sync);document.addEventListener("visibilitychange",sync);
    const observer=new IntersectionObserver(entries=>setInView(Boolean(entries[0]?.isIntersecting)));
    observer.observe(el);
    const mutations=new MutationObserver(()=>{
      setPicker(Boolean(el.querySelector(".product-card-cart-picker")));
      const active=document.activeElement;
      setFocus(Boolean(active && el.contains(active) && active.matches(":focus-visible") && !active.closest("[data-rotation-control]")));
    });
    mutations.observe(el,{childList:true,subtree:true});
    return()=>{observer.disconnect();mutations.disconnect();motion.removeEventListener("change",sync);document.removeEventListener("visibilitychange",sync);};
  },[]);

  const loadPage=useCallback(async (offset:number):Promise<boolean>=>{
    const existing=pending.current.get(offset);
    if(existing) return existing;
    if(!context || !alive.current) return false;
    const controller=new AbortController();requests.current.add(controller);
    const timeout=setTimeout(()=>controller.abort("timeout"),12000);
    const refreshOnce=()=>{
      if(!refreshed.current && context.kind!=="preview") {refreshed.current=true;router.refresh();}
    };
    const work=(async()=>{
      try {
        const response=await fetch("/api/collection-look",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({context,blockId,revision,offset}),signal:controller.signal,cache:"no-store"});
        if(response.status===409) {refreshOnce();return false;}
        if(!response.ok) return false;
        const page=await response.json() as {products:StoreProduct[];ids:string[];total:number;nextOffset:number};
        if(!alive.current || controller.signal.aborted) return false;
        const old=dataRef.current;
        if(!Array.isArray(page.products) || !Array.isArray(page.ids) || page.total!==old.total ||
          page.nextOffset!==Math.min(offset+pageSize,old.total) ||
          page.ids.length!==Math.min(pageSize,old.total-offset)) {refreshOnce();return false;}
        const byId=new Map(page.products.map(p=>[p.id,p]));
        const items=new Map(old.items);
        const ids=new Set([...items.values()].map(p=>p.id));
        for(let i=0;i<page.ids.length;i++) {
          const id=page.ids[i], product=byId.get(id);
          if(!product || ids.has(id)) {refreshOnce();return false;}
          ids.add(id);items.set(offset+i,product);
        }
        const next={items,total:old.total};
        dataRef.current=next;setData(next);return true;
      } catch {return false;}
      finally {clearTimeout(timeout);requests.current.delete(controller);}
    })();
    pending.current.set(offset,work);
    try{return await work;}finally{if(pending.current.get(offset)===work)pending.current.delete(offset);}
  },[context,blockId,revision,router,pageSize]);

  const ensureGroup=useCallback(async (index:number)=>{
    const state=dataRef.current;
    const offsets=new Set(lookGroupIndices(state.total,k,index,maxVisible)
      .filter(i=>!state.items.has(i)).map(i=>Math.floor(i/pageSize)*pageSize));
    const results=await Promise.all([...offsets].map(loadPage));
    return results.every(Boolean);
  },[k,maxVisible,pageSize,loadPage]);

  const go=useCallback(async (direction:number, automatic:boolean):Promise<RotationResult>=>{
    if(!alive.current || (automatic && !canAutoplayRef.current)) return "cancelled";
    if(operation.current) return "blocked";
    const op:RotationOperation={controller:new AbortController(),automatic};
    operation.current=op;
    const valid=()=>alive.current && operation.current===op && !op.controller.signal.aborted &&
      (!automatic || (canAutoplayRef.current && !document.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches));
    try {
      const total=dataRef.current.total, pages=Math.max(1,Math.ceil(total/k));
      if(total<=k) return "cancelled";
      const next=((groupRef.current+direction)%pages+pages)%pages;
      const ready=await waitForGroup(ensureGroup(next),op.controller.signal);
      if(!valid()) return "cancelled";
      if(!ready) return "failed";
      const fade=settings.transition==="fade" && !reduced;
      if(fade) {
        setPhase("out");
        if(!await waitForTransition(150,op.controller.signal) || !valid()) return "cancelled";
      }
      groupRef.current=next;setGroup(next);setPhase(fade?"in":"idle");
      if(fade && !await waitForTransition(250,op.controller.signal)) return "cancelled";
      return valid()?"changed":"cancelled";
    } catch {
      if(!valid()) return "cancelled";
      return "failed";
    } finally {
      if(operation.current===op) {
        operation.current=null;
        if(alive.current) setPhase("idle");
      }
    }
  },[k,ensureGroup,settings.transition,reduced]);
  goRef.current=go;

  // Prefetch only the next group. Failures are retried by the scheduler.
  useEffect(()=>{
    if(data.total<=k || !inView || hidden) return;
    void ensureGroup((group+1)%Math.ceil(data.total/k));
  },[data.total,inView,hidden,group,k,ensureGroup]);

  useEffect(()=>{
    const current=++generation.current;
    const active=()=>alive.current && generation.current===current && canAutoplayRef.current;
    function schedule(delay:number) {
      if(!active()) return;
      if(autoTimer.current!==null) clearTimeout(autoTimer.current);
      autoTimer.current=setTimeout(async()=>{
        autoTimer.current=null;
        if(!active()) return;
        let result:RotationResult;
        try {result=await goRef.current(1,true);} catch {result="failed";}
        if(!active()) return;
        if(result==="failed") {
          failures.current++;
          schedule(Math.min(30000,2000*2**Math.min(failures.current-1,4)));
        } else {
          if(result==="changed") failures.current=0;
          schedule(settings.intervalSec*1000);
        }
      },delay);
    }
    // Start the first transition as soon as either product rail enters view.
    if(canAutoplay) schedule(0);
    return()=>{
      generation.current++;
      if(autoTimer.current!==null) {clearTimeout(autoTimer.current);autoTimer.current=null;}
      if(operation.current?.automatic) operation.current.controller.abort();
    };
  },[canAutoplay,settings.intervalSec]);

  const shown=lookGroupIndices(data.total,k,group,maxVisible).flatMap(i=>data.items.has(i)?[data.items.get(i)!]:[]);
  return <div ref={root} className={"collection-look-rotation"+(variant==="feature"?" collection-feature-rotation":"")}
    onFocusCapture={e=>{const target=e.target as Element;setFocus(target.matches(":focus-visible") && !target.closest("[data-rotation-control]"));}}
    onBlurCapture={e=>{const target=e.relatedTarget as Element|null;setFocus(Boolean(target?.matches?.(":focus-visible") && !target.closest("[data-rotation-control]") && e.currentTarget.contains(target)));}}>
    {variant==="feature" && heading && <div className="collection-feature-shelf-heading">{heading}</div>}
    <div className={"collection-look-products collection-look-count-"+shown.length+" collection-look-phase-"+phase}>
      {shown.map(p=><StoreProductCard key={p.id} product={p} promotions={promotions} compact display={display}/>)}
    </div>
  </div>;
}
