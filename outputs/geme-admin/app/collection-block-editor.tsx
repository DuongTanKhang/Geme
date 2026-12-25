"use client";
import { useEffect, useState } from "react";
import { safeInternal, uuid, blockTypes, createBlock, defaultLookRotation, normalizeLookRotation, type LookRotation, type LayoutBlock, type BlockType, type Media, type Target, type Cta, type ProductSource, type SurfaceStyle } from "./collection-contract";
import { SurfaceEditor } from "./collection-color-editor";
import { ReferencePicker } from "./collection-picker";
import { studioRequest } from "./collection-studio-api";
import { uploadProductImage, uploadProductVideo } from "./product-images";

export const blockLabels: Record<BlockType,string> = {
  "page-heading":"Tiêu đề trang","rich-text":"Văn bản","collection-grid":"Lưới bộ sưu tập","collection-banner":"Banner bộ sưu tập",
  "collection-feature":"Banner + sản phẩm","product-grid":"Lưới sản phẩm","product-rail":"Dải sản phẩm","shop-the-look":"Ảnh phong cách + sản phẩm",
  "product-spotlight":"Sản phẩm chủ đạo","image-text":"Ảnh và văn bản","editorial-mosaic":"Ghép ảnh","video":"Video","divider":"Khoảng cách / đường kẻ","related-collections":"Bộ sưu tập liên quan"
};
const blankMedia = ():Media=>({desktopUrl:"",alt:"",fit:"cover",focusX:50,focusY:50,aspect:"landscape"});
function Text({label,value,onChange,multiline=false}: {label:string;value:string;onChange:(v:string)=>void;multiline?:boolean}) {
  return <label className="cs-field"><span>{label}</span>{multiline?<textarea value={value} onChange={e=>onChange(e.target.value)} rows={4}/>:<input value={value} onChange={e=>onChange(e.target.value)}/>}</label>;
}
function Select({label,value,options,onChange}: {label:string;value:string|number;options:Array<string|number|[string|number,string]>;onChange:(v:string)=>void}) {
  return <label className="cs-field"><span>{label}</span><select value={value} onChange={e=>onChange(e.target.value)}>{options.map(o=>{const [v,n]=Array.isArray(o)?o:[o,String(o)];return <option key={v} value={v}>{n}</option>;})}</select></label>;
}
function Toggle({label,value,onChange}: {label:string;value:boolean;onChange:(v:boolean)=>void}) {
  return <label className="cs-toggle"><input type="checkbox" checked={value} onChange={e=>onChange(e.target.checked)}/>{label}</label>;
}
function MediaEditor({label,value,onChange,video=false}: {label:string;value?:Media;onChange:(v:Media|undefined)=>void;video?:boolean}) {
  const [error,setError]=useState(""), [busy,setBusy]=useState(false);
  const m=value || blankMedia();
  const update=(patch:Partial<Media>)=>onChange({...m,...patch});
  const upload=async(file:File|undefined,mobile:boolean)=>{
    if(!file)return;setBusy(true);setError("");
    try { const url=await (video?uploadProductVideo:uploadProductImage)(file,file.name,label); update(mobile?{mobileUrl:url}:{desktopUrl:url}); }
    catch(e){setError(e instanceof Error?e.message:"Không tải được tệp.");} finally{setBusy(false);}
  };
  return <details className="cs-details" open={Boolean(value)}><summary>{label}</summary>
    {m.desktopUrl && !video && <img className="cs-media-preview" src={m.desktopUrl} alt={m.alt}/>}
    <Text label="Đường dẫn desktop" value={m.desktopUrl} onChange={v=>update({desktopUrl:v})}/>
    <label className="cs-field"><span>{busy?"Đang tải…":"Tải tệp"}</span><input type="file" accept={video?"video/mp4,video/webm":"image/*"} disabled={busy} onChange={e=>void upload(e.target.files?.[0],false)}/></label>
    {!video && <>
      <Text label="Đường dẫn mobile (tùy chọn)" value={m.mobileUrl || ""} onChange={v=>update({mobileUrl:v})}/>
      <label className="cs-field"><span>Tải ảnh mobile</span><input type="file" accept="image/*" disabled={busy} onChange={e=>void upload(e.target.files?.[0],true)}/></label>
      <Text label="Văn bản thay thế" value={m.alt} onChange={v=>update({alt:v})}/>
      <Select label="Tỷ lệ desktop" value={m.aspect} options={["wide","landscape","square","portrait"]} onChange={v=>update({aspect:v as Media["aspect"]})}/>
      <Select label="Tỷ lệ mobile" value={m.mobileAspect || m.aspect} options={["wide","landscape","square","portrait"]} onChange={v=>update({mobileAspect:v as Media["aspect"]})}/>
      <Select label="Cách đặt ảnh" value={m.fit} options={[["cover","Phủ khung"],["contain","Vừa khung"]]} onChange={v=>update({fit:v as Media["fit"]})}/>
      {(["focusX","focusY"] as const).map((k,i)=><label className="cs-field" key={k}><span>{i?"Điểm dọc":"Điểm ngang"} · {m[k]}%</span><input type="range" min="0" max="100" value={m[k]} onChange={e=>update({[k]:Number(e.target.value)})}/></label>)}
    </>}
    {error && <p role="alert">{error}</p>}
    {value && <button type="button" onClick={()=>onChange(undefined)}>Bỏ media</button>}
  </details>;
}
function TargetEditor({value,onChange}: {value?:Target;onChange:(v:Target|undefined)=>void}) {
  const kind=value?.kind || "none";
  return <div className="cs-fields"><Select label="Đích liên kết" value={kind} options={[["none","Không có"],["collection","Bộ sưu tập"],["product","Sản phẩm"],["internal","Đường dẫn nội bộ"]]} onChange={k=>onChange(k==="none"?undefined:k==="internal"?{kind:"internal",href:""}:{kind:k as "product"|"collection",id:""})}/>
    {value?.kind==="internal" && <Text label="Đường dẫn" value={value.href} onChange={href=>onChange({...value,href})}/>}
    {value && value.kind!=="internal" && <ReferencePicker kind={value.kind} value={value.id?[value.id]:[]} max={1} label="Chọn đích" onChange={ids=>onChange({...value,id:ids[0] || ""})}/>}
  </div>;
}
export type CtaDraft = { enabled:boolean; label:string; target?:Target };
export function completeCta(d:CtaDraft):Cta|undefined {
  const t=d.target;
  return d.enabled && d.label.trim().length>0 && d.label.trim().length<=100 && t &&
    (t.kind==="internal" ? safeInternal(t.href) : uuid(t.id)) ? {label:d.label.trim(),target:t} : undefined;
}
export function incompleteCta(d:CtaDraft|undefined) { return Boolean(d?.enabled && !completeCta(d)); }
type ReferenceStatus = {id:string;slug?:string;status?:string;storefrontVisible:boolean};
function CtaEditor({value,onChange,draft,onDraftChange}: {value?:Cta;onChange:(v:Cta|undefined)=>void;draft?:CtaDraft;onDraftChange:(d:CtaDraft)=>void}) {
  const d=draft || {enabled:Boolean(value),label:value?.label || "",target:value?.target};
  const [reference,setReference]=useState<ReferenceStatus|null|undefined>(undefined);
  const t=d.target, refId=t && t.kind!=="internal" ? t.id : "", kind=t?.kind;
  useEffect(()=>{
    if(!refId){setReference(undefined);return;}
    const controller=new AbortController();setReference(undefined);
    studioRequest<{products:ReferenceStatus[];collections:ReferenceStatus[]}>("/references","POST",
      {productIds:kind==="product"?[refId]:[],collectionIds:kind==="collection"?[refId]:[]},controller.signal)
      .then(r=>setReference((kind==="product"?r.products:r.collections).find(x=>x.id===refId) || null))
      .catch(()=>{if(!controller.signal.aborted)setReference(null);});
    return()=>controller.abort();
  },[kind,refId]);
  const update=(patch:Partial<CtaDraft>)=>{const next={...d,...patch};onDraftChange(next);onChange(completeCta(next));};
  const validRef=reference?.id===refId ? reference : undefined;
  const path=t?.kind==="internal" ? (safeInternal(t.href)?t.href:"") :
    validRef?.storefrontVisible && validRef.slug ? (kind==="collection"?"/collections/":"/san-pham/")+validRef.slug : "";
  return <details className="cs-details" open={d.enabled || undefined}><summary>Nút liên kết</summary>
    <Toggle label="Hiển thị nút liên kết" value={d.enabled} onChange={enabled=>update({enabled})}/>
    {d.enabled && <>
      <Text label="Nhãn nút" value={d.label} onChange={label=>update({label})}/>
      <TargetEditor value={t} onChange={target=>update({target})}/>
      {refId && reference===undefined && <small>Đang kiểm tra đích…</small>}
      {refId && reference===null && <p role="alert">Không tìm thấy đích hoặc không thể kiểm tra trạng thái.</p>}
      {validRef && <small>Trạng thái đích · {validRef.status==="PUBLISHED"?"Đã đăng":validRef.status==="ACTIVE"?"Hoạt động":validRef.status==="DRAFT"?"Bản nháp":validRef.status==="HIDDEN"?"Đã ẩn":"Không còn hiển thị"}</small>}
      {kind==="collection" && validRef && !validRef.storefrontVisible && <p className="cs-warning">Bộ sưu tập đích chưa được đăng hoặc đang ẩn nên nút chưa thể hiển thị trên Storefront.</p>}
      {kind==="product" && validRef && !validRef.storefrontVisible && <p className="cs-warning">Sản phẩm đích không còn hiển thị trên Storefront.</p>}
      {path && <small>Đường dẫn xem trước · {path}</small>}
      {incompleteCta(d) && <p className="cs-warning" role="status">Hãy nhập nhãn và chọn đích hợp lệ. Bản nháp có thể lưu, nhưng cần hoàn tất trước khi đăng.</p>}
    </>}
  </details>;
}
function SourceEditor({value,onChange,look=false,all=false,landing=false}: {value:ProductSource;onChange:(v:ProductSource)=>void;look?:boolean;all?:boolean;landing?:boolean}) {
  const options:Array<[string,string]>=[["manual","Chọn thủ công"],["collection","Bộ sưu tập"]];
  if(!landing || value.mode==="current-collection") options.push(["current-collection","Bộ sưu tập hiện tại"]);
  return <div className="cs-fields"><Select label="Nguồn sản phẩm" value={value.mode} options={options} onChange={m=>onChange(m==="manual"?{mode:"manual",productIds:[]}:m==="collection"?{mode:"collection",collectionId:"",sort:"curated",limit:look?10:4}:{mode:"current-collection",sort:"curated",limit:look?10:24})}/>
    {landing && value.mode==="current-collection" && <p role="alert">Trang tổng hợp không có bộ sưu tập hiện tại. Hãy chọn nguồn khác.</p>}
    {value.mode==="manual" ? <><ReferencePicker kind="product" value={value.productIds} max={look?1000:24} onChange={productIds=>onChange({...value,productIds})}/>{look && <small>Đã chọn {value.productIds.length} sản phẩm</small>}</> : <>
      {value.mode==="collection" && <ReferencePicker kind="collection" value={value.collectionId?[value.collectionId]:[]} max={1} label="Chọn bộ sưu tập" onChange={ids=>onChange({...value,collectionId:ids[0] || ""})}/>}
      <Select label="Sắp xếp" value={value.sort} options={[["curated","Thứ tự tuyển chọn"],["newest","Mới nhất"],["price-asc","Giá tăng"],["price-desc","Giá giảm"]]} onChange={sort=>onChange({...value,sort:sort as typeof value.sort})}/>
      {look ? !all && <label className="cs-field">Tổng sản phẩm luân phiên
        <input type="number" min={1} max={1000} value={value.limit} onChange={e=>{const n=Number(e.target.value);if(Number.isInteger(n)&&n>=1&&n<=1000)onChange({...value,limit:n});}}/>
      </label> : <Select label="Giới hạn" value={value.limit} options={Array.from({length:24},(_,i)=>i+1)} onChange={limit=>onChange({...value,limit:Number(limit)})}/>}
    </>}
  </div>;
}
export function BlockInspector({block,onChange,onDuplicate,onDelete,onMove,landing=false,ctaDraft,onCtaDraftChange}: {block:LayoutBlock;onChange:(b:LayoutBlock)=>void;onDuplicate:()=>void;onDelete:()=>void;onMove:(n:number)=>void;landing?:boolean;ctaDraft?:CtaDraft;onCtaDraftChange:(d:CtaDraft)=>void}) {
  const c=block.config as unknown as Record<string,unknown>;
  const config=(patch:Record<string,unknown>)=>onChange({...block,config:{...c,...patch}} as LayoutBlock);
  const appearance=(key:string,value:string)=>onChange({...block,appearance:{...block.appearance,[key]:value}});
  const text=(key:string,label:string,multi=false)=><Text key={key} label={label} value={String(c[key] || "")} onChange={v=>config({[key]:v})} multiline={multi}/>;
  const select=(key:string,label:string,options:Array<string|number|[string|number,string]>,numeric=false)=><Select key={key} label={label} value={String(c[key] ?? "")} options={options} onChange={v=>config({[key]:numeric?Number(v):v})}/>;
  const toggle=(key:string,label:string)=><Toggle key={key} label={label} value={Boolean(c[key])} onChange={v=>config({[key]:v})}/>;
  const [tab,setTab]=useState<"content"|"appearance">("content");
  const look=block.type==="shop-the-look" || block.type==="collection-feature" ? normalizeLookRotation(block.config.rotation) : null;
  const rotating=block.type==="shop-the-look" || block.type==="collection-feature";
  const rotationEnabled=rotating && Boolean(c.rotation);
  const updateLook=(patch:Partial<LookRotation>)=>config({rotation:{...look,...patch}});
  const changeType=(type:BlockType)=>{
    const next=createBlock(type,block.id), nc=next.config as unknown as Record<string,unknown>;
    for(const key of ["eyebrow","title","description","media","source","bannerHeight","cta","variant","texture"]) {
      const bannerTypes=["collection-banner","collection-feature"];
      const accepts=key==="cta" ? ["collection-banner","collection-feature","image-text","video"].includes(type)
        : key==="variant" || key==="texture" ? bannerTypes.includes(type) && bannerTypes.includes(block.type)
        : key==="media" ? ["collection-banner","collection-feature","shop-the-look","product-spotlight","image-text"].includes(type)
        : key==="source" || key==="bannerHeight" ? key in nc
        : type!=="divider";
      if(key in c && accepts) nc[key]=c[key];
    }
    if(type!=="shop-the-look" && type!=="collection-feature" && nc.source && typeof nc.source==="object") {
      const source=nc.source as ProductSource;
      nc.source=source.mode==="manual" ? {...source,productIds:source.productIds.slice(0,24)} : {...source,limit:Math.min(24,source.limit)};
    }
    onChange({...next,enabled:block.enabled,visibility:block.visibility,anchor:block.anchor,appearance:block.appearance});
  };
  return <aside className="cs-inspector"><h3>Cài đặt khối</h3><p className="cs-muted">{blockLabels[block.type]}</p>
    <div className="cs-tabs"><button className={tab==="content"?"active":""} onClick={()=>setTab("content")}>Nội dung</button><button className={tab==="appearance"?"active":""} onClick={()=>setTab("appearance")}>Hiển thị</button></div>
    {tab==="content" ? <div className="cs-fields">
      <Select label="Loại khối" value={block.type} options={blockTypes.map(t=>[t,blockLabels[t]])} onChange={v=>changeType(v as BlockType)}/>
      {block.type!=="divider" && <>
        {text("eyebrow","Nhãn nhỏ")}{text("title","Tiêu đề")}{text("description","Mô tả",true)}
      </>}
      {["collection-banner","collection-feature"].includes(block.type) && <>
        {select("variant","Mẫu banner",[["image-right","Ảnh phải"],["image-left","Ảnh trái"],["full-image","Toàn chiều"],["centered","Căn giữa"]])}
        <MediaEditor label="Ảnh banner" value={c.media as Media|undefined} onChange={media=>config({media})}/>
        <MediaEditor label="Ảnh nền phụ" value={c.texture as Media|undefined} onChange={texture=>config({texture})}/>
        <CtaEditor value={c.cta as Cta|undefined} draft={ctaDraft} onDraftChange={onCtaDraftChange} onChange={cta=>config({cta})}/>
      </>}
      {block.type==="collection-feature" && <>{toggle("showBanner","Hiện banner")}{toggle("showProducts","Hiện sản phẩm")}
        {text("productTitle","Tiêu đề khu sản phẩm")}{text("productDescription","Mô tả khu sản phẩm",true)}
        {block.config.grid.desktop>4 && <p role="alert">Lưới cũ có hơn 4 cột. Khối chỉ hiển thị tối đa 4 sản phẩm. <button type="button" onClick={()=>config({grid:{...block.config.grid,desktop:4}})}>Chỉnh về 4</button></p>}
      </>}
      {["collection-grid","related-collections"].includes(block.type) && <ReferencePicker kind="collection" value={(c.collectionIds || []) as string[]} max={100} label="Chọn bộ sưu tập" onChange={collectionIds=>config({collectionIds})}/>}
      {block.type==="collection-grid" && <>{select("desktop","Cột desktop",[2,3,4],true)}{select("mobile","Cột mobile",[1,2],true)}
        {select("variant","Kiểu lưới",[["grid","Đều"],["editorial","Bất đối xứng"],["compact","Gọn"]])}
        {toggle("showName","Hiện tên")}{toggle("showDescription","Hiện mô tả")}{toggle("showCount","Hiện số sản phẩm")}{toggle("showArrow","Hiện mũi tên")}</>}
      {"source" in c && <SourceEditor value={c.source as ProductSource} look={rotating && (block.type==="collection-feature" || rotationEnabled)} all={look?.allProducts} landing={landing && rotating} onChange={source=>config({source})}/>}
      {rotating && <div className="cs-fields"><h4>Bố cục & chuyển sản phẩm</h4>
        {!rotationEnabled ? <><small>Khối cũ đang hiển thị tĩnh.</small><button type="button" onClick={()=>config({rotation:{...defaultLookRotation}})}>Bật cấu hình chuyển sản phẩm</button></> : <>
          {(c.source as ProductSource).mode!=="manual" && <Toggle label="Dùng toàn bộ sản phẩm trong bộ sưu tập" value={Boolean(look?.allProducts)} onChange={allProducts=>updateLook({allProducts})}/>}
          <Select label="Số ô sản phẩm hiển thị" value={look!.visibleCount} options={block.type==="shop-the-look"?[1,2,3,4,5,6]:[1,2,3,4]} onChange={v=>updateLook({visibleCount:Number(v) as LookRotation["visibleCount"]})}/>
          <Toggle label="Tự động chuyển sản phẩm" value={look!.autoplay} onChange={autoplay=>updateLook({autoplay})}/>
          <label className="cs-field">Thời gian chuyển<select disabled={!look!.autoplay} value={look!.intervalSec} onChange={e=>updateLook({intervalSec:Number(e.target.value) as LookRotation["intervalSec"]})}>{[5,7,10,15].map(n=><option key={n} value={n}>{n} giây</option>)}</select></label>
          <Select label="Hiệu ứng" value={look!.transition} options={[["fade","Mờ dần"],["none","Không hiệu ứng"]]} onChange={transition=>updateLook({transition:transition as LookRotation["transition"]})}/>
          <small>{look!.visibleCount} ô hiển thị · {(c.source as ProductSource).mode==="manual" ? (c.source as Extract<ProductSource,{mode:"manual"}>).productIds.length : look!.allProducts ? "Toàn bộ" : "Tối đa "+(c.source as Extract<ProductSource,{limit:number}>).limit} sản phẩm luân phiên · đổi nhóm sau mỗi {look!.intervalSec} giây khi bật tự động. Chỉ hiển thị sản phẩm hợp lệ.</small>
        </>}
      </div>}
      {["product-grid","product-rail"].includes(block.type) && <>
        {select("limit","Số sản phẩm",Array.from({length:24},(_,i)=>i+1),true)}
        {(["desktop","tablet","mobile","aspect"] as const).map(k=>{const grid=c.grid as Record<string,string|number>;const opts=k==="desktop"?[2,3,4,5,6]:k==="tablet"?[2,3,4]:k==="mobile"?[1,2]:["square","portrait","landscape"];return <Select key={k} label={"Lưới · "+k} value={grid[k]} options={opts} onChange={v=>config({grid:{...grid,[k]:k==="aspect"?v:Number(v)}})}/>;})}
        {toggle("inStock","Chỉ sản phẩm còn hàng")}{toggle("showPrice","Hiện giá")}{toggle("showWishlist","Hiện yêu thích")}{toggle("showQuickAdd","Hiện thêm giỏ")}{toggle("showViewAll","Hiện xem tất cả")}{text("viewAllLabel","Nhãn xem tất cả")}
      </>}
      {block.type==="collection-feature" && <div className="cs-fields">
        {toggle("inStock","Chỉ sản phẩm còn hàng")}{toggle("showPrice","Hiện giá")}{toggle("showWishlist","Hiện yêu thích")}{toggle("showQuickAdd","Hiện thêm giỏ")}
      </div>}
      {["shop-the-look","image-text","product-spotlight"].includes(block.type) && <>
        <MediaEditor label="Ảnh phong cách" value={c.media as Media|undefined} onChange={media=>config({media})}/>
        {select("side","Vị trí ảnh",[["left","Trái"],["right","Phải"]])}
      </>}
      {block.type==="product-spotlight" && <><ReferencePicker kind="product" max={1} value={c.productId?[String(c.productId)]:[]} onChange={ids=>config({productId:ids[0] || ""})}/>{text("ctaLabel","Nhãn nút")}</>}
      {block.type==="image-text" && <CtaEditor value={c.cta as Cta|undefined} draft={ctaDraft} onDraftChange={onCtaDraftChange} onChange={cta=>config({cta})}/>}
      {block.type==="shop-the-look" && <details className="cs-details"><summary>Điểm tương tác trên ảnh</summary>
        {((c.hotspots || []) as Array<{productId:string;x:number;y:number}>).map((h,i,all)=><div className="cs-fields" key={h.productId}>
          <ReferencePicker kind="product" max={1} value={[h.productId]} onChange={ids=>config({hotspots:all.map((x,n)=>n===i?{...x,productId:ids[0] || ""}:x)})}/>
          {(["x","y"] as const).map(k=><label key={k} className="cs-field">{k.toUpperCase()} · {h[k]}%<input type="range" min="0" max="100" value={h[k]} onChange={e=>config({hotspots:all.map((x,n)=>n===i?{...x,[k]:Number(e.target.value)}:x)})}/></label>)}
          <button onClick={()=>config({hotspots:all.filter((_,n)=>n!==i)})}>Xóa điểm</button>
        </div>)}
        <ReferencePicker kind="product" max={1} label="Chọn sản phẩm cho điểm mới" value={[]} onChange={ids=>{const all=(c.hotspots || []) as unknown[];if(ids[0]&&all.length<4)config({hotspots:[...all,{productId:ids[0],x:50,y:50}]});}}/>
      </details>}
      {block.type==="editorial-mosaic" && <>{((c.items || []) as Array<{media:Media;target?:Target}>).map((item,i,all)=><div className="cs-fields" key={i}>
        <MediaEditor label={"Ảnh "+(i+1)} value={item.media} onChange={media=>config({items:media?all.map((x,n)=>n===i?{...x,media}:x):all.filter((_,n)=>n!==i)})}/>
        <TargetEditor value={item.target} onChange={target=>config({items:all.map((x,n)=>n===i?{...x,target}:x)})}/>
      </div>)}<button disabled={((c.items || []) as unknown[]).length>=4} onClick={()=>config({items:[...((c.items || []) as unknown[]),{media:blankMedia()}]})}>＋ Thêm ảnh</button></>}
      {block.type==="video" && <>{text("url","Đường dẫn video")}
        <label className="cs-field">Tải video<input type="file" accept="video/mp4,video/webm" onChange={async e=>{const f=e.target.files?.[0];if(f){try{config({url:await uploadProductVideo(f,f.name,"Video bộ sưu tập")});}catch(err){alert(err instanceof Error?err.message:"Không tải được video.");}}}}/></label>
        <MediaEditor label="Ảnh poster" value={c.poster as Media|undefined} onChange={poster=>config({poster})}/>
        {toggle("autoplay","Tự phát khi xem") }<CtaEditor value={c.cta as Cta|undefined} draft={ctaDraft} onDraftChange={onCtaDraftChange} onChange={cta=>config({cta})}/>
      </>}
      {block.type==="divider" && <>{select("spacing","Khoảng cách",["none","xs","sm","md","lg","xl"])}{toggle("line","Hiện đường kẻ")}</>}
    </div> : <div className="cs-fields">
      <Select label="Thiết bị" value={block.visibility} options={[["all","Tất cả"],["desktop","Desktop"],["mobile","Mobile"]]} onChange={v=>onChange({...block,visibility:v as LayoutBlock["visibility"]})}/>
      <SurfaceEditor label={block.type==="collection-feature"?"Màu banner": "Màu nền"} value={block.appearance.customSurface} theme={block.appearance.theme} onChange={customSurface=>onChange({...block,appearance:{...block.appearance,customSurface}})}/>
      {(block.type==="collection-banner" || block.type==="collection-feature") && <Select label="Chiều cao banner" value={block.config.bannerHeight || "auto"} options={[["auto","Tự động"],["compact","Gọn"],["standard","Tiêu chuẩn"],["tall","Lớn"]]} onChange={bannerHeight=>config({bannerHeight})}/>}
      {block.type==="collection-feature" && <SurfaceEditor label="Màu khu sản phẩm" value={block.config.productSurface} theme="paper" onChange={(productSurface:SurfaceStyle|undefined)=>config({productSurface})}/>}
      {([["width",["container","wide","full"]],["top",["none","xs","sm","md","lg","xl"]],["bottom",["none","xs","sm","md","lg","xl"]],["gap",["none","xs","sm","md","lg","xl"]],["align",["left","center","right"]],["scale",["small","normal","large","display"]]] as const).map(([key,options])=><Select key={key} label={{width:"Chiều rộng",top:"Khoảng trên",bottom:"Khoảng dưới",gap:"Khoảng cách",align:"Căn chữ",scale:"Cỡ tiêu đề"}[key]} value={block.appearance[key]} options={[...options]} onChange={v=>appearance(key,v)}/>)}
      <Toggle label="Hiển thị khối" value={block.enabled} onChange={enabled=>onChange({...block,enabled})}/>
    </div>}
    <div className="cs-actions"><button onClick={()=>onMove(-1)}>↑ Lên</button><button onClick={()=>onMove(1)}>↓ Xuống</button><button onClick={onDuplicate}>Nhân bản</button><button className="cs-danger" onClick={onDelete}>Xóa</button></div>
  </aside>;
}
