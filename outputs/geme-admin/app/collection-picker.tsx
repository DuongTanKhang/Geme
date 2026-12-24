"use client";
import { useEffect, useState } from "react";
import { catalogRequest, studioRequest } from "./collection-studio-api";
type Item = { id:string; name:string; sku?:string; slug?:string; price?:number; stock?:number; status?:string; images?:Array<{url:string}> };
type Category = { id:string; name:string; kind?:string; usage?:string; scope?:string };
export function ReferencePicker({ kind, value, onChange, max = 24, label = "Chọn sản phẩm" }: { kind:"product"|"collection"; value:string[]; onChange:(ids:string[])=>void; max?:number; label?:string }) {
  const [open,setOpen]=useState(false), [search,setSearch]=useState(""), [query,setQuery]=useState(""), [page,setPage]=useState(1);
  const [filter,setFilter]=useState(""), [category,setCategory]=useState(""), [categories,setCategories]=useState<Category[]>([]);
  const [stone,setStone]=useState(""), [status,setStatus]=useState(""), [materials,setMaterials]=useState<Category[]>([]);
  const [items,setItems]=useState<Item[]>([]), [labels,setLabels]=useState<Record<string,Item>>({}), [total,setTotal]=useState(0);
  const [loading,setLoading]=useState(false), [error,setError]=useState("");
  const key=value.join(",");
  useEffect(()=>{
    if (!key) return;
    const ids=key.split(","); const controller=new AbortController();
    studioRequest<{products:Item[];collections:Item[]}>("/references","POST",{productIds:kind==="product"?ids:[],collectionIds:kind==="collection"?ids:[]},controller.signal)
      .then(r=>setLabels(old=>({...old,...Object.fromEntries((kind==="product"?r.products:r.collections).map(i=>[i.id,i]))}))).catch(()=>{});
    return ()=>controller.abort();
  },[key,kind]);
  useEffect(()=>{ const timer=setTimeout(()=>{setQuery(search.trim());setPage(1);},300); return ()=>clearTimeout(timer); },[search]);
  useEffect(()=>{
    if (!open) return;
    const controller=new AbortController(); setLoading(true);setError("");
    const qs=new URLSearchParams({page:String(page),[kind==="product"?"pageSize":"limit"]:"20",search:query});
    if (kind==="product" && filter) qs.set("kind",filter);
    if (kind==="product" && category) qs.set("categoryId",category);
    if (kind==="product" && status) qs.set("status",status);
    if (kind==="product" && stone) {const [field,id]=stone.split(":");qs.set(field,id);}
    const request=kind==="product" ? catalogRequest<{items:Item[];total:number}>("admin/products/page?"+qs,controller.signal)
      : studioRequest<{rows:Array<{id:string;slug:string;draft:{name:string};status:string}>;total:number}>("?"+qs,"GET",undefined,controller.signal).then(r=>({items:r.rows.map(x=>({id:x.id,slug:x.slug,name:x.draft.name,status:x.status})),total:r.total}));
    request.then(r=>{setItems(r.items);setTotal(r.total);}).catch(e=>{if(!controller.signal.aborted)setError(e.message);}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[open,kind,page,query,filter,category,stone,status]);
  useEffect(()=>{
    if (!open || kind!=="product") return;
    const c=new AbortController(); catalogRequest<Category[]>("categories",c.signal).then(setCategories).catch(()=>{});
    catalogRequest<Category[]>("materials",c.signal).then(setMaterials).catch(()=>{});
    return ()=>c.abort();
  },[open,kind]);
  const toggle=(id:string)=>onChange(value.includes(id)?value.filter(x=>x!==id):value.length<max?[...value,id]:value);
  const move=(i:number,n:number)=>{const next=[...value];const [id]=next.splice(i,1);next.splice(n,0,id);onChange(next);};
  return <div className="cs-picker">
    <button type="button" className="cs-button" onClick={()=>setOpen(true)}>＋ {label}</button>
    {value.length>0 && <ol className="cs-selected">{value.map((id,i)=><li key={id} draggable onDragStart={e=>e.dataTransfer.setData("text/plain",String(i))} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const from=Number(e.dataTransfer.getData("text/plain"));if(Number.isInteger(from)&&from>=0&&from<value.length)move(from,i);}}>
      {labels[id]?.images?.[0]?.url && <img src={labels[id].images![0].url} alt=""/>}
      <span>{labels[id]?.name || id}<small>{labels[id]?.sku || labels[id]?.slug}</small></span>
      <button type="button" disabled={!i} onClick={()=>move(i,i-1)} aria-label="Di chuyển lên">↑</button>
      <button type="button" disabled={i===value.length-1} onClick={()=>move(i,i+1)} aria-label="Di chuyển xuống">↓</button>
      <button type="button" onClick={()=>toggle(id)} aria-label="Bỏ mục">×</button>
    </li>)}</ol>}
    {open && <div className="cs-modal-back" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false);}}>
      <section className="cs-modal" role="dialog" aria-modal="true" aria-label={label} onKeyDown={e=>{if(e.key==="Escape")setOpen(false);}}>
        <header><h2>{label}</h2><button type="button" onClick={()=>setOpen(false)} aria-label="Đóng">×</button></header>
        <input autoFocus type="search" placeholder={kind==="product"?"Tìm tên hoặc SKU…":"Tìm bộ sưu tập…"} value={search} onChange={e=>setSearch(e.target.value)}/>
        {kind==="product" && <div className="cs-row"><select aria-label="Loại sản phẩm" value={filter} onChange={e=>{setFilter(e.target.value);setCategory("");setStone("");setPage(1);}}>
          <option value="">Mọi loại sản phẩm</option><option value="JEWELRY">Trang sức</option><option value="GEMSTONE">Đá quý</option><option value="OTHER">Vật phẩm</option></select>
          <select aria-label="Danh mục" value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="">Mọi danh mục</option>
            {categories.filter(c=>c.usage==="PRODUCT_CATEGORY" && (!filter||c.kind===filter)).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <select aria-label="Loại đá" value={stone} onChange={e=>{setStone(e.target.value);setPage(1);}}><option value="">Mọi loại đá</option>
            {categories.filter(c=>c.usage==="GEMSTONE_TYPE").map(c=><option key={c.id} value={"gemstoneTypeId:"+c.id}>{c.name}</option>)}
            {materials.filter(c=>c.kind==="STONE" || c.kind==="MATERIAL").map(c=><option key={c.id} value={"materialOptionId:"+c.id}>{c.name}</option>)}</select>
          <select aria-label="Trạng thái" value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="">Mọi trạng thái</option><option value="ACTIVE">Hoạt động</option><option value="DRAFT">Bản nháp</option><option value="HIDDEN">Đã ẩn</option></select>
        </div>}
        <div className="cs-picker-results">{loading ? <p>Đang tải…</p> : error ? <p role="alert">{error}</p> : items.length ? items.map(i=><label key={i.id} className="cs-picker-item">
          <input type="checkbox" checked={value.includes(i.id)} disabled={!value.includes(i.id)&&value.length>=max} onChange={()=>toggle(i.id)}/>
          {i.images?.[0]?.url && <img src={i.images[0].url} alt=""/>}<span>{i.name}<small>{i.sku || i.slug} {i.status && "· "+i.status}{i.price!=null && " · "+Number(i.price).toLocaleString("vi-VN")+" ₫"}{i.stock!=null && " · Tồn "+i.stock}</small></span>
        </label>) : <p>Không tìm thấy kết quả.</p>}</div>
        <footer><button type="button" disabled={page===1} onClick={()=>setPage(page-1)}>Trước</button><span>Trang {page} / {Math.max(1,Math.ceil(total/20))}</span>
          <button type="button" disabled={page*20>=total} onClick={()=>setPage(page+1)}>Sau</button><button type="button" className="cs-primary" onClick={()=>setOpen(false)}>Xong ({value.length})</button></footer>
      </section>
    </div>}
  </div>;
}
