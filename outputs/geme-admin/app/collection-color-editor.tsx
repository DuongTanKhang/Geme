"use client";
import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from "react";
import { hexColor, resolveSurface, themeColors, type BackgroundStyle, type SurfaceStyle, type Theme } from "./collection-contract";

const names:Record<Theme,string>={paper:"Paper",white:"White","soft-sage":"Soft Sage","warm-neutral":"Warm Neutral",emerald:"Emerald",charcoal:"Charcoal"};
const clamp=(n:number,min=0,max=100)=>Math.max(min,Math.min(max,n));
type HSV={h:number;s:number;v:number};
export function hexToHsv(hex:string):HSV {
  const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255);
  const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;
  const h=!d?0:max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4;
  return {h:Math.round(h*60)%360,s:max?Math.round(d/max*100):0,v:Math.round(max*100)};
}
export function hsvToHex({h,s,v}:HSV) {
  const c=v/100*s/100,x=c*(1-Math.abs(h/60%2-1)),m=v/100-c;
  const a=h<60?[c,x,0]:h<120?[x,c,0]:h<180?[0,c,x]:h<240?[0,x,c]:h<300?[x,0,c]:[c,0,x];
  return "#"+a.map(n=>Math.round((n+m)*255).toString(16).padStart(2,"0")).join("").toUpperCase();
}
function HexInput({value,onChange,label}:{value:string;onChange:(v:string)=>void;label:string}) {
  const [text,setText]=useState(value);
  useEffect(()=>setText(value),[value]);
  const normalize=(v:string)=>/^#[0-9a-f]{3}$/i.test(v)?"#"+v.slice(1).split("").map(c=>c+c).join(""):v;
  return <label className="cs-field"><span>{label}</span><input value={text} maxLength={7} spellCheck={false}
    onChange={e=>{const v=e.target.value;setText(v);if(hexColor(v))onChange(v.toUpperCase());}}
    onBlur={()=>{const v=normalize(text);if(hexColor(v)){setText(v.toUpperCase());onChange(v.toUpperCase());}else setText(value);}}/></label>;
}
function Range({label,value,max=100,onChange}:{label:string;value:number;max?:number;onChange:(n:number)=>void}) {
  return <label className="cs-field"><span>{label} · {value}</span><input type="range" min={0} max={max} step={1} value={value} onChange={e=>onChange(Number(e.target.value))}/></label>;
}
function ColorPicker({hex,onChange}:{hex:string;onChange:(v:string)=>void}) {
  const [hsv,setHsv]=useState(()=>hexToHsv(hex));
  const last=useRef(hex);
  useEffect(()=>{if(last.current.toUpperCase()!==hex.toUpperCase()){last.current=hex;setHsv(hexToHsv(hex));}},[hex]);
  const update=(next:HSV)=>{setHsv(next);const v=hsvToHex(next);last.current=v;onChange(v);};
  const pointer=(e:PointerEvent<HTMLDivElement>)=>{
    const r=e.currentTarget.getBoundingClientRect();
    update({...hsv,s:Math.round(clamp((e.clientX-r.left)/r.width*100)),v:Math.round(100-clamp((e.clientY-r.top)/r.height*100))});
  };
  const keyboard=(e:KeyboardEvent<HTMLDivElement>)=>{
    const d=e.shiftKey?10:1;let n={...hsv};
    if(e.key==="ArrowLeft")n.s-=d;else if(e.key==="ArrowRight")n.s+=d;
    else if(e.key==="ArrowUp")n.v+=d;else if(e.key==="ArrowDown")n.v-=d;else return;
    e.preventDefault();update({...n,s:clamp(n.s),v:clamp(n.v)});
  };
  return <div className="cs-color-picker">
    <div className="cs-sv-plane" role="group" aria-label="Chọn độ bão hòa và độ sáng bằng phím mũi tên" tabIndex={0}
      style={{backgroundColor:"hsl("+hsv.h+",100%,50%)"}}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);pointer(e);}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))pointer(e);}} onKeyDown={keyboard}>
      <span style={{left:hsv.s+"%",top:(100-hsv.v)+"%"}}/>
    </div>
    <Range label="Sắc độ" value={hsv.h} max={359} onChange={h=>update({...hsv,h})}/>
    <Range label="Bão hòa" value={hsv.s} onChange={s=>update({...hsv,s})}/>
    <Range label="Độ sáng" value={hsv.v} onChange={v=>update({...hsv,v})}/>
    <HexInput label="Mã HEX" value={hex} onChange={v=>{last.current=v;setHsv(hexToHsv(v));onChange(v);}}/>
  </div>;
}
export function SurfaceEditor({label,value,theme,onChange}:{label:string;value?:SurfaceStyle;theme:Theme;onChange:(v:SurfaceStyle|undefined)=>void}) {
  const initial=():SurfaceStyle=>({background:{mode:"preset",theme},textColor:"auto",ctaColor:"auto"});
  const [draft,setDraft]=useState<SurfaceStyle>(value||initial);
  const latest=useRef(draft), callback=useRef(onChange);
  const emitted=useRef(JSON.stringify(value)), external=useRef(JSON.stringify(value));
  const memory=useRef<{preset:Theme;solid:Extract<BackgroundStyle,{mode:"solid"}>;gradient:Extract<BackgroundStyle,{mode:"gradient"}>}>({
    preset:theme,
    solid:{mode:"solid",hex:themeColors[theme],opacity:100},
    gradient:{mode:"gradient",angle:135,stops:[{hex:themeColors[theme],opacity:100,position:0},{hex:"#E4ECE5",opacity:100,position:100}]}
  });
  callback.current=onChange;
  useEffect(()=>{
    const s=JSON.stringify(value);
    if(s!==external.current){external.current=s;if(s!==emitted.current){const next=value||initial();latest.current=next;setDraft(next);}}
  // A theme change is reflected by the preset selection below.
  },[value,theme]);
  const change=(next:SurfaceStyle|undefined,immediate=false)=>{
    const d=next||initial();latest.current=d;setDraft(d);
    // The studio debounces preview requests; keep the document current for immediate saves.
    emitted.current=JSON.stringify(next);callback.current(next);
  };
  const bg=draft.background;
  if(bg.mode==="preset")memory.current.preset=bg.theme;
  if(bg.mode==="solid")memory.current.solid=bg;
  if(bg.mode==="gradient")memory.current.gradient=bg;
  const setBg=(background:BackgroundStyle)=>change({...latest.current,background});
  const resolved=resolveSurface(draft,theme);
  const updateStop=(index:number,patch:Partial<{hex:string;opacity:number;position:number}>)=>{
    const current=latest.current.background;if(current.mode!=="gradient")return;
    const stops=current.stops.map((s,i)=>i===index?{...s,...patch}:s);
    if(patch.position!==undefined)stops[index].position=clamp(patch.position,index?stops[index-1].position:0,index<stops.length-1?stops[index+1].position:100);
    setBg({...current,stops});
  };
  return <fieldset className="cs-surface-editor"><legend>{label}</legend>
    <label className="cs-field"><span>Kiểu nền</span><select value={bg.mode} onChange={e=>{
      const mode=e.target.value;setBg(mode==="preset"?{mode,theme:memory.current.preset}:mode==="solid"?memory.current.solid:memory.current.gradient);
    }}><option value="preset">Màu có sẵn</option><option value="solid">Màu tùy chỉnh</option><option value="gradient">Gradient</option></select></label>
    {bg.mode==="preset" && <div className="cs-palette">{(Object.keys(themeColors) as Theme[]).map(t=><button type="button" key={t} aria-pressed={bg.theme===t} onClick={()=>setBg({mode:"preset",theme:t})}>
      <i style={{backgroundColor:themeColors[t]}}/>{names[t]}</button>)}</div>}
    {bg.mode==="solid" && <><ColorPicker hex={bg.hex} onChange={hex=>setBg({...memory.current.solid,hex})}/>
      <Range label="Độ đục" value={bg.opacity} onChange={opacity=>setBg({...memory.current.solid,opacity})}/></>}
    {bg.mode==="gradient" && <>
      <div className="cs-surface-sample" style={{background:resolved.background}}/>
      <Range label="Góc" max={359} value={bg.angle} onChange={angle=>setBg({...bg,angle})}/>
      {bg.stops.map((s,i)=><details className="cs-details" key={i} open={i===0 || undefined}><summary>Màu {i+1} · {s.hex}</summary>
        <ColorPicker hex={s.hex} onChange={hex=>updateStop(i,{hex})}/>
        <Range label="Độ đục" value={s.opacity} onChange={opacity=>updateStop(i,{opacity})}/>
        <Range label="Vị trí" value={s.position} onChange={position=>updateStop(i,{position})}/>
        {bg.stops.length===3 && <button type="button" onClick={()=>setBg({...bg,stops:bg.stops.filter((_,n)=>n!==i)})}>Xóa màu</button>}
      </details>)}
      {bg.stops.length===2 && <button type="button" onClick={()=>setBg({...bg,stops:[bg.stops[0],{hex:"#EBE7DF",opacity:100,position:Math.round((bg.stops[0].position+bg.stops[1].position)/2)},bg.stops[1]]})}>＋ Thêm màu</button>}
    </>}
    <div className="cs-surface-sample" style={{background:resolved.background,color:resolved.foreground}}>Xem trước màu chữ</div>
    {(["textColor","ctaColor"] as const).map(k=><details className="cs-details" key={k}><summary>{k==="textColor"?"Màu chữ":"Màu CTA"} · {draft[k] && draft[k]!=="auto"?draft[k]:"Tự động"}</summary>
      <label className="cs-toggle"><input type="checkbox" checked={!!draft[k] && draft[k]!=="auto"} onChange={e=>change({...latest.current,[k]:e.target.checked?"#123F36":"auto"})}/>Tùy chỉnh</label>
      {draft[k] && draft[k]!=="auto" && <ColorPicker hex={draft[k]!} onChange={hex=>change({...latest.current,[k]:hex})}/>}
    </details>)}
    {resolved.needsReview && <p role="alert">Độ tương phản {resolved.contrast.toFixed(1)}:1 chưa đạt 4.5:1. Hãy chỉnh màu hoặc dùng màu tự động.
      <button type="button" onClick={()=>change({...latest.current,textColor:"auto",ctaColor:"auto"})}>Dùng màu tự động</button></p>}
    <button type="button" onClick={()=>{memory.current.solid={mode:"solid",hex:themeColors[theme],opacity:100};change(undefined,true);}}>Dùng màu mặc định</button>
  </fieldset>;
}
