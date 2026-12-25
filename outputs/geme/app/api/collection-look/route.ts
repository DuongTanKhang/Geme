import { normalizeApiBaseUrl } from "../../lib/api-base";
import { previewSessionHeaders } from "../../lib/private-preview";
import { uuid } from "../../lib/collection-contract";
import { asStoreProduct } from "../../lib/store-api";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow" };
const fail = (status:number) => Response.json({error:"Không tải được nhóm sản phẩm."},{status,headers});

export async function POST(request:Request) {
  if(Number(request.headers.get("content-length") || 0)>4096) return fail(413);
  let body: {context?:{kind?:string;slug?:string;token?:string};blockId?:string;revision?:number;offset?:number};
  try {
    const text=await request.text();
    if(text.length>4096) return fail(413);
    body=JSON.parse(text);
  } catch { return fail(400); }
  if(!body || !uuid(body.blockId) || !Number.isSafeInteger(body.offset) || body.offset!<0 || body.offset!>2_000_000_000 ||
    !Number.isSafeInteger(body.revision) || body.revision!<0 || !body.context) return fail(400);
  const {context,blockId,offset,revision}=body;
  const base=normalizeApiBaseUrl(process.env.GEME_API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
  let path:string, options:RequestInit={cache:"no-store",signal:AbortSignal.any([request.signal,AbortSignal.timeout(10000)])};
  if(context.kind==="preview") {
    if(typeof context.token!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(context.token)) return fail(400);
    path="/collections/public/preview/looks/"+blockId;
    options={...options,method:"POST",headers:{"Content-Type":"application/json",...await previewSessionHeaders()},body:JSON.stringify({token:context.token,offset})};
  } else {
    const slug=context.kind==="landing" ? "landing" : context.kind==="collection" && typeof context.slug==="string" &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(context.slug) && context.slug.length<=160 ? context.slug : null;
    if(!slug) return fail(400);
    const endpoint=context.kind==="landing" ? "/collections/public/landing-look/"+blockId : "/collections/public/"+slug+"/looks/"+blockId;
    options={...options,headers:await previewSessionHeaders()};
    path=endpoint+"?"+new URLSearchParams({offset:String(offset),revision:String(revision)});
  }
  try {
    const response=await fetch(base+path,options);
    if(!response.ok) return fail([404,409].includes(response.status) ? response.status : 503);
    const data=await response.json();
    return Response.json({...data,products:data.products.map(asStoreProduct)},{headers});
  } catch { return fail(503); }
}
