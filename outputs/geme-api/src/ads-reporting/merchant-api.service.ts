import { BadGatewayException, BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { AdminIdentity } from '../admin-auth/admin-auth.service.js';
import { AdminPermissionService } from '../admin-auth/admin-permissions.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { productTextChanges, returnPolicyBody, shippingSettingsBody } from './merchant-settings.js';

type Parameter = { type?: string; location?: string; required?: boolean; pattern?: string; repeated?: boolean; description?: string; enum?: string[] };
type Property = { type?: string; description?: string; $ref?: string; enum?: string[]; readOnly?: boolean };
type Document = { version: string; revision?: string; resources?: Record<string, Node>; schemas?: Record<string, { properties?: Record<string, Property> }> };
type Node = { resources?: Record<string, Node>; methods?: Record<string, { description?: string; path: string; httpMethod: string; parameters?: Record<string, Parameter>; request?: { $ref?: string }; response?: { $ref?: string } }> };
export type MerchantMethod = { id: string; version: string; service: string; operation: string; description: string; httpMethod: string; path: string; parameters: Record<string, Parameter>; requestSchema: string; responseSchema: string; template: Record<string, unknown>; fields: Record<string, Property>; mutating: boolean; sensitive: boolean; validateOnly: boolean };
const ROOT = 'https://merchantapi.googleapis.com/';
const object = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
const enabled = (key: string) => process.env[key]?.trim().toLowerCase() === 'true';
// Includes published alpha APIs as well as stable APIs. Discovery directory supplies new stable modules.
const PUBLISHED_MODULES = ['accounts_v1','accounts_v1alpha','conversions_v1','datasources_v1','inventories_v1','issueresolution_v1','lfp_v1','loyaltycustomers_v1','loyaltycustomers_v1alpha','notifications_v1','ordertracking_v1','products_v1','productstudio_v1alpha','promotions_v1','quota_v1','reports_v1','reports_v1alpha','reviews_v1','reviews_v1alpha','youtube_v1alpha','youtubeshoppingcheckout_v1alpha'];

@Injectable()
export class MerchantApiService {
  private cached: { expires: number; methods: MerchantMethod[]; modules: Array<{ version: string; count: number; available: boolean; revision?: string }> } | null = null;
  private pending: Promise<NonNullable<MerchantApiService['cached']>> | null = null;
  private tokenCache: { token: string; expires: number } | null = null;
  constructor(private readonly prisma: PrismaService, private readonly permissions: AdminPermissionService) {}

  status() {
    const missing = ['GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GMC_REFRESH_TOKEN','GMC_MERCHANT_ID'].filter(key => !process.env[key]?.trim());
    if (process.env.GMC_MERCHANT_ID && !/^\d+$/.test(process.env.GMC_MERCHANT_ID.trim())) missing.push('GMC_MERCHANT_ID (chỉ gồm chữ số)');
    return { configured: !missing.length, merchantId: process.env.GMC_MERCHANT_ID?.trim() || null, missing, mutationsEnabled: enabled('GMC_MUTATIONS_ENABLED'), sensitiveOperationsEnabled: enabled('GMC_SENSITIVE_OPERATIONS_ENABLED') };
  }

  async catalog() {
    const result = await this.discovery();
    return { methods: result.methods, modules: result.modules, count: result.methods.length, complete: result.modules.every(module => module.available) };
  }

  async settingsChange(value: unknown, actor: AdminIdentity, submit = false) {
    const data = object(value);
    const account = 'accounts/' + this.merchantId();
    const methods = (await this.discovery()).methods;
    let methodId: string;
    let pathParams: Record<string, string>;
    let body: Record<string, unknown>;
    let queryParams: Record<string, string> = {};
    if (data.operation === 'shipping.update') {
      const read = methods.find(m => m.id === 'accounts_v1.accounts.shippingSettings.getShippingSettings' && !m.mutating);
      if (!read) throw new ServiceUnavailableException('Google chưa cung cấp API vận chuyển.');
      const current = await this.call(read, { pathParams: { name: account + '/shippingSettings' }, queryParams: {}, body: {} }, false);
      body = shippingSettingsBody(current, data.settings);
      methodId = 'accounts_v1.accounts.shippingSettings.insert';
      pathParams = { parent: account };
    } else if (data.operation === 'product.update') {
      const name = data.productName;
      const prefix = account + '/products/';
      if (typeof name !== 'string' || !name.startsWith(prefix) || !/^[A-Za-z0-9_~-]{1,1400}$/.test(name.slice(prefix.length))) throw new BadRequestException('Mã sản phẩm không hợp lệ.');
      const read = methods.find(m => m.id === 'products_v1.accounts.products.get' && !m.mutating);
      const sourceRead = methods.find(m => m.id === 'datasources_v1.accounts.dataSources.get' && !m.mutating);
      if (!read || !sourceRead) throw new ServiceUnavailableException('Google chưa cung cấp API sản phẩm.');
      const product = await this.call(read, { pathParams: { name }, queryParams: {}, body: {} }, false);
      const source = product.dataSource;
      if (typeof source !== 'string' || !source.startsWith(account + '/dataSources/') || !/^accounts\/\d+\/dataSources\/\d+$/.test(source)) throw new BadRequestException('Sản phẩm chưa có nguồn dữ liệu phù hợp.');
      const sourceInfo = await this.call(sourceRead, { pathParams: { name: source }, queryParams: {}, body: {} }, false);
      if (sourceInfo.input !== 'API') throw new BadRequestException('Sản phẩm được quản lý bằng nguồn không phải API. Hãy sửa tại nguồn dữ liệu hoặc website.');
      const changes = productTextChanges(product, data.changes, data.original);
      const segment = name.slice(prefix.length);
      const encoded = segment.includes('~') ? Buffer.from(segment, 'utf8').toString('base64url') : segment;
      methodId = 'products_v1.accounts.productInputs.patch';
      pathParams = { name: account + '/productInputs/' + encoded };
      body = { productAttributes: changes };
      queryParams = { dataSource: source, updateMask: Object.keys(changes).map(key => 'productAttributes.' + key).join(',') };
    } else if (data.operation === 'returns.create') {
      body = returnPolicyBody(data.settings);
      methodId = 'accounts_v1.accounts.onlineReturnPolicies.create';
      pathParams = { parent: account };
    } else if (data.operation === 'returns.delete') {
      if (typeof data.policyId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(data.policyId)) throw new BadRequestException('Mã chính sách không hợp lệ.');
      methodId = 'accounts_v1.accounts.onlineReturnPolicies.delete';
      pathParams = { name: account + '/onlineReturnPolicies/' + data.policyId };
      body = {};
    } else throw new BadRequestException('Thao tác GMC không hợp lệ.');
    const input = { methodId, pathParams, body, queryParams, confirmation: submit && data.confirmed === true ? 'XÁC NHẬN ' + methodId : '' };
    return submit ? this.execute(input, actor) : this.preview(input, actor);
  }

  private async discovery() {
    if (this.cached && this.cached.expires > Date.now()) return this.cached;
    if (this.pending) return this.pending;
    this.pending = this.loadDiscovery();
    try { return await this.pending; } finally { this.pending = null; }
  }

  private async loadDiscovery() {
    const versions = new Set(PUBLISHED_MODULES);
    // The directory omits some alpha modules. Read the version links published by
    // the REST reference as well, so new documented alpha APIs are not omitted.
    try {
      const reference = await fetch('https://developers.google.com/merchant/api/reference/rest', { signal:AbortSignal.timeout(15000), redirect:'error' });
      if (reference.ok) for (const match of (await reference.text()).matchAll(/merchantapi\.googleapis\.com\/\$discovery\/rest\?version=([a-z]+_v\d+(?:alpha|beta)?)/g)) versions.add(match[1]);
    } catch { /* Use the public directory and published fallback manifest. */ }
    try {
      const directory = await this.json('https://discovery.googleapis.com/discovery/v1/apis?name=merchantapi', {});
      for (const item of directory.items || []) if (/^[a-z]+_v\d+(?:alpha|beta)?$/.test(item.version || '')) versions.add(item.version);
    } catch { /* Published modules remain available if Google's directory is temporarily unavailable. */ }
    const methods: MerchantMethod[] = [];
    const modules: Array<{ version: string; count: number; available: boolean; revision?: string }> = [];
    // Limit concurrency to avoid saturating the local connection when loading all schemas.
    const queue = [...versions];
    const worker = async () => {
      while (queue.length) {
        const version = queue.shift()!;
        try {
          const doc = await this.json(`${ROOT}$discovery/rest?version=${encodeURIComponent(version)}`, {}) as Document;
          const found: MerchantMethod[] = [];
          const visit = (node: Node, service: string) => {
            for (const [operation, raw] of Object.entries(node.methods || {})) {
              const fields = doc.schemas?.[raw.request?.$ref || '']?.properties || {};
              const template: Record<string, unknown> = {};
              for (const [key, field] of Object.entries(fields)) if (!field.readOnly && !/output only/i.test(field.description || '')) template[key] = field.type === 'array' ? [] : field.type === 'boolean' ? false : field.type === 'integer' || field.type === 'number' ? 0 : field.$ref || field.type === 'object' ? {} : '';
              const id = `${version}.${service}.${operation}`;
              const sensitive = /\.users\.|developerRegistration\.(?:register|unregister)|termsOfService|relationships|\.services\.(?:propose|approve|reject)|loyaltycustomers|ordertracking|reviews|conversions|notifications.*(?:create|patch|update)|gbpAccounts.*(?:link|create)|\.accounts\.(?:create|delete|claim)/i.test(id);
              found.push({ id, version, service, operation, description: raw.description || '', httpMethod: raw.httpMethod, path: raw.path, parameters: raw.parameters || {}, requestSchema: raw.request?.$ref || '', responseSchema: raw.response?.$ref || '', template, fields, mutating: raw.httpMethod !== 'GET' && !/^(search|list|get|render|generate|suggest|fetch|report)/i.test(operation), sensitive, validateOnly: Boolean(fields.validateOnly || raw.parameters?.validateOnly) });
            }
            for (const [key, child] of Object.entries(node.resources || {})) visit(child, service ? `${service}.${key}` : key);
          };
          visit(doc, '');
          methods.push(...found);
          modules.push({ version, count: found.length, available: true, revision: doc.revision });
        } catch { modules.push({ version, count: 0, available: false }); }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    methods.sort((a,b) => a.id.localeCompare(b.id)); modules.sort((a,b) => a.version.localeCompare(b.version));
    this.cached = { expires: Date.now() + (modules.some(m => !m.available) ? 15*60_000 : 6*3600_000), methods, modules };
    return this.cached;
  }

  async preview(value: unknown, actor: AdminIdentity) {
    const { method, input } = await this.prepare(value);
    if (method.sensitive) return { kind: 'local_preview', message: 'API này liên quan dữ liệu khách hàng, quyền tài khoản hoặc thỏa thuận. Hãy kiểm tra nội dung và xác nhận riêng trước khi gửi.', request: this.safePreview(method, input) };
    if (method.mutating && !method.validateOnly) return { kind: 'local_preview', message: 'Merchant API này không hỗ trợ kiểm tra từ xa mà không ghi dữ liệu. Chưa gửi yêu cầu tới Google.', request: this.safePreview(method, input) };
    return { kind: method.mutating ? 'validated_preview' : 'read', result: await this.call(method, input, method.mutating) };
  }

  async execute(value: unknown, actor: AdminIdentity) {
    const { method, input } = await this.prepare(value);
    if (!method.mutating) throw new BadRequestException('Dùng chức năng xem dữ liệu cho API chỉ đọc.');
    await this.permissions.assertPermissions(actor, ['gmc.manage']);
    if (!enabled('GMC_MUTATIONS_ENABLED')) throw new ServiceUnavailableException('Thay đổi dữ liệu GMC đang được khóa ở cấu hình máy chủ.');
    if (method.sensitive) {
      if (!enabled('GMC_SENSITIVE_OPERATIONS_ENABLED')) throw new ForbiddenException('Nhóm API dữ liệu khách hàng, quyền tài khoản và thỏa thuận đang khóa riêng.');
      await this.permissions.assertPermissions(actor, ['gmc.sensitive.manage']);
    }
    if (input.confirmation !== `XÁC NHẬN ${method.id}`) throw new BadRequestException('Nhập câu xác nhận đúng phương thức trước khi gửi.');
    const digest = createHash('sha256').update(JSON.stringify({ path: input.pathParams, query: input.queryParams, body: input.body })).digest('hex');
    await this.prisma.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action: 'GMC_API_SUBMITTED', entityType: 'MERCHANT_API', entityId: method.id.slice(0,120), after: { digest, method: method.id, merchantId: this.merchantId() } } });
    const result = await this.call(method,input,false);
    await this.prisma.auditLog.create({ data: { adminId: actor.id, correlationId: actor.correlationId, action: 'GMC_API_SUCCEEDED', entityType: 'MERCHANT_API', entityId: method.id.slice(0,120), after: { digest } } }).catch(() => undefined);
    return { kind:'executed', result };
  }

  private safePreview(method: MerchantMethod, input: Record<string, any>) { return { methodId:method.id, httpMethod:method.httpMethod, pathParams:input.pathParams, queryParams:input.queryParams, body:input.body }; }

  private async prepare(value: unknown) {
    const data=object(value);
    const method=(await this.discovery()).methods.find(m => m.id === data.methodId);
    if (!method) throw new BadRequestException('API không có trong danh mục Merchant API hiện tại.');
    const body=object(data.body), pathParams=object(data.pathParams), queryParams=object(data.queryParams);
    for (const key of ['body','pathParams','queryParams']) if(data[key]!=null&&(typeof data[key]!=='object'||Array.isArray(data[key])))throw new BadRequestException(`${key} phải là đối tượng JSON.`);
    if (Buffer.byteLength(JSON.stringify({body,pathParams,queryParams})) > 1_000_000) throw new BadRequestException('Yêu cầu vượt quá 1 MB.');
    this.assertAccountReferences({body,pathParams,queryParams});
    return { method, input:{ body, pathParams, queryParams, confirmation: typeof data.confirmation === 'string' ? data.confirmation : '' } };
  }

  private merchantId() {
    const id=process.env.GMC_MERCHANT_ID?.trim() || '';
    if (!/^\d+$/.test(id)) throw new ServiceUnavailableException('Chưa cấu hình GMC_MERCHANT_ID hợp lệ.');
    return id;
  }

  private assertAccountReferences(value: unknown, depth=0) {
    if (depth>30) throw new BadRequestException('Nội dung JSON lồng quá nhiều cấp.');
    if (typeof value === 'string') {
      for (const match of value.matchAll(/(?:^|[^a-zA-Z])accounts\/([^\s/"?]+)/g)) if (match[1] !== this.merchantId()) throw new ForbiddenException('Chỉ được thao tác Merchant Center của GEME.');
    } else if (Array.isArray(value)) for (const item of value) this.assertAccountReferences(item,depth+1);
    else if (value && typeof value==='object') for (const [key,item] of Object.entries(value)) {
      if (/^(accountId|merchantId|merchantCenterId)$/.test(key) && item!=null && String(item)!==this.merchantId()) throw new ForbiddenException('Mã tài khoản trong nội dung không thuộc GMC của GEME.');
      this.assertAccountReferences(item,depth+1);
    }
  }

  private async call(method: MerchantMethod,input:Record<string,any>,validateOnly:boolean) {
    let path=method.path.replace(/\{(\+)?([^}]+)\}/g, (_match, reserved:string,key:string) => {
      const parameter=method.parameters[key];
      const raw=input.pathParams[key];
      if (typeof raw!=='string'||!raw||raw.length>1600||/[?#\\]/.test(raw)||raw.split('/').some((segment:string)=>segment==='.'||segment==='..')) throw new BadRequestException(`Tham số ${key} chưa hợp lệ.`);
      if (parameter?.pattern && !new RegExp(parameter.pattern).test(raw)) throw new BadRequestException(`Sai định dạng ${key}.`);
      if (reserved && /^accounts\//.test(raw) && raw.split('/')[1]!==this.merchantId()) throw new ForbiddenException('Sai Merchant ID.');
      return reserved ? raw.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(raw);
    });
    if (!/^[a-z]+\/v\d+(?:alpha|beta)?\//.test(path)) throw new BadRequestException('Đường dẫn API không hợp lệ.');
    const query = new URLSearchParams();
    for (const [key,value] of Object.entries(input.queryParams)) {
      if (value === '' || value == null) continue;
      const parameter=method.parameters[key];
      if (!parameter || parameter.location!=='query') throw new BadRequestException(`API không hỗ trợ ${key}.`);
      const values=parameter.repeated&&Array.isArray(value)?value:[value];
      for (const item of values) {
        if (!['string','number','boolean'].includes(typeof item)) throw new BadRequestException(`Sai giá trị ${key}.`);
        query.append(key,String(item));
      }
    }
    for (const [key,param] of Object.entries(method.parameters)) if(param.required&&param.location==='query'&&!query.has(key)) throw new BadRequestException(`Thiếu ${key}.`);
    const body={...input.body};
    if (validateOnly) { if(method.parameters.validateOnly) query.set('validateOnly','true'); else body.validateOnly=true; }
    const token=await this.accessToken();
    return this.json(`${ROOT}${path}${query.size?'?'+query:''}`,{method:method.httpMethod,headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},...(method.httpMethod==='GET'||method.httpMethod==='DELETE'?{}:{body:JSON.stringify(body)})});
  }

  private async accessToken() {
    if(this.tokenCache&&this.tokenCache.expires>Date.now()+30_000)return this.tokenCache.token;
    const status=this.status(); if(!status.configured)throw new ServiceUnavailableException({message:'Chưa đủ thông tin kết nối GMC.',missing:status.missing});
    const result=await this.json('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:process.env.GOOGLE_OAUTH_CLIENT_ID!,client_secret:process.env.GOOGLE_OAUTH_CLIENT_SECRET!,refresh_token:process.env.GMC_REFRESH_TOKEN!,grant_type:'refresh_token'}).toString()});
    if(typeof result.access_token!=='string')throw new BadGatewayException('Google không trả mã truy cập GMC.');
    this.tokenCache={token:result.access_token,expires:Date.now()+Math.max(30,Number(result.expires_in||3600)-60)*1000}; return result.access_token;
  }

  private async json(url:string,init:RequestInit):Promise<any>{
    let response:Response;
    try{response=await fetch(url,{...init,signal:AbortSignal.timeout(25000),cache:'no-store',redirect:'error'});}catch{throw new BadGatewayException('Không kết nối được Merchant API.');}
    const data=await response.json().catch(()=>({}));
    if(!response.ok)throw new BadGatewayException({code:'GMC_API_ERROR',providerStatus:response.status,message:typeof data?.error?.message==='string'?data.error.message.slice(0,900):`Merchant API lỗi ${response.status}`});
    return data;
  }
}
