"use client";
import { CollectionVisibilityControls } from "./collection-visibility-controls";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { blockTypes, createBlock, emptyDocument, slugifyCollection, validateDocument, validatePublish, type CollectionDocument, type LayoutBlock, type BlockType, type Rules } from "./collection-contract";
import { BlockInspector, blockLabels, incompleteCta, type CtaDraft } from "./collection-block-editor";
import { ReferencePicker } from "./collection-picker";
import { catalogRequest, studioRequest } from "./collection-studio-api";
import "./collection-studio.css";

type Row = {id:string;slug:string;draft:CollectionDocument;status:"DRAFT"|"PUBLISHED"|"HIDDEN";draftVersion:number;publishedVersion:number|null;updatedAt?:string;_count?:{products:number}};
type Revision = {version:number;createdAt:string};
type Category = {id:string;name:string;kind?:string;usage?:string};
type Props = {permissions:readonly string[];notify:(message:string)=>void};
const statusName = {DRAFT:"Bản nháp",PUBLISHED:"Đã đăng",HIDDEN:"Đã ẩn"};
const id = () => crypto.randomUUID();
const formatDate = (s?:string) => s ? new Date(s).toLocaleString("vi-VN") : "—";
function initialCollection():CollectionDocument {
  const d=emptyDocument();
  const heading=createBlock("page-heading",id()); if(heading.type==="page-heading")heading.config.title="Bộ sưu tập";
  const grid=createBlock("product-grid",id()); if(grid.type==="product-grid") { grid.config.title="Sản phẩm trong bộ sưu tập";grid.config.limit=24;grid.config.source={mode:"current-collection",sort:"curated",limit:24}; }
  d.layout.blocks=[heading,grid]; return d;
}
function origin() {
  if (process.env.NEXT_PUBLIC_GEME_STOREFRONT_URL) return process.env.NEXT_PUBLIC_GEME_STOREFRONT_URL.replace(/\/$/,"");
  if (typeof window==="undefined") return "";
  if (["localhost","127.0.0.1"].includes(location.hostname)) return location.protocol+"//"+location.hostname+":3000";
  return location.hostname.endsWith(".geme.vn") ? "https://geme.vn" : location.origin;
}
function Field({label,value,onChange,multiline=false,disabled=false}: {label:string;value:string;onChange:(v:string)=>void;multiline?:boolean;disabled?:boolean}) {
  return <label className="cs-field"><span>{label}</span>{multiline?<textarea value={value} disabled={disabled} onChange={e=>onChange(e.target.value)} rows={4}/>:<input value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}/>}</label>;
}
function RuleEditor({rules,onChange}: {rules:Rules;onChange:(r:Rules)=>void}) {
  const [categories,setCategories]=useState<Category[]>([]),[materials,setMaterials]=useState<Category[]>([]);
  useEffect(()=>{const c=new AbortController();Promise.all([catalogRequest<Category[]>("categories",c.signal),catalogRequest<Category[]>("materials",c.signal)]).then(([a,b])=>{setCategories(a);setMaterials(b);}).catch(()=>{});return()=>c.abort();},[]);
  const update=(patch:Partial<Rules>)=>onChange({...rules,...patch});
  return <div className="cs-fields">
    <label className="cs-field">Loại sản phẩm<select value={rules.kind || ""} onChange={e=>update({kind:(e.target.value || undefined) as Rules["kind"],categoryId:undefined,stoneId:undefined})}>
      <option value="">Tất cả</option><option value="JEWELRY">Trang sức</option><option value="GEMSTONE">Đá quý</option><option value="OTHER">Vật phẩm</option></select></label>
    <label className="cs-field">Danh mục<select value={rules.categoryId || ""} onChange={e=>update({categoryId:e.target.value || undefined})}><option value="">Tất cả</option>
      {categories.filter(c=>c.usage==="PRODUCT_CATEGORY" && (!rules.kind||c.kind===rules.kind)).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label className="cs-field">Loại đá<select value={rules.stoneId || ""} onChange={e=>update({stoneId:e.target.value || undefined})}><option value="">Tất cả</option>
      {[...categories.filter(c=>c.usage==="GEMSTONE_TYPE"),...materials].map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    {(["isNew","inStock"] as const).map((k,i)=><label className="cs-field" key={k}>{i?"Tồn kho":"Nhãn Mới"}<select value={rules[k]===undefined?"":String(rules[k])} onChange={e=>update({[k]:e.target.value===""?undefined:e.target.value==="true"})}>
      <option value="">Không lọc</option><option value="true">{i?"Còn hàng":"Có nhãn"}</option><option value="false">{i?"Hết hàng":"Không có nhãn"}</option></select></label>)}
  </div>;
}
function MediaUrl({label,value,onChange}: {label:string;value:string;onChange:(s:string)=>void}) {
  return <Field label={label} value={value} onChange={onChange}/>;
}
function PreviewFrame({url,device,frame,onLoad}: {url:string;device:"desktop"|"mobile";frame:RefObject<HTMLIFrameElement|null>;onLoad:()=>void}) {
  const box=useRef<HTMLDivElement>(null);
  const [size,setSize]=useState({scale:1,height:700});
  const width=device==="desktop"?1280:390;
  useEffect(()=>{
    const el=box.current;if(!el)return;
    const measure=()=>{const scale=Math.min(1,el.clientWidth/width)||1;setSize({scale,height:el.clientHeight/scale});};
    measure();const observer=new ResizeObserver(measure);observer.observe(el);return()=>observer.disconnect();
  },[width]);
  return <div className="cs-frame-box" ref={box}><iframe ref={frame} onLoad={onLoad} title="Xem trước Storefront" src={url} referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin"
    style={{width,height:size.height,transform:"scale("+size.scale+")",left:"calc((100% - "+width*size.scale+"px) / 2)"}}/></div>;
}
export default function CollectionStudio({permissions,notify}:Props) {
  const can=(p:string)=>permissions.includes(p);
  const writable=can("collections.write")&&can("collections.manage-layout");
  const [screen,setScreen]=useState<"list"|"edit">("list"),[rows,setRows]=useState<Row[]>([]),[total,setTotal]=useState(0);
  const [search,setSearch]=useState(""),[query,setQuery]=useState(""),[filter,setFilter]=useState(""),[page,setPage]=useState(1);
  const [row,setRow]=useState<Row|null>(null),[scope,setScope]=useState<"landing"|"new"|"collection">("collection");
  const [document,setDocument]=useState<CollectionDocument>(emptyDocument),[baseline,setBaseline]=useState("");
  const [tab,setTab]=useState<"info"|"products"|"layout"|"seo">("info"),[selected,setSelected]=useState<string|null>(null);
  const [library,setLibrary]=useState(false),[revisions,setRevisions]=useState<Revision[]|null>(null);
  const [ctaDrafts,setCtaDrafts]=useState<Record<string,CtaDraft>>({});
  const [busy,setBusy]=useState(false),[error,setError]=useState(""),[loading,setLoading]=useState(false);
  const [preview,setPreview]=useState(""),[previewError,setPreviewError]=useState(""),[device,setDevice]=useState<"desktop"|"mobile">("desktop");
  const drag=useRef<string|null>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const dirty=screen==="edit" && JSON.stringify(document)!==baseline;
  const validation=useMemo(()=>validateDocument(document,scope==="landing"),[document,scope]);
  const loadList=useCallback(async(signal?:AbortSignal)=>{
    setLoading(true);setError("");
    try {const qs=new URLSearchParams({page:String(page),limit:"20",search:query,status:filter});const r=await studioRequest<{rows:Row[];total:number}>("?"+qs,"GET",undefined,signal);setRows(r.rows);setTotal(r.total);}
    catch(e){if(!signal?.aborted)setError(e instanceof Error?e.message:"Không tải được danh sách.");}finally{if(!signal?.aborted)setLoading(false);}
  },[page,query,filter]);
  useEffect(()=>{const t=setTimeout(()=>{setQuery(search.trim());setPage(1);},300);return()=>clearTimeout(t);},[search]);
  useEffect(()=>{if(screen!=="list")return;const c=new AbortController();void loadList(c.signal);return()=>c.abort();},[screen,loadList]);
  useEffect(()=>{
    const before=(e:BeforeUnloadEvent)=>{if(dirty){e.preventDefault();e.returnValue="";}};
    const leave=(e:Event)=>{if(dirty&&!window.confirm("Bạn có thay đổi chưa lưu. Rời Collection Studio?"))e.preventDefault();};
    window.addEventListener("beforeunload",before);window.addEventListener("geme:collection-studio-leave",leave);
    return()=>{window.removeEventListener("beforeunload",before);window.removeEventListener("geme:collection-studio-leave",leave);};
  },[dirty]);
  const open=async(kind:"landing"|"new"|"collection", target?:Row, duplicate=false)=>{
    setBusy(true);setError("");
    try {
      const r=kind==="landing"?await studioRequest<Row>("/landing"):target?await studioRequest<Row>("/"+target.id):null;
      let d=r?structuredClone(r.draft):initialCollection();
      if(duplicate){d={...d,name:d.name+" (bản sao)",slug:(d.slug+"-copy").slice(0,160)};}
      setCtaDrafts({});setRow(duplicate?null:r);setScope(duplicate?"new":kind);setDocument(d);setBaseline(duplicate||kind==="new"?"":JSON.stringify(d));
      setTab(kind==="landing"?"layout":"info");setSelected(d.layout.blocks[0]?.id || null);setScreen("edit");setPreview("");setPreviewError("");
    }catch(e){setError(e instanceof Error?e.message:"Không mở được bộ sưu tập.");}finally{setBusy(false);}
  };
  const back=()=>{if(dirty&&!window.confirm("Bỏ các thay đổi chưa lưu?"))return;setScreen("list");setRevisions(null);setError("");};
  const previewDocumentKey=JSON.stringify(document);
  const previewDocument=useMemo(()=>JSON.parse(previewDocumentKey) as CollectionDocument,[previewDocumentKey]);
  useEffect(()=>{
    if(screen!=="edit"||tab!=="layout"||validation||!writable){setPreview("");return;}
    const c=new AbortController();const timer=setTimeout(()=>{
      setPreviewError("");
      studioRequest<{token:string}>("/preview","POST",{scope:scope==="landing"?"landing":row?.id || "new",document:previewDocument},c.signal)
        .then(r=>setPreview(origin()+"/collections-preview/"+r.token)).catch(e=>{if(!c.signal.aborted)setPreviewError(e.message);});
    },900);return()=>{clearTimeout(timer);c.abort();};
  },[screen,tab,validation,writable,scope,row?.id,previewDocument]);
  const update=(patch:Partial<CollectionDocument>)=>setDocument(d=>({...d,...patch}));
  const blocks=document.layout.blocks;
  const sendSelection=useCallback(()=>{
    if (preview && selected) frame.current?.contentWindow?.postMessage({type:"geme:select-collection-block",id:selected},new URL(preview).origin);
  },[preview,selected]);
  useEffect(()=>{sendSelection();},[sendSelection]);
  useEffect(()=>{
    if(!preview)return;
    const receive=(event:MessageEvent)=>{
      if(event.source!==frame.current?.contentWindow || event.origin!==new URL(preview).origin)return;
      if(event.data?.type==="geme:collection-preview-ready"){sendSelection();return;}
      if(event.data?.type!=="geme:collection-block-click")return;
      if(blocks.some(b=>b.id===event.data.id))setSelected(event.data.id);
    };
    window.addEventListener("message",receive);return()=>window.removeEventListener("message",receive);
  },[preview,blocks,sendSelection]);
  const setBlocks=(next:LayoutBlock[])=>update({layout:{schemaVersion:1,blocks:next}});
  const selectedBlock=blocks.find(b=>b.id===selected);
  const move=(blockId:string,to:number)=>{const next=[...blocks];const from=next.findIndex(b=>b.id===blockId);if(from<0||to<0||to>=next.length)return;const [b]=next.splice(from,1);next.splice(to,0,b);setBlocks(next);};
  const add=(type:BlockType)=>{if(blocks.length>=100)return;const b=createBlock(type,id());setBlocks([...blocks,b]);setSelected(b.id);setLibrary(false);};
  const save=async():Promise<Row|null>=>{
    if(validation){setError(validation);return null;}
    const path=scope==="landing"?"/landing":scope==="new"?"":"/"+row!.id;
    const result=await studioRequest<Row>(path,scope==="new"?"POST":"PUT",{document,version:row?.draftVersion});
    setRow(result);setScope(scope==="landing"?"landing":"collection");setDocument(result.draft);setBaseline(JSON.stringify(result.draft));return result;
  };
  const run=async(action:()=>Promise<void>)=>{setBusy(true);setError("");try{await action();}catch(e){setError(e instanceof Error?e.message:"Không xử lý được yêu cầu.");}finally{setBusy(false);}};
  const saveClick=()=>void run(async()=>{if(await save())notify("Đã lưu bản nháp.");});
  const publish=()=>void run(async()=>{
    if(dirty){setError("Hãy lưu bản nháp trước khi đăng.");return;}
    if(document.layout.blocks.some(b=>b.enabled && (b.type!=="collection-feature" || b.config.showBanner) && incompleteCta(ctaDrafts[b.id]))){setError("Hãy hoàn tất hoặc tắt nút liên kết trước khi đăng.");return;}
    const invalid=validatePublish(document,scope==="landing");if(invalid){setError(invalid);return;}
    if(!row || !window.confirm("Đăng phiên bản bản nháp hiện tại lên website?"))return;
    const r=await studioRequest<Row>((scope==="landing"?"/landing":"/"+row.id)+"/publish","POST",{version:row.draftVersion});
    setRow(r);setBaseline(JSON.stringify(r.draft));notify("Đã đăng phiên bản mới.");
  });
  const showRevisions=()=>void run(async()=>{if(!row)return;setRevisions(await studioRequest<Revision[]>((scope==="landing"?"/landing":"/"+row.id)+"/revisions"));});
  const restore=(v:number)=>void run(async()=>{
    if(!row || !window.confirm("Khôi phục phiên bản này thành bản nháp mới?"))return;
    const r=await studioRequest<Row>((scope==="landing"?"/landing":"/"+row.id)+"/restore","POST",{version:row.draftVersion,revision:v});
    setCtaDrafts({});setRow(r);setDocument(r.draft);setBaseline(JSON.stringify(r.draft));setRevisions(null);notify("Đã khôi phục vào bản nháp.");
  });
  const hide=()=>void run(async()=>{if(!row||dirty||!window.confirm("Ẩn bộ sưu tập khỏi website?"))return;const r=await studioRequest<Row>("/"+row.id+"/hide","POST",{version:row.draftVersion});setRow(r);notify("Đã ẩn bộ sưu tập.");});
  const remove=(r:Row)=>void run(async()=>{if(!window.confirm("Xóa bộ sưu tập và lịch sử? Sản phẩm gốc vẫn được giữ."))return;await studioRequest("/"+r.id,"DELETE",{version:r.draftVersion});if(screen==="edit")setScreen("list");else await loadList();notify("Đã xóa bộ sưu tập.");});
  const moveSelected=(delta:number)=>{if(selected)move(selected,blocks.findIndex(b=>b.id===selected)+delta);};
  if(screen==="list")return <div className="cs-root">
    <header className="cs-heading"><div><h1>Collection Studio</h1><p>Quản lý bộ sưu tập, sản phẩm tuyển chọn và bố cục Storefront.</p></div>
      <div className="cs-actions">{writable&&<button className="cs-primary" onClick={()=>void open("new")} disabled={busy}>＋ Tạo bộ sưu tập</button>}</div></header>
    {error&&<p className="cs-error" role="alert">{error}</p>}
    <section className="cs-panel cs-landing"><div><h2>Trang tổng hợp Collections</h2><p>Chỉnh bố cục riêng cho trang /collections.</p></div>
      <button onClick={()=>void open("landing")} disabled={busy}>Mở trình chỉnh bố cục</button></section>
    {can("settings.manage") && <CollectionVisibilityControls storefrontOrigin={origin()}/>}
    <section className="cs-panel"><div className="cs-list-filters"><input type="search" placeholder="Tìm tên bộ sưu tập…" value={search} onChange={e=>setSearch(e.target.value)}/>
      <select value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option value="">Tất cả trạng thái</option><option value="DRAFT">Bản nháp</option><option value="PUBLISHED">Đã đăng</option><option value="HIDDEN">Đã ẩn</option></select></div>
      <div className="cs-table"><div className="cs-table-head"><span>Bộ sưu tập</span><span>Sản phẩm đã chọn</span><span>Trạng thái</span><span>Thao tác</span></div>
        {loading?<p>Đang tải…</p>:!rows.length?<p className="cs-empty">Chưa có bộ sưu tập phù hợp.</p>:rows.map(r=><div className="cs-table-row" key={r.id}>
          <div className="cs-name">{r.draft.coverUrl&&<img src={r.draft.coverUrl} alt=""/>}<span><b>{r.draft.name}</b><small>/collections/{r.slug}</small></span></div>
          <span>{r._count?.products || 0}</span><span className="cs-badge">{statusName[r.status]}</span>
          <div className="cs-actions"><button onClick={()=>void open("collection",r)} disabled={busy}>Chỉnh sửa</button>
            {writable&&<button onClick={()=>void open("collection",r,true)} disabled={busy}>Nhân bản</button>}
            {can("collections.delete")&&<button className="cs-danger" onClick={()=>remove(r)} disabled={busy}>Xóa</button>}</div>
        </div>)}</div>
      <footer className="cs-pagination"><button disabled={page===1} onClick={()=>setPage(page-1)}>Trước</button><span>Trang {page} / {Math.max(1,Math.ceil(total/20))}</span><button disabled={page*20>=total} onClick={()=>setPage(page+1)}>Sau</button></footer>
    </section>
  </div>;
  return <div className="cs-root">
    <header className="cs-heading"><div><button className="cs-back" onClick={back}>← Collection Studio</button>
      <h1>{scope==="landing"?"Bố cục Storefront":scope==="new"?"Tạo bộ sưu tập":"Chỉnh sửa bộ sưu tập"}</h1>
      <p>{row ? statusName[row.status] : "Bản nháp mới"} {dirty&&"· Chưa lưu thay đổi"}</p></div>
      <div className="cs-actions">{row&&<button onClick={showRevisions} disabled={busy}>Lịch sử</button>}
        {writable&&<button onClick={saveClick} disabled={busy||!dirty}>Lưu nháp</button>}
        {can("collections.publish")&&<button className="cs-primary" onClick={publish} disabled={busy||dirty||!row}>Đăng thay đổi</button>}
        {row&&scope==="collection"&&row.status==="PUBLISHED"&&can("collections.publish")&&<button disabled={busy||dirty} onClick={hide}>Ẩn</button>}
        {row&&scope==="collection"&&can("collections.delete")&&<button className="cs-danger" disabled={busy} onClick={()=>remove(row)}>Xóa</button>}</div></header>
    {error&&<p className="cs-error" role="alert">{error}</p>}
    {validation&&<p className="cs-warning">{validation}</p>}
    {!writable&&<p className="cs-warning">Bạn chỉ có quyền xem nội dung.</p>}
    {tab==="layout"&&<label className="cs-field cs-page-select">Trang đang chỉnh sửa<select value={scope==="landing"?"landing":scope==="new"?"new":row?.id || ""} onChange={e=>{
      const value=e.target.value;if(dirty&&!window.confirm("Bỏ thay đổi chưa lưu để chuyển trang?"))return;
      if(value==="landing")void open("landing");else {const target=rows.find(r=>r.id===value);if(target)void open("collection",target);}
    }}><option value="landing">Trang Collections</option>{scope==="new"&&<option value="new">Bộ sưu tập mới</option>}
      {row&&scope==="collection"&&!rows.some(r=>r.id===row.id)&&<option value={row.id}>{row.draft.name}</option>}
      {rows.map(r=><option key={r.id} value={r.id}>{r.draft.name}</option>)}</select></label>}
    <div className="cs-tabs cs-panel">
      {(["info","products","layout","seo"] as const).filter(t=>scope!=="landing"||t==="layout").map(t=><button key={t} className={tab===t?"active":""} onClick={()=>setTab(t)}>{{info:"Thông tin & hình ảnh",products:"Sản phẩm",layout:"Bố cục chi tiết",seo:"SEO"}[t]}</button>)}
    </div>
    <fieldset disabled={!writable||busy} className="cs-fieldset">
    {tab==="info"&&<section className="cs-panel cs-fields">
      <Field label="Tên bộ sưu tập" value={document.name} onChange={name=>update({name,...(scope==="new"&&(!document.slug||document.slug===slugifyCollection(document.name))?{slug:slugifyCollection(name)}:{}),layout:{...document.layout,blocks:document.layout.blocks.map((b,i)=>i===0&&b.type==="page-heading"&&(!b.config.title||b.config.title==="Bộ sưu tập"||b.config.title===document.name)?{...b,config:{...b.config,title:name || "Bộ sưu tập"}}:b)}})}/>
      <Field label="Slug đường dẫn" value={document.slug} disabled={Boolean(row?.publishedVersion)} onChange={slug=>update({slug:slugifyCollection(slug)})}/>
      <Field label="Mô tả ngắn" value={document.summary} multiline onChange={summary=>update({summary})}/>
      {(["coverUrl","desktopBannerUrl","mobileBannerUrl"] as const).map((k,i)=><div key={k}>
        <MediaUrl label={["Ảnh bìa","Banner desktop","Banner mobile"][i]} value={document[k]} onChange={v=>update({[k]:v})}/>
        <label className="cs-field">Tải ảnh<input type="file" accept="image/*" onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{const {uploadProductImage}=await import("./product-images");update({[k]:await uploadProductImage(file,file.name,document.name)});}catch(err){setError(err instanceof Error?err.message:"Không tải được ảnh.");}}}/></label>
      </div>)}
      <label className="cs-toggle"><input type="checkbox" checked={document.featured} onChange={e=>update({featured:e.target.checked})}/>Nổi bật</label>
      <label className="cs-field">Thứ tự<input type="number" min="0" max="1000000" value={document.sortOrder} onChange={e=>update({sortOrder:Number(e.target.value)})}/></label>
    </section>}
    {tab==="products"&&<section className="cs-panel cs-fields"><h2>Sản phẩm trong bộ sưu tập</h2>
      <label className="cs-field">Cách chọn<select value={document.membership.mode} onChange={e=>update({membership:{...document.membership,mode:e.target.value as CollectionDocument["membership"]["mode"]}})}>
        <option value="manual">Chọn thủ công</option><option value="rules">Theo bộ lọc</option><option value="hybrid">Ghim trước, bổ sung theo bộ lọc</option></select></label>
      {document.membership.mode!=="rules"&&<ReferencePicker kind="product" max={1000} value={document.membership.productIds} onChange={productIds=>update({membership:{...document.membership,productIds}})}/>}
      {document.membership.mode!=="manual"&&<RuleEditor rules={document.membership.rules} onChange={rules=>update({membership:{...document.membership,rules}})}/>}
      <label className="cs-toggle"><input type="checkbox" checked={document.includeSoldOut} onChange={e=>update({includeSoldOut:e.target.checked})}/>Hiện sản phẩm hết hàng</label>
      <label className="cs-toggle"><input type="checkbox" checked={Boolean(document.showFilters)} onChange={e=>update({showFilters:e.target.checked})}/>Cho khách lọc theo nhóm và danh mục</label>
    </section>}
    {tab==="seo"&&<section className="cs-panel cs-fields"><Field label="Tiêu đề SEO" value={document.seoTitle} onChange={seoTitle=>update({seoTitle})}/>
      <Field label="Mô tả SEO" value={document.seoDescription} multiline onChange={seoDescription=>update({seoDescription})}/></section>}
    {tab==="layout"&&<div className="cs-builder">
      <aside className="cs-panel cs-tree"><h3>Các khối nội dung</h3><button className="cs-primary" onClick={()=>setLibrary(true)} disabled={blocks.length>=100}>＋ Thêm khối</button>
        <p className="cs-muted">Kéo thả hoặc dùng nút lên xuống trong cài đặt.</p>
        {blocks.map((b,i)=><button key={b.id} draggable onDragStart={()=>{drag.current=b.id;}} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(drag.current)move(drag.current,i);drag.current=null;}} className={"cs-tree-item "+(selected===b.id?"active":"")} onClick={()=>setSelected(b.id)}>
          <span>⠿</span><span><b>{b.config && "title" in b.config && b.config.title || blockLabels[b.type]}</b><small>{blockLabels[b.type]}{!b.enabled&&" · Đang ẩn"}</small></span></button>)}
      </aside>
      <section className="cs-panel cs-preview"><header><h3>Xem trước Storefront</h3><div className="cs-actions"><button onClick={()=>setDevice("desktop")} className={device==="desktop"?"active":""}>Desktop</button>
        <button onClick={()=>setDevice("mobile")} className={device==="mobile"?"active":""}>Mobile</button>{preview&&<a href={preview} target="_blank" rel="noreferrer">Mở tab</a>}</div></header>
        {previewError?<p role="alert">{previewError}</p>:preview?<PreviewFrame url={preview} device={device} frame={frame} onLoad={sendSelection}/>:<p className="cs-muted">{validation || "Đang chuẩn bị xem trước…"}</p>}
      </section>
      {selectedBlock?<BlockInspector key={selectedBlock.id} block={selectedBlock} landing={scope==="landing"} ctaDraft={ctaDrafts[selectedBlock.id]}
        onCtaDraftChange={d=>setCtaDrafts(old=>({...old,[selectedBlock.id]:d}))}
        onChange={b=>{if(!["collection-banner","collection-feature","image-text","video"].includes(b.type))setCtaDrafts(old=>{const next={...old};delete next[b.id];return next;});setBlocks(blocks.map(x=>x.id===b.id?b:x));}}
        onMove={moveSelected} onDelete={()=>{if(window.confirm("Xóa khối này?")){setBlocks(blocks.filter(b=>b.id!==selected));setSelected(null);}}}
        onDuplicate={()=>{if(blocks.length>=100)return;const b=structuredClone(selectedBlock);b.id=id();delete b.anchor;const next=[...blocks];next.splice(next.findIndex(x=>x.id===selected)+1,0,b);setBlocks(next);setSelected(b.id);}}/>:<aside className="cs-panel">Chọn một khối để chỉnh sửa.</aside>}
    </div>}
    </fieldset>
    {library&&<div className="cs-modal-back"><section className="cs-modal" role="dialog" aria-modal="true" aria-label="Thư viện khối">
      <header><h2>Thêm khối</h2><button onClick={()=>setLibrary(false)}>×</button></header>
      <div className="cs-library">{blockTypes.map(t=><button key={t} onClick={()=>add(t)}><span className="cs-thumbnail" aria-hidden="true">▤</span>{blockLabels[t]}</button>)}</div></section></div>}
    {revisions&&<div className="cs-modal-back"><section className="cs-modal" role="dialog" aria-modal="true" aria-label="Lịch sử phiên bản">
      <header><h2>Lịch sử phiên bản</h2><button onClick={()=>setRevisions(null)}>×</button></header>
      {!revisions.length?<p>Chưa có phiên bản đã đăng.</p>:revisions.map(r=><div className="cs-selected" key={r.version}><span>Phiên bản {r.version} · {formatDate(r.createdAt)}</span>
        {writable&&<button onClick={()=>restore(r.version)}>Khôi phục bản nháp</button>}</div>)}</section></div>}
  </div>;
}
