"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AdsReportingWorkspace from './ads-reporting-workspace';
import MerchantSettingsPanel from './merchant-settings-panel';
import MerchantProductEditor from './merchant-product-editor';
import CatalogAuditPanel from './catalog-audit-panel';
import GmcCatalogSyncPanel from './gmc-catalog-sync-panel';
import GmcReadinessPanel from './gmc-readiness-panel';
import MerchantLocalInventory from './merchant-local-inventory';
import { merchantChannelWarnings, merchantDestinationStatus, merchantIssueGuidance, merchantIssueSummary, merchantProductState } from './merchant-issue-guidance';
import styles from './merchant-workspace.module.css';
import { googleConnectionLabel, googleVerificationTime, type GoogleConnection } from './google-connection-status';

type Props={request:(path:string,method?:string,body?:unknown)=>Promise<any>;permissions:readonly string[]};
type Method={id:string;version:string;service:string;operation:string;description:string;httpMethod:string;path:string;parameters:Record<string,{required?:boolean;location?:string;description?:string;type?:string;repeated?:boolean;pattern?:string}>;requestSchema:string;template:Record<string,unknown>;fields:Record<string,{description?:string;type?:string;$ref?:string;readOnly?:boolean}>;mutating:boolean;sensitive:boolean;validateOnly:boolean};
type Module={version:string;count:number;available:boolean;revision?:string};
type Status={configured:boolean;connected:boolean;connection?:GoogleConnection;missing:string[];merchantId:string|null;mutationsEnabled:boolean;sensitiveOperationsEnabled:boolean};
type GmcErrorInfo={title:string;message:string;guidance:string;httpStatus?:number;providerStatus?:number;code?:string;details?:unknown;technicalMessage?:string};
type SectionSnapshot={state:'loading'|'ready'|'error'|'unavailable';methodId?:string;result?:Record<string,any>;error?:GmcErrorInfo;updated?:string;message?:string};
const NAV=[
  {id:'overview',label:'Tổng quan',group:'TỔNG QUAN',icon:'◫'},
  {id:'products',label:'Sản phẩm',group:'SẢN PHẨM',icon:'◇',module:'products',default:'products_v1.accounts.products.list'},
  {id:'datasources',label:'Nguồn dữ liệu',group:'SẢN PHẨM',icon:'⇄',module:'datasources',default:'datasources_v1.accounts.dataSources.list'},
  {id:'quality',label:'Lỗi & cần xử lý',group:'SẢN PHẨM',icon:'!',module:'issueresolution',default:'accounts_v1.accounts.issues.list'},
  {id:'inventories',label:'Tồn kho tại cửa hàng',group:'SẢN PHẨM',icon:'▦',module:'inventories'},
  {id:'promotions',label:'Khuyến mãi',group:'SẢN PHẨM',icon:'%',module:'promotions',default:'promotions_v1.accounts.promotions.list'},
  {id:'shipping',label:'Vận chuyển',group:'THÔNG TIN DOANH NGHIỆP',icon:'→',service:'shippingSettings',default:'accounts_v1.accounts.shippingSettings.getShippingSettings'},
  {id:'returns',label:'Chính sách đổi trả',group:'THÔNG TIN DOANH NGHIỆP',icon:'↶',service:'onlineReturnPolicies',default:'accounts_v1.accounts.onlineReturnPolicies.list'},
  {id:'account',label:'Tài khoản & cửa hàng',group:'THÔNG TIN DOANH NGHIỆP',icon:'⌂',module:'accounts',default:'accounts_v1.accounts.get'},
  {id:'reports',label:'Hiệu quả & báo cáo',group:'ĐO LƯỜNG',icon:'▥',module:'reports'},
  {id:'conversions',label:'Đo lường chuyển đổi',group:'ĐO LƯỜNG',icon:'↗',module:'conversions'},
  {id:'reviews',label:'Đánh giá sản phẩm',group:'TIỆN ÍCH GOOGLE',icon:'☆',module:'reviews'},
  {id:'loyaltycustomers',label:'Thành viên & tích điểm',group:'TIỆN ÍCH GOOGLE',icon:'♧',module:'loyaltycustomers'},
  {id:'ordertracking',label:'Theo dõi đơn hàng',group:'TIỆN ÍCH GOOGLE',icon:'▤',module:'ordertracking'},
  {id:'notifications',label:'Thông báo',group:'TIỆN ÍCH GOOGLE',icon:'♧',module:'notifications'},
  {id:'lfp',label:'Hàng tại cửa hàng',group:'TIỆN ÍCH GOOGLE',icon:'⊞',module:'lfp'},
  {id:'productstudio',label:'Hình ảnh sản phẩm',group:'TIỆN ÍCH GOOGLE',icon:'✧',module:'productstudio'},
  {id:'youtube',label:'Sản phẩm trên YouTube',group:'TIỆN ÍCH GOOGLE',icon:'▷',module:'youtube'},
  {id:'quota',label:'Giới hạn sử dụng Google',group:'QUẢN TRỊ',icon:'◷',module:'quota'},
] as const;
type Section=typeof NAV[number]['id'];
const obj=(value:unknown):Record<string,any>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,any>:{};
const errorText=(value:unknown)=>value instanceof Error?value.message:'Không tải được dữ liệu GMC.';
const explainError=(value:unknown,section?:Section):GmcErrorInfo=>{
  const error=obj(value);const httpStatus=Number(error.httpStatus)||undefined;const providerStatus=Number(error.providerStatus)||undefined;const status=providerStatus||httpStatus;const code=typeof error.code==='string'?error.code:undefined;const technicalMessage=typeof error.providerMessage==='string'?error.providerMessage:errorText(value);let title='Chưa tải được dữ liệu Google';let message='Google chưa gửi dữ liệu về GEME trong lần tải này.';let guidance='Bấm “Làm mới”. Nếu tình trạng tiếp tục, nhờ quản trị viên kiểm tra kết nối Merchant Center.';
  if(/IS_ENABLED_FOR_PROMOTIONS/i.test(technicalMessage)){title='Chương trình Khuyến mãi chưa được bật';message='Google yêu cầu tài khoản tham gia chương trình Promotions.';guidance='Kiểm tra mục Cài đặt → Tiện ích bổ sung → Promotions trong Merchant Center.';}
  else if(/allowlisted/i.test(technicalMessage)){title='Google chưa mở tính năng cho tài khoản';message='API này yêu cầu Google cấp quyền riêng.';guidance='Kiểm tra điều kiện chương trình tại Merchant Center hoặc liên hệ hỗ trợ Google.';}
  else if(status===401){title='Kết nối Google cần được làm mới';message='Phiên kết nối Google của GEME không còn hợp lệ.';guidance='Nhờ quản trị viên kết nối lại tài khoản Merchant Center.';}
  else if(status===403&&section==='promotions'){title='Google chưa cho phép xem Khuyến mãi';message='Google trả về rằng tài khoản GEME chưa đủ quyền trên Merchant Center hoặc chưa đủ điều kiện dùng Promotions API.';guidance='Kiểm tra quyền của tài khoản Google trong Merchant Center và trạng thái chương trình Khuyến mãi. Nếu hai mục này đã đúng, quản trị viên cần gửi mã lỗi Google cho bộ phận hỗ trợ Merchant Center.';}
  else if(status===403){title='Tài khoản GEME chưa được cấp quyền';message='Google chưa cho phép GEME xem dữ liệu này.';guidance='Nhờ quản trị viên kiểm tra quyền của tài khoản Google đang kết nối với Merchant Center.';}
  else if(status===404){title='Không tìm thấy dữ liệu';message='Mục này chưa có dữ liệu trong Merchant Center đang kết nối.';guidance='Kiểm tra tài khoản cửa hàng hoặc thử tải lại sau.';}
  else if(status===429){title='Google đang giới hạn lượt tải';message='Có quá nhiều yêu cầu tải dữ liệu trong thời gian ngắn.';guidance='Chờ một chút rồi thử lại.';}
  else if(status&&status>=500){title='Google đang tạm thời gặp sự cố';message='Dịch vụ Google chưa thể trả dữ liệu cho GEME.';guidance='Thử lại sau ít phút.';}
  else if(/Mất kết nối|Không kết nối|network|fetch failed/i.test(technicalMessage)){title='Chưa kết nối được với Google';message='GEME không nhận được phản hồi từ Merchant Center.';guidance='Kiểm tra mạng và thử bấm “Làm mới”.';}
  const details=error.details&&Object.keys(obj(error.details)).length?error.details:undefined;
  return{title,message,guidance,httpStatus,providerStatus,code,details,technicalMessage};
};
const label=(value:string)=>({name:'Tên / mã',parent:'Tài khoản / tài nguyên cha',pageSize:'Số mặt hàng mỗi trang',pageToken:'Trang tiếp theo',updateMask:'Thông tin cần cập nhật',dataSource:'Nguồn dữ liệu',dataSources:'Nguồn dữ liệu',accountId:'Mã tài khoản',offerId:'Mã hàng (SKU)',title:'Tên sản phẩm',availability:'Tình trạng tồn kho',price:'Giá bán',contentLanguage:'Ngôn ngữ',feedLabel:'Thị trường',channel:'Kênh bán',versionNumber:'Phiên bản',displayName:'Tên hiển thị',accountName:'Tên cửa hàng',websiteUri:'Địa chỉ website',businessName:'Tên doanh nghiệp',country:'Quốc gia',countries:'Quốc gia áp dụng',state:'Tình trạng',destination:'Nơi hiển thị',destinations:'Nơi hiển thị',primaryProductDataSource:'Cấu hình nguồn sản phẩm',productStatus:'Trạng thái sản phẩm',creationDate:'Ngày tạo',lastUpdateDate:'Cập nhật lần cuối',googleExpirationDate:'Ngày hết hạn trên Google',archived:'Lưu trữ',destinationStatuses:'Tình trạng hiển thị',itemLevelIssues:'Lỗi sản phẩm',reportingContext:'Kênh Google',approvedCountries:'Quốc gia đã duyệt',pendingCountries:'Quốc gia đang xét duyệt',disapprovedCountries:'Quốc gia bị từ chối',severity:'Mức độ ảnh hưởng',resolution:'Cách xử lý',attribute:'Thông tin sản phẩm liên quan',description:'Mô tả',detail:'Chi tiết',documentation:'Hướng dẫn của Google',status:'Trạng thái',type:'Loại',targetCountry:'Quốc gia bán',language:'Ngôn ngữ',input:'Nguồn nhập dữ liệu',productCount:'Số sản phẩm',issueCount:'Số vấn đề',createTime:'Ngày tạo',updateTime:'Cập nhật lần cuối'}[value]||value.replace(/([a-z])([A-Z])/g,'$1 $2'));
const friendlyValue=(key:string,value:unknown):string=>{
  if(value==null||value==='')return'—';
  if(typeof value==='boolean')return value?'Có':'Không';
  if(Array.isArray(value))return value.length?value.map(item=>friendlyValue(key,item)).join(', '):'Không có';
  if(typeof value==='object'){
    const record=obj(value);
    if(record.amountMicros!=null)return`${new Intl.NumberFormat('vi-VN').format(Number(record.amountMicros)/1_000_000)} ${record.currencyCode||''}`.trim();
    if(record.displayName)return String(record.displayName);
    if(record.title)return String(record.title);
    if(record.name)return String(record.name).split('/').at(-1)||String(record.name);
    if(record.state)return String(record.state).replaceAll('_',' ').toLocaleLowerCase('vi');
    return Object.entries(record).map(([child,val])=>`${label(child)}: ${friendlyValue(child,val)}`).join(' · ');
  }
  const text=String(value);
  const enums:Record<string,string>={ENABLED:'Đang bật',DISABLED:'Đang tắt',ACTIVE:'Đang hoạt động',INACTIVE:'Không hoạt động',IN_STOCK:'Còn hàng',OUT_OF_STOCK:'Hết hàng',PREORDER:'Đặt trước',BACKORDER:'Chờ hàng',FREE_LISTINGS:'Hiển thị miễn phí',SHOPPING_ADS:'Quảng cáo mua sắm',PENDING:'Đang chờ',APPROVED:'Đã duyệt',DISAPPROVED:'Không được duyệt',NOT_IMPACTED:'Không ảnh hưởng trực tiếp',DEMOTED:'Giảm mức hiển thị',SEVERITY_UNSPECIFIED:'Chưa xác định'};
  if(key==='name'&&text.includes('/')){const tail=text.split('/').at(-1)||text;return tail.includes('~')?tail.split('~').at(-1)||tail:tail;}
  return enums[text]||text.replaceAll('_',' ');
};
const friendlyDetailValue=(key:string,value:unknown,depth=0):string=>{
  if(value==null||value==='')return'—';
  if(Array.isArray(value))return value.length?value.map(item=>friendlyDetailValue(key,item,depth+1)).join('\n'):'Không có';
  if(typeof value==='object'){
    const record=obj(value);
    if(record.amountMicros!=null)return`${new Intl.NumberFormat('vi-VN').format(Number(record.amountMicros)/1_000_000)} ${record.currencyCode||''}`.trim();
    if(depth>=3)return'Có thông tin chi tiết';
    return Object.entries(record).map(([child,item])=>`${label(child)}: ${friendlyDetailValue(child,item,depth+1)}`).join('\n')||'—';
  }
  return friendlyValue(key,value);
};
function GmcErrorNotice({info}:{info:GmcErrorInfo}){return <section role="alert" className={styles.errorCard}><strong>{info.title}</strong><p>{info.message}</p><p><b>Hướng xử lý:</b> {info.guidance}</p>{(info.httpStatus||info.providerStatus||info.code||info.technicalMessage||Boolean(info.details))&&<details><summary>Thông tin giúp quản trị viên kiểm tra</summary><dl>{info.httpStatus&&<div><dt>GEME API</dt><dd>{info.httpStatus}</dd></div>}{info.providerStatus&&<div><dt>Google</dt><dd>{info.providerStatus}</dd></div>}{info.code&&<div><dt>Mã lỗi</dt><dd>{info.code}</dd></div>}{info.technicalMessage&&<div><dt>Chi tiết từ hệ thống</dt><dd>{info.technicalMessage}</dd></div>}</dl>{Boolean(info.details)&&<pre>{stringify(info.details)}</pre>}</details>}</section>}
const safeUrl=(value:unknown)=>{try{const url=new URL(String(value));return url.protocol==='https:'?url.toString():'';}catch{return '';}};
const stringify=(value:unknown)=>JSON.stringify(value,null,2);
const methodLabel=(method:Method)=>{
  const known:Record<string,string>={
    'products_v1.accounts.products.list':'Danh sách sản phẩm trên Google',
    'products_v1.accounts.products.get':'Thông tin một sản phẩm',
    'datasources_v1.accounts.dataSources.list':'Nguồn dữ liệu sản phẩm',
    'accounts_v1.accounts.issues.list':'Vấn đề cần xử lý',
    'accounts_v1.accounts.get':'Thông tin cửa hàng',
    'accounts_v1.accounts.shippingSettings.getShippingSettings':'Cài đặt giao hàng',
    'accounts_v1.accounts.onlineReturnPolicies.list':'Chính sách đổi trả',
  };
  return known[method.id]||({list:'Danh sách',get:'Thông tin chi tiết',search:'Tra cứu báo cáo'} as Record<string,string>)[method.operation]||'Xem dữ liệu';
};
const sectionDescription=(section:Section)=>({
  overview:'Theo dõi trạng thái kết nối và mở nhanh các phần quản lý thường dùng.',
  products:'Kiểm tra sản phẩm Google nhận được, giá bán, tồn kho và tình trạng hiển thị.',
  datasources:'Xem nguồn Google đang dùng để nhận dữ liệu sản phẩm của GEME.',
  quality:'Kiểm tra các vấn đề Google phát hiện và tìm mục cần xử lý.',
  inventories:'Xem số lượng hàng Google đang hiển thị cho từng sản phẩm.',
  promotions:'Theo dõi chương trình khuyến mãi được gửi lên Google.',
  shipping:'Xem cấu hình giao hàng đang khai báo với Google.',
  returns:'Kiểm tra chính sách đổi trả được kết nối với Google.',
  account:'Xem thông tin cửa hàng GEME trên Merchant Center.',
  reports:'Theo dõi hiệu quả sản phẩm và lượt truy cập từ Google.',
} as Record<string,string>)[section]||'Xem thông tin Google liên quan đến cửa hàng GEME.';
const emptyResultText=(section:Section)=>({
  products:'Không có thêm sản phẩm trong trang này.',
  inventories:'Google chưa trả về sản phẩm nào cho cửa hàng trong lượt tải này.',
  datasources:'Google chưa trả về nguồn dữ liệu nào cho cửa hàng.',
  quality:'Google hiện không trả về lỗi tài khoản nào trong lượt kiểm tra này.',
  promotions:'Chưa có chương trình khuyến mãi nào được Google trả về.',
  shipping:'Chưa có cấu hình giao hàng được Google trả về.',
  returns:'Chưa có chính sách đổi trả nào được Google trả về.',
} as Record<string,string>)[section]||'Google chưa trả dữ liệu trong trang này.';
const resourceName=(merchantId:string|null,method:Method,key:string)=>{
  if(!merchantId)return '';
  for(const match of method.path.matchAll(/\{(?:\+)?([^}=]+)=accounts\/\*([^}]*)\}/g)){
    if(match[1]===key&&!match[2].includes('*'))return `accounts/${merchantId}${match[2]}`;
  }
  const pattern=method.parameters[key]?.pattern||'';
  const normalized=pattern.replace(/^\^/,'').replace(/\$$/,'');
  if(normalized==='accounts/[^/]+')return `accounts/${merchantId}`;
  const prefix='accounts/[^/]+/';
  if(normalized.startsWith(prefix)){
    const suffix=normalized.slice(prefix.length);
    if(suffix&&!/[\[\]()*+?]/.test(suffix))return `accounts/${merchantId}/${suffix}`;
  }
  return '';
};

const sectionMethod=(section:Section,catalog:Method[])=>{
  const fixed:Partial<Record<Section,string>>={
    products:'products_v1.accounts.products.list',
    datasources:'datasources_v1.accounts.dataSources.list',
    quality:'accounts_v1.accounts.issues.list',
    quota:'quota_v1.accounts.quotas.list',
    promotions:'promotions_v1.accounts.promotions.list',
    shipping:'accounts_v1.accounts.shippingSettings.getShippingSettings',
    returns:'accounts_v1.accounts.onlineReturnPolicies.list',
    account:'accounts_v1.accounts.get',
  };
  const preferred=fixed[section];
  if(preferred)return catalog.find(method=>method.id===preferred&&method.httpMethod==='GET'&&!method.mutating&&!method.sensitive)||null;
  if(['overview','reports','inventories','loyaltycustomers','ordertracking'].includes(section))return null;
  const nav=NAV.find(item=>item.id===section);
  if(!nav)return null;
  return catalog.filter(method=>method.httpMethod==='GET'&&!method.mutating&&!method.sensitive&&(
    (section==='quality'&&method.service==='accounts.issues')||
    ('service'in nav?method.service.includes(String(nav.service)):'module'in nav?(nav.module==='youtube'?/^(youtube|youtubeshoppingcheckout)_/.test(method.version):method.version.startsWith(String(nav.module)+'_')):false)
  )).find(method=>method.httpMethod==='GET'&&method.operation==='list')||
    catalog.filter(method=>method.httpMethod==='GET'&&!method.mutating&&!method.sensitive&&('module'in nav&&method.version.startsWith(String(nav.module)+'_'))).find(method=>method.operation==='get')||null;
};

const readSection=(request:Props['request'],merchantId:string|null,section:Section,catalog:Method[]):Promise<SectionSnapshot>=>{
  const method=sectionMethod(section,catalog);
  if(!method)return Promise.resolve({state:'unavailable',message:'Mục này chưa có API đọc phù hợp hoặc Google chưa bật quyền dữ liệu cho tài khoản GEME.'});
  if(!merchantId)return Promise.resolve({state:'unavailable',methodId:method.id,message:'Chưa hoàn tất kết nối Merchant Center.'});
  const pathParams:Record<string,string>={};
  for(const [key,param] of Object.entries(method.parameters))if(param.location==='path'){
    pathParams[key]=resourceName(merchantId,method,key);
    if(param.required&&!pathParams[key])return Promise.resolve({state:'unavailable',methodId:method.id,message:'Google yêu cầu chọn một tài nguyên cụ thể trước khi xem mục này.'});
  }
  const queryParams:Record<string,string>={};
  for(const [key,param] of Object.entries(method.parameters))if(param.location==='query'&&param.required){
    if(key==='pageSize')queryParams[key]='100';
    else return Promise.resolve({state:'unavailable',methodId:method.id,message:'Mục này cần thêm điều kiện lọc trước khi có thể tải tự động.'});
  }
  return request('admin/marketing/gmc/api-preview','POST',{methodId:method.id,pathParams,queryParams,body:{}})
    .then(result=>({state:'ready' as const,methodId:method.id,result,updated:new Date().toLocaleString('vi-VN')}))
    .catch(reason=>({state:'error' as const,methodId:method.id,error:explainError(reason,section),updated:new Date().toLocaleString('vi-VN')}));
};

export default function MerchantWorkspace({request,permissions}:Props){
  const[section,setSection]=useState<Section>('overview');
  const[status,setStatus]=useState<Status|null>(null);
  const[catalog,setCatalog]=useState<Method[]>([]);
  const[modules,setModules]=useState<Module[]>([]);
  const[sectionSnapshots,setSectionSnapshots]=useState<Partial<Record<Section,SectionSnapshot>>>({});
  const[refreshingSections,setRefreshingSections]=useState(false);
  const loadGeneration=useRef(0);
  const sectionCache=useRef<Partial<Record<Section,SectionSnapshot>>>({});
  const[catalogLoading,setCatalogLoading]=useState(false);
  const[catalogError,setCatalogError]=useState<GmcErrorInfo|null>(null);
  const[selectedId,setSelectedId]=useState('');
  const[pathParams,setPathParams]=useState<Record<string,string>>({});
  const[queryParams,setQueryParams]=useState<Record<string,string>>({});
  const[body,setBody]=useState('{}');
  const[result,setResult]=useState<Record<string,any>|null>(null);
  const[error,setError]=useState<GmcErrorInfo|null>(null);
  const[busy,setBusy]=useState(false);
  const[detail,setDetail]=useState<Record<string,any>|null>(null);
  const[productSearch,setProductSearch]=useState('');
  const[productVisibility,setProductVisibility]=useState<'all'|'active'|'archived'|'pending'>('all');
  const[pageHistory,setPageHistory]=useState<string[]>([]);
  const[selectedPageToken,setSelectedPageToken]=useState('');
  const[updated,setUpdated]=useState('');
  const selected=catalog.find(method=>method.id===selectedId);
  const config=NAV.find(item=>item.id===section)||NAV[0];
  const groups=[...new Set(NAV.map(item=>item.group))];
  const defaultMethodId=useMemo(()=>{
    if('default'in config)return config.default;
    const automatic=sectionMethod(section,catalog);
    if(automatic)return automatic.id;
    const available=catalog.filter(method=>!method.mutating&&!method.sensitive&&(
      (section==='quality'&&method.service==='accounts.issues')||
      ('service'in config?method.service.includes(String(config.service)):'module'in config?(config.module==='youtube'?/^(youtube|youtubeshoppingcheckout)_/.test(method.version):method.version.startsWith(String(config.module)+'_')):false)
    ));
    return available.find(method=>method.operation==='list')?.id||available.find(method=>method.operation==='search')?.id||available.find(method=>method.operation==='get')?.id||'';
  },[catalog,config,section]);

  const load=useCallback(async()=>{
    const generation=++loadGeneration.current;
    setCatalogLoading(true);setCatalogError(null);
    const settled=await Promise.allSettled([request('admin/marketing/gmc/status'),request('admin/marketing/gmc/api-catalog')]);
    if(generation!==loadGeneration.current)return;
    if(settled[0].status==='fulfilled')setStatus(settled[0].value);else setCatalogError(explainError(settled[0].reason));
    const nextStatus=settled[0].status==='fulfilled'?settled[0].value:null;
    const nextCatalog=settled[1].status==='fulfilled'?(settled[1].value.methods||[]):[];
    if(settled[1].status==='fulfilled'){setCatalog(nextCatalog);setModules(settled[1].value.modules||[]);}else setCatalogError(explainError(settled[1].reason));
    setCatalogLoading(false);
    sectionCache.current={};
    setSectionSnapshots({});
  },[request,loadGeneration]);
  useEffect(()=>{void load();},[load]);
  useEffect(()=>{
    if(catalogLoading||!catalog.length||section==='overview'||section==='reports')return;
    const cached=sectionCache.current[section];
    if(cached){setSectionSnapshots(old=>({...old,[section]:cached}));return;}
    let active=true;
    const current=section;
    setRefreshingSections(true);
    setSectionSnapshots(old=>({...old,[current]:{state:'loading',methodId:sectionMethod(current,catalog)?.id}}));
    const loadSection=async()=>{
      const snapshot=status?.configured
        ?await readSection(request,status.merchantId,current,catalog)
        :{state:'unavailable' as const,message:'Chưa hoàn tất kết nối Merchant Center.'};
      if(!active)return;
      sectionCache.current[current]=snapshot;
      setSectionSnapshots(old=>({...old,[current]:snapshot}));
    };
    void loadSection().finally(()=>{if(active)setRefreshingSections(false);});
    return()=>{active=false;setRefreshingSections(false);};
  },[section,catalog,catalogLoading,status,request]);
  const methods=useMemo(()=>catalog.filter(method=>{
    if(section==='overview')return false;
    const matches=(section==='quality'&&method.service==='accounts.issues')||('service'in config?method.service.includes(config.service):'module'in config?(config.module==='youtube'?/^(youtube|youtubeshoppingcheckout)_/.test(method.version):method.version.startsWith(config.module+'_')):false);
    const availableForStaff=!method.mutating&&!method.sensitive;
    return matches&&availableForStaff;
  }),[catalog,section,config]);
  useEffect(()=>{
    setError(null);setResult(null);setSelectedId(defaultMethodId);
    setUpdated('');setPageHistory([]);setSelectedPageToken('');
  },[section,config,defaultMethodId]);
  useEffect(()=>{
    if(!selected)return;
    setPathParams(Object.fromEntries(Object.entries(selected.parameters).filter(([,p])=>p.location==='path').map(([key])=>[key,resourceName(status?.merchantId||null,selected,key)])));
    setQueryParams(Object.fromEntries(Object.entries(selected.parameters).filter(([,p])=>p.location==='query'&&p.required).map(([key])=>[key,''])));
    setBody(stringify(selected.template));setResult(null);setError(null);setPageHistory([]);setSelectedPageToken('');
  },[selected,status?.merchantId]);
  useEffect(()=>{
    const snapshot=sectionSnapshots[section];
    if(!snapshot||!selectedId||snapshot.methodId!==selectedId)return;
    setResult(snapshot.result||null);setError(snapshot.error||null);setUpdated(snapshot.updated||'');
  },[section,selectedId,sectionSnapshots]);
  const input=(token?:string)=>({methodId:selectedId,pathParams,queryParams:{...queryParams,...(token!==undefined?{pageToken:token}:{})},body:obj(JSON.parse(body||'{}')),...(selectedId==='products_v1.accounts.products.list'?{catalogFilter:{visibility:productVisibility,search:productSearch}}:{})});
  const run=async(token?:string)=>{
    if(!selected)return;setBusy(true);setError(null);
    setSectionSnapshots(old=>({...old,[section]:{state:'loading',methodId:selected.id}}));
    try{
      const data=input(token);
      const response=await request('admin/marketing/gmc/api-preview','POST',data);
      const timestamp=new Date().toLocaleString('vi-VN');setResult(response);setUpdated(timestamp);setSectionSnapshots(old=>({...old,[section]:{state:'ready',methodId:selected.id,result:response,updated:timestamp}}));
      if(token!==undefined)setSelectedPageToken(token);
    }catch(reason){const info=explainError(reason,section);setError(info);setSectionSnapshots(old=>({...old,[section]:{state:'error',methodId:selected.id,error:info,updated:new Date().toLocaleString('vi-VN')}}));}finally{setBusy(false);}
  };
  const payload=obj(result?.result);
  const entries=Object.entries(payload).find(([,value])=>Array.isArray(value));
  const items=(entries?.[1]||[]) as Record<string,any>[];
  const responseFields=Object.entries(payload).filter(([key])=>!['nextPageToken','totalSize'].includes(key));
  const singleResource=result?.kind==='read'&&!entries&&responseFields.length>0;
  const emptyRead=result?.kind==='read'&&(entries?items.length===0:responseFields.length===0);
  const products=(section==='products'||section==='inventories')&&selected?.id==='products_v1.accounts.products.list';
  useEffect(()=>{
    if(section!=='products'||!products||!status?.merchantId)return;
    let active=true;
    setPageHistory([]);setSelectedPageToken('');setError(null);
    const timer=window.setTimeout(async()=>{
      try{
        const response=await request('admin/marketing/gmc/api-preview','POST',{
          methodId:'products_v1.accounts.products.list',pathParams:{parent:'accounts/'+status.merchantId},
          queryParams:{},body:{},catalogFilter:{visibility:productVisibility,search:productSearch}
        });
        if(!active)return;
        const timestamp=new Date().toLocaleString('vi-VN');
        setResult(response);setUpdated(timestamp);setError(null);
        setSectionSnapshots(old=>({...old,products:{state:'ready',methodId:'products_v1.accounts.products.list',result:response,updated:timestamp}}));
      }catch(reason){if(active)setError(explainError(reason,'products'));}
    },300);
    return()=>{active=false;window.clearTimeout(timer);};
  },[section,products,status?.merchantId,request,productVisibility,productSearch]);
  useEffect(()=>{
    if(section!=='products'||!products||!status?.configured||busy)return;
    let active=true;
    let pending=false;
    const refresh=async()=>{
      if(!active||pending||document.visibilityState!=='visible')return;
      pending=true;
      const generation=loadGeneration.current;
      try{
        const response=await request('admin/marketing/gmc/api-preview','POST',{
          methodId:'products_v1.accounts.products.list',pathParams,queryParams:{
            ...queryParams,...(selectedPageToken?{pageToken:selectedPageToken}:{})
          },body:{},catalogFilter:{visibility:productVisibility,search:productSearch}
        });
        if(!active||generation!==loadGeneration.current)return;
        const timestamp=new Date().toLocaleString('vi-VN');
        setResult(response);setUpdated(timestamp);setError(null);
        setSectionSnapshots(old=>({...old,products:{state:'ready',methodId:'products_v1.accounts.products.list',result:response,updated:timestamp}}));
      }catch{
        // Keep the last successful result. Manual refresh surfaces connection errors.
      }finally{pending=false;}
    };
    const onFocus=()=>{void refresh();};
    const timer=window.setInterval(onFocus,60000);
    window.addEventListener('focus',onFocus);
    document.addEventListener('visibilitychange',onFocus);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener('focus',onFocus);document.removeEventListener('visibilitychange',onFocus);};
  },[section,products,status?.configured,busy,request,pathParams,queryParams,selectedPageToken,loadGeneration,productVisibility,productSearch]);
  const activeSnapshot=sectionSnapshots[section];
  const visibleItems=items.filter(item=>{
    const matchesSearch=products||!productSearch||stringify(item).toLocaleLowerCase().includes(productSearch.toLocaleLowerCase());
    const matchesVisibility=true;
    return matchesSearch&&matchesVisibility;
  });
  const archivedOnPage=section==='products'&&products?items.filter(item=>item.archived===true).length:0;
  const columns=[...new Set(visibleItems.flatMap(item=>Object.keys(item)))].filter(key=>!['productAttributes','attributes','productStatus','customAttributes'].includes(key)).slice(0,7);
  const invalidModules=modules.filter(module=>!module.available);

  return <section className={styles.shell}>
    <header className={styles.topbar}><div className={styles.brand}><span>G</span><div><strong>Google Merchant Center</strong><small>GEME · Quản lý sản phẩm trên Google</small></div></div><div className={styles.actions}><span className={status?.connected?styles.connected:styles.disconnected}>{googleConnectionLabel(status?.connection)}</span><a href="https://merchants.google.com/mc/overview?a=5924765387" target="_blank" rel="noreferrer">Mở Merchant Center ↗</a><button onClick={()=>void load()} disabled={catalogLoading}>{catalogLoading?'Đang tải…':refreshingSections?'Đang cập nhật các mục…':'Làm mới tất cả'}</button></div></header>
    {status&&<p>Google Merchant Center · {googleConnectionLabel(status.connection)} · {googleVerificationTime(status.connection)}</p>}
    <div className={styles.layout}><nav className={styles.sidebar} aria-label="Merchant Center">{groups.map(group=><div key={group}><h3>{group}</h3>{NAV.filter(item=>item.group===group).map(item=>{const snapshot=sectionSnapshots[item.id];const statusLabel=snapshot?.state==='loading'?'Đang tải':snapshot?.state==='ready'?'Đã tải':snapshot?.state==='error'?'Cần kiểm tra':snapshot?.state==='unavailable'?'Chưa hỗ trợ':'';return <button key={item.id} className={section===item.id?styles.active:''} onClick={()=>setSection(item.id)}><i>{item.icon}</i><span>{item.label}</span>{statusLabel&&<small className={`${styles.navState} ${snapshot?.state==='error'?styles.navError:''}`}>{statusLabel}</small>}</button>;})}</div>)}<p>Cửa hàng Google<strong>GEME · {status?.merchantId||'—'}</strong></p></nav>
    <main className={styles.main}><div className={styles.heading}><div><span>GOOGLE SHOPPING · GEME</span><h1>{config.label}</h1><p>{sectionDescription(section)}</p></div><span className={styles.tag}>Thông tin đồng bộ từ Google</span></div>
      {(section==='overview'||section==='products')&&status?.configured&&<CatalogAuditPanel request={request} path="admin/marketing/catalog-audit/gmc" platform="GMC"/>}
      {(section==='overview'||section==='products')&&status?.configured&&permissions.includes('gmc.manage')&&<GmcCatalogSyncPanel request={request}/>}
      {(section==='overview'||section==='products')&&status?.configured&&<GmcReadinessPanel request={request} canManage={permissions.includes('gmc.manage')}/>}
      {catalogError&&<GmcErrorNotice info={catalogError}/>}
      {status&&!status.configured&&<div className={styles.notice}><strong>Chưa kết nối được cửa hàng GEME với Google</strong><p>Máy chủ còn thiếu thông tin liên kết. Nhờ quản trị viên kỹ thuật hoàn tất cấu hình Google; bạn chưa cần thao tác trên sản phẩm.</p><details><summary>Thông tin dành cho kỹ thuật viên</summary><div>{status.missing.map(key=><code key={key}>{key}</code>)}</div></details></div>}
      {section==='overview'?<>
        <div className={styles.stats}><article><span>Cửa hàng Google</span><strong>{googleConnectionLabel(status?.connection)}</strong><small>{googleVerificationTime(status?.connection)}</small></article><article><span>Tên cửa hàng</span><strong>GEME</strong><small>geme.vn</small></article><article><span>Dữ liệu đang theo dõi</span><strong>Sản phẩm & vận hành</strong><small>Trạng thái hàng, lỗi hiển thị, giao hàng và chính sách</small></article><article><span>Báo cáo</span><strong>Hiệu quả trên Google</strong><small>Lượt hiển thị, lượt nhấp và CTR</small></article></div>
        <div className={styles.quick}><button onClick={()=>setSection('products')}><b>◇ Sản phẩm trên Google</b><span>Xem mã hàng, giá, ảnh và tình trạng hiển thị →</span></button><button onClick={()=>setSection('quality')}><b>! Lỗi cần xử lý</b><span>Kiểm tra vấn đề Google phát hiện và hướng xử lý →</span></button><button onClick={()=>setSection('datasources')}><b>⇄ Nguồn sản phẩm</b><span>Kiểm tra Google đang nhận dữ liệu từ đâu →</span></button></div>
        {invalidModules.length>0&&<div className={styles.notice}>Một số báo cáo nâng cao của Google hiện chưa khả dụng. Các mục sản phẩm và vận hành cơ bản vẫn có thể xem.</div>}
        <AdsReportingWorkspace platform="gmc" request={request}/>
      </>:section==='inventories'?<MerchantLocalInventory request={request} merchantId={status?.merchantId||null}/>:section==='reports'?<AdsReportingWorkspace platform="gmc" request={request}/>:section==='shipping'||section==='returns'?<MerchantSettingsPanel key={section} section={section} request={request} merchantId={status?.merchantId||null} canManage={permissions.includes('gmc.manage')} writesEnabled={!!status?.mutationsEnabled}/>:<>
        <section className={styles.workspace}>
        <div className={styles.content}>{!selected?<div className={styles.empty}><h2>{catalogLoading||activeSnapshot?.state==='loading'?'Đang tải dữ liệu…':'Chưa có dữ liệu cho mục này'}</h2><p>{activeSnapshot?.message||'Google chưa cung cấp API đọc phù hợp cho mục này trong tài khoản GEME. Có thể kiểm tra kết nối hoặc quyền Merchant Center.'}</p><button className={styles.secondaryAction} onClick={()=>void load()} disabled={catalogLoading}>{catalogLoading?'Đang kiểm tra…':'Tải lại các mục GMC'}</button></div>:<>
          <div className={styles.methodHeader}><div><h2>{methodLabel(selected)}</h2><p className={styles.friendlySubtitle}>Thông tin được lấy từ Merchant Center của GEME.</p></div><span className={styles.tag}>Chỉ xem dữ liệu</span></div>
          <div className={styles.runActions}><button className={styles.primary} onClick={()=>{setPageHistory([]);setSelectedPageToken('');void run();}} disabled={busy||!status?.configured}>{busy?'Đang tải…':'Làm mới dữ liệu'}</button><span>{updated?'Cập nhật '+updated:activeSnapshot?.state==='loading'?'Đang tự tải dữ liệu Google…':'Dữ liệu được tự tải khi mở GMC'}</span></div>
          {error&&<GmcErrorNotice info={error}/>}
          {result&&<>
            {result.message&&<div className={styles.notice}>{result.message}</div>}
            {(items.length>0||products)&&<>{section==='products'&&products&&archivedOnPage>0&&<div className={styles.archiveNotice}><strong>{archivedOnPage} sản phẩm trong trang này đang được lưu trữ.</strong><span>Google ẩn sản phẩm đã lưu trữ khỏi danh sách chính và không phân phối chúng. Xem trong mục <b>Sản phẩm → Lưu trữ</b> trên Merchant Center. Đây là một trang kết quả; dùng nút chuyển trang để xem thêm.</span></div>}<div className={styles.resultHeading}><strong>{products?`${visibleItems.length} / ${payload.totalSize ?? visibleItems.length}`:visibleItems.length} {products?'sản phẩm':'mục dữ liệu'} · trang {pageHistory.length+1}{payload.nextPageToken?' · còn trang tiếp theo':''}</strong><div className={styles.resultFilters}>{section==='products'&&products&&<select aria-label="Lọc theo trạng thái sản phẩm" value={productVisibility} onChange={e=>setProductVisibility(e.target.value as typeof productVisibility)}><option value="all">Tất cả trạng thái</option><option value="active">Đang hoạt động</option><option value="pending">Đang xét duyệt</option><option value="archived">Đã lưu trữ</option></select>}<input placeholder={products?'Tìm toàn bộ theo tên hoặc mã hàng…':'Lọc kết quả đã tải…'} value={productSearch} onChange={e=>setProductSearch(e.target.value)}/></div></div>{visibleItems.length===0?<div className={styles.empty}>Không có sản phẩm phù hợp với bộ lọc. Hãy đổi trạng thái hoặc từ khóa tìm kiếm.</div>:<div className={styles.tableWrap}><table><thead><tr>{products?<><th>Sản phẩm / mã hàng</th><th>Giá bán</th><th>Tồn kho</th><th>Trạng thái Google</th><th>Vấn đề</th><th/></>:<>{columns.map(key=><th key={key}>{label(key)}</th>)}<th/></>}</tr></thead><tbody>{visibleItems.map((item,index)=>{
              const attributes=obj(item.productAttributes||item.attributes);const productStatus=obj(item.productStatus);const issues=Array.isArray(productStatus.itemLevelIssues)?productStatus.itemLevelIssues:[];const price=obj(attributes.price);return <tr key={String(item.name||index)}>{products?<><td><div className={styles.product}>{safeUrl(attributes.imageLink)&&<img src={safeUrl(attributes.imageLink)} alt="" loading="lazy"/>}<div><b>{attributes.title||item.offerId||item.name}</b><small>{item.offerId||item.name}</small></div></div></td><td>{price.amountMicros!=null?new Intl.NumberFormat("vi-VN").format(Number(price.amountMicros)/1_000_000)+' '+(price.currencyCode||''):'—'}</td><td>{({IN_STOCK:'Còn hàng',OUT_OF_STOCK:'Hết hàng',PREORDER:'Đặt trước',BACKORDER:'Chờ hàng'} as Record<string,string>)[attributes.availability]||attributes.availability||'Chưa cung cấp'}</td><td><div className={styles.productState}><strong data-tone={merchantProductState(item).tone}>{merchantProductState(item).label}</strong>{!item.archived&&merchantDestinationStatus(productStatus).filter(d=>['Quảng cáo Shopping','Trang miễn phí'].includes(d.name)).map(d=><small key={d.name}>{d.name}: {d.state}</small>)}</div></td><td><span className={issues.length||merchantChannelWarnings(productStatus).length?styles.issue:styles.ok}>{item.archived?"—":merchantChannelWarnings(productStatus).length?merchantChannelWarnings(productStatus).map(d=>d.name+": "+d.state).join(" · "):merchantIssueSummary(productStatus)}</span></td><td><button onClick={()=>setDetail(item)}>Xem chi tiết</button></td></>:<>{columns.map(key=><td key={key}>{friendlyValue(key,item[key])}</td>)}<td><button onClick={()=>setDetail(item)}>Xem chi tiết</button></td></>}</tr>;
            })}</tbody></table></div>}</>}
            {singleResource&&<section className={styles.singleResource} aria-label="Thông tin cửa hàng"><div className={styles.detailGrid}>{responseFields.map(([key,value])=><article key={key}><span>{label(key)}</span><strong>{friendlyDetailValue(key,value)}</strong></article>)}</div></section>}
            {emptyRead&&!products&&<div className={styles.empty}><h2>{section==='quality'?'Chưa phát hiện vấn đề': 'Chưa có dữ liệu'}</h2><p>{emptyResultText(section)}</p></div>}
            {payload.nextPageToken&&<div className={styles.runActions}><button onClick={()=>{setPageHistory(old=>[...old,selectedPageToken]);void run(payload.nextPageToken);}} disabled={busy}>{busy?'Đang tải trang…':'Xem trang tiếp theo →'}</button></div>}
            {pageHistory.length>0&&<button onClick={()=>{const token=pageHistory.at(-1)||'';setPageHistory(old=>old.slice(0,-1));void run(token);}} disabled={busy}>← Trang trước</button>}
          </>}
        </>}</div></section>
      </>}
    </main></div>
    {detail&&<div className={styles.backdrop} onMouseDown={e=>{if(e.target===e.currentTarget)setDetail(null);}}><section className={styles.drawer} role="dialog" aria-modal="true" aria-label="Chi tiết dữ liệu GMC"><header><div><small>GOOGLE MERCHANT CENTER</small><h2>Chi tiết dữ liệu</h2></div><button onClick={()=>setDetail(null)} aria-label="Đóng chi tiết">×</button></header>{section==='products'&&Boolean(detail.productAttributes||detail.attributes)&&<MerchantProductEditor key={String(detail.name)} product={detail} request={request} enabled={permissions.includes('gmc.manage')&&!!status?.mutationsEnabled} onSaved={()=>{setDetail(null);void load();}}/>}{Boolean(detail.archived)&&<div className={styles.archiveNotice}><strong>Sản phẩm đang được lưu trữ trên Google.</strong><span>Sản phẩm đã lưu trữ sẽ không xuất hiện trong danh sách sản phẩm chính và không được Google phân phối. Có thể xem hoặc khôi phục trong mục Lưu trữ của Merchant Center.</span></div>}{(()=>{const productStatus=obj(detail.productStatus);const issues=Array.isArray(productStatus.itemLevelIssues)?productStatus.itemLevelIssues:[];return <>{!detail.archived&&<section className={styles.issueDetails}><h3>Trạng thái hiển thị</h3><strong>{merchantProductState(detail).label}</strong>{merchantDestinationStatus(productStatus).map(d=><p key={d.name}>{d.name}: {d.state}</p>)}</section>}{issues.length>0?<section className={styles.issueDetails}><h3>Google báo {issues.length} vấn đề</h3>{issues.map((issue:Record<string,any>,index:number)=><article key={`${issue.code||'issue'}-${index}`}><strong>{issue.description||issue.code||'Vấn đề sản phẩm'}</strong>{issue.detail&&<p>{issue.detail}</p>}{issue.attribute&&<small>Thông tin liên quan: {label(issue.attribute)}</small>}<small>Mức ảnh hưởng: {merchantIssueGuidance(issue).severity}</small><p><b>Gợi ý kiểm tra:</b> {merchantIssueGuidance(issue).guidance}</p>{safeUrl(issue.documentation)&&<a href={safeUrl(issue.documentation)} target="_blank" rel="noreferrer">Xem hướng dẫn của Google ↗</a>}</article>)}</section>:Boolean(detail.productAttributes||detail.attributes)&&<div className={styles.notice}>{merchantIssueSummary(productStatus)}. Xem trạng thái từng kênh ở trên.</div>}<div className={styles.detailGrid}>{Object.entries(obj(detail.productAttributes||detail.attributes).title?detail.productAttributes||detail.attributes:detail).filter(([key])=>!['productStatus','customAttributes'].includes(key)).map(([key,value])=><article key={key}><span>{label(key)}</span><strong>{friendlyValue(key,value)}</strong></article>)}</div>{productStatus.googleExpirationDate&&<p className={styles.detailFootnote}>Google ghi ngày hết hạn: {new Date(productStatus.googleExpirationDate).toLocaleString('vi-VN')}</p>}</>;})()}</section></div>}
  </section>;
}
