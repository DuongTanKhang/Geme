import test from 'node:test';
import assert from 'node:assert/strict';
import { MerchantApiService, type MerchantMethod } from './merchant-api.service.js';

const actor={id:'test-admin',email:'test@example.invalid',displayName:'Test',role:'ADMIN'};
function fixture(method:Partial<MerchantMethod>={}){
  const api=new MerchantApiService({auditLog:{create:async()=>({})}} as any,{assertPermissions:async()=>{}} as any);
  const selected={id:'products_v1.accounts.productInputs.insert',version:'products_v1',service:'accounts.productInputs',operation:'insert',description:'',httpMethod:'POST',path:'products/v1/{+parent}/productInputs:insert',parameters:{parent:{location:'path',required:true,pattern:'^accounts/[^/]+$'}},requestSchema:'ProductInput',responseSchema:'ProductInput',template:{},fields:{},mutating:true,sensitive:false,validateOnly:false,...method} as MerchantMethod;
  (api as any).cached={expires:Date.now()+10000,methods:[selected],modules:[]};
  let calls=0;(api as any).call=async()=>{calls++;return {ok:true};};
  return {api,selected,calls:()=>calls};
}
const request=(id:string)=>({methodId:id,pathParams:{parent:'accounts/5924765387'},body:{offerId:'GEME-TEST'}});
const withEnv=async(fn:()=>Promise<void>)=>{
  const before={merchant:process.env.GMC_MERCHANT_ID,mutations:process.env.GMC_MUTATIONS_ENABLED,sensitive:process.env.GMC_SENSITIVE_OPERATIONS_ENABLED};
  process.env.GMC_MERCHANT_ID='5924765387';process.env.GMC_MUTATIONS_ENABLED='false';process.env.GMC_SENSITIVE_OPERATIONS_ENABLED='false';
  try{await fn();}finally{for(const [key,value]of Object.entries({GMC_MERCHANT_ID:before.merchant,GMC_MUTATIONS_ENABLED:before.mutations,GMC_SENSITIVE_OPERATIONS_ENABLED:before.sensitive})){if(value==null)delete process.env[key];else process.env[key]=value;}}
};
test('preview of a write without validateOnly never reaches Google',()=>withEnv(async()=>{const f=fixture();assert.equal((await f.api.preview(request(f.selected.id),actor)).kind,'local_preview');assert.equal(f.calls(),0);}));
test('writes are blocked by default even with a matching confirmation',()=>withEnv(async()=>{const f=fixture();await assert.rejects(f.api.execute({...request(f.selected.id),confirmation:`XÁC NHẬN ${f.selected.id}`},actor),/đang được khóa/);assert.equal(f.calls(),0);}));
test('foreign account references in nested payloads are rejected',()=>withEnv(async()=>{const f=fixture();await assert.rejects(f.api.preview({...request(f.selected.id),body:{nested:[{dataSource:'accounts/123456/dataSources/9'}]}},actor),/Chỉ được thao tác/);assert.equal(f.calls(),0);}));
test('numeric account IDs in payload cannot target another account',()=>withEnv(async()=>{const f=fixture();await assert.rejects(f.api.preview({...request(f.selected.id),body:{accountId:123456}},actor),/không thuộc/);assert.equal(f.calls(),0);}));
test('sensitive method preview does not read customer information',()=>withEnv(async()=>{const f=fixture({mutating:false,sensitive:true,httpMethod:'GET'});assert.equal((await f.api.preview(request(f.selected.id),actor)).kind,'local_preview');assert.equal(f.calls(),0);}));
test('unknown methods and array bodies are rejected before network calls',()=>withEnv(async()=>{const f=fixture();await assert.rejects(f.api.preview(request('unknown'),actor),/không có trong/);await assert.rejects(f.api.preview({...request(f.selected.id),body:[]},actor),/đối tượng JSON/);assert.equal(f.calls(),0);}));
test('live writes require an exact confirmation and record audit before network',()=>withEnv(async()=>{const f=fixture();process.env.GMC_MUTATIONS_ENABLED='true';await assert.rejects(f.api.execute(request(f.selected.id),actor),/câu xác nhận/);assert.equal(f.calls(),0);const sequence:string[]=[];(f.api as any).prisma.auditLog.create=async()=>{sequence.push('audit');return {};};(f.api as any).call=async()=>{sequence.push('google');return {};};await f.api.execute({...request(f.selected.id),confirmation:`XÁC NHẬN ${f.selected.id}`},actor);assert.deepEqual(sequence,['audit','google','audit']);}));

test('product editor checks source ownership and builds a narrow update mask',()=>withEnv(async()=>{
  const f=fixture();
  (f.api as any).cached.methods=[
    {id:'products_v1.accounts.products.get',mutating:false},
    {id:'datasources_v1.accounts.dataSources.get',mutating:false}
  ];
  let sourceType='FILE';
  (f.api as any).call=async(method:any)=>method.id.startsWith('products_')
    ? {dataSource:'accounts/5924765387/dataSources/123',productAttributes:{title:'Cũ'}}
    : {input:sourceType};
  const change={operation:'product.update',productName:'accounts/5924765387/products/vi~VN~SKU1',changes:{title:'Mới'},original:{title:'Cũ'}};
  await assert.rejects(f.api.settingsChange(change,actor),/không phải API/);
  sourceType='API';
  (f.api as any).preview=async(input:any)=>input;
  const input:any=await f.api.settingsChange(change,actor);
  assert.equal(input.methodId,'products_v1.accounts.productInputs.patch');
  assert.equal(input.queryParams.updateMask,'productAttributes.title');
  assert.deepEqual(input.body,{productAttributes:{title:'Mới'}});
  assert.match(input.pathParams.name,/\/productInputs\/[A-Za-z0-9_-]+$/);
}));
