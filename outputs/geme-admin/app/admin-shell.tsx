"use client";

import AdminGlobalSearch, { type GlobalSearchResult } from "./admin-global-search";
import { useVisiblePoll } from "../lib/use-visible-poll";
import { createConcurrencyLimiter } from "../lib/concurrency-limiter";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import type { AdminProduct } from "./products-workspace";
import type { AdminCategory } from "./categories-workspace";
import type { DashboardReport } from "./dashboard-workspace";
import type { Tab as InventoryTab } from "./inventory-workspace";
import type { OrderReceiptData, OrderReceiptLine } from "./order-receipt-modal";
import { DEFAULT_MATERIALS, normalizeMaterialOptions } from "./materials-model";
import type { MaterialOption, MaterialMutationValue, MaterialSyncStatus } from "./materials-model";
import type { SphereStoneGroup } from "./materials-workspace";
import type { AdminCalendarEvent } from "./calendar-workspace";
import { adminPath, apiBaseUrl } from "../lib/api";
import { probeAdminConnection } from "../lib/admin-connection";
import { fromApiProduct, toApiProduct } from "./product-api-mapper";
import { MAX_PRODUCT_IMAGES } from "./product-images";
import { adminOrderQuery } from "./admin-order-query";
import OrderPaymentQrModal, { OrderQrButton } from "./order-payment-qr-modal";
import type { OrderQrSnapshot } from "./order-payment-qr-state";
import { getOfflinePosDeviceId, listOfflineOrders, loadOfflinePosGrant, loadOfflinePosSnapshot, lockOfflinePos, saveOfflinePosGrant, saveOfflinePosSnapshot, updateOfflineOrder, deleteOfflineOrder, type OfflineOrderRecord, type OfflinePosGrant } from "./offline-pos-store";
import { enqueueOfflinePosOrder } from "./offline-pos-queue";
import InventoryReceiptPasswordSettings from "./inventory-receipt-password-settings";

function WorkspaceLoading() {
  return <div className="workspace-loading" role="status" aria-live="polite">Đang tải nội dung…</div>;
}


const CollectionStudio = dynamic(() => import("./collection-studio"), { loading: WorkspaceLoading });
const ProductsWorkspace = dynamic(() => import("./products-workspace"), { loading: WorkspaceLoading });
const PriceProfileWorkspace = dynamic(() => import("./price-profile-workspace"), { loading: WorkspaceLoading });
const ProductCreatePage = dynamic(() => import("./product-create-page"), { loading: WorkspaceLoading });
const CategoriesWorkspace = dynamic(() => import("./categories-workspace"), { loading: WorkspaceLoading });
const CustomersWorkspace = dynamic(() => import("./customers-workspace"), { loading: WorkspaceLoading });
const LoyaltyWorkspace = dynamic(() => import("./loyalty-workspace"), { loading: WorkspaceLoading });
const OrderCreateWorkspace = dynamic(() => import("./order-create-workspace"), { loading: WorkspaceLoading });
const PromotionsWorkspace = dynamic(() => import("./promotions-workspace"), { loading: WorkspaceLoading });
const PromotionCreateWorkspace = dynamic(() => import("./promotion-create-workspace"), { loading: WorkspaceLoading });
const BlogWorkspace = dynamic(() => import("./blog-workspace"), { loading: WorkspaceLoading });
const BlogEditorPage = dynamic(() => import("./blog-editor-page"), { loading: WorkspaceLoading });
const ReportsWorkspace = dynamic(() => import("./reports-workspace"), { loading: WorkspaceLoading });
const RevenueWorkspace = dynamic(() => import("./revenue-workspace"), { loading: WorkspaceLoading });
const ProfitReportWorkspace = dynamic(() => import("./profit-report-workspace"), { loading: WorkspaceLoading });
const CalendarWorkspace = dynamic(() => import("./calendar-workspace"), { loading: WorkspaceLoading });
const TodayEventsModal = dynamic(() => import("./calendar-workspace").then((module) => module.TodayEventsModal), { loading: WorkspaceLoading });
const MaterialsWorkspace = dynamic(() => import("./materials-workspace"), { loading: WorkspaceLoading });
const BannerFooterWorkspace = dynamic(() => import("./banner-footer-workspace"), { loading: WorkspaceLoading });
const PolicyWorkspace = dynamic(() => import("./policy-workspace"), { loading: WorkspaceLoading });
const InventoryWorkspace = dynamic(() => import("./inventory-workspace"), { loading: WorkspaceLoading });
const DashboardWorkspace = dynamic(() => import("./dashboard-workspace"), { loading: WorkspaceLoading });
const OrderReceiptModal = dynamic(() => import("./order-receipt-modal"), { loading: WorkspaceLoading });
const OrderDetailPanel = dynamic(() => import("./order-detail-panel"), { loading: WorkspaceLoading });
const ShippingWorkspace = dynamic(() => import("./shipping-workspace"), { loading: WorkspaceLoading });
const SocialWorkspace = dynamic(() => import("./social-workspace"), { loading: WorkspaceLoading });
const ShopeeWorkspace = dynamic(() => import("./shopee-workspace"), { loading: WorkspaceLoading });
const OperationsWorkspace = dynamic(() => import("./operations-workspace"), { loading: WorkspaceLoading });
const ContactInquiriesWorkspace = dynamic(() => import("./contact-inquiries-workspace"), { loading: WorkspaceLoading });
const GmailWorkspace = dynamic(() => import("./gmail-workspace"), { loading: WorkspaceLoading });
const MarketingWorkspace = dynamic(() => import("./marketing-workspace"), { loading: WorkspaceLoading });
const AdsReportingWorkspace = dynamic(() => import("./ads-reporting-workspace"), { loading: WorkspaceLoading });
const ChatgptAdsWorkspace = dynamic(() => import("./chatgpt-ads-workspace"), { loading: WorkspaceLoading });
const MerchantWorkspace = dynamic(() => import("./merchant-workspace"), { loading: WorkspaceLoading });
const GoogleAdsWorkspace = dynamic(() => import("./google-ads-workspace"), { loading: WorkspaceLoading });
const AccessWorkspace = dynamic(() => import("./access-workspace"), { loading: WorkspaceLoading });
const WarrantyWorkspace = dynamic(() => import("./warranty-workspace"), { loading: WorkspaceLoading });
const ReturnsWorkspace = dynamic(() => import("./returns-workspace"), { loading: WorkspaceLoading });
const ProductReviewsWorkspace = dynamic(() => import("./product-reviews-workspace"), { loading: WorkspaceLoading });

type Row = Record<string, any>;
type GeneralFormView = "products" | "categories" | "customers" | "promotions" | "posts";
type FieldDefinition = { key: string; label: string; type?: string; numeric?: boolean };
type Product = AdminProduct;
type Order = OrderReceiptData & { apiId?:string; product:string; sku:string; quantity:number };
type AdminData = { products:Product[]; orders:Order[]; categories:AdminCategory[]; customers:Row[]; promotions:Row[]; posts:Row[]; materials:MaterialOption[]; sphereStoneGroups:SphereStoneGroup[] };
type AdminNotification = { id:string; type:string; title:string; message:string; entityType?:string|null; entityId?:string|null; createdAt:string; readAt:string|null };
type AdminNotificationResponse = { items:AdminNotification[]; unreadCount:number };
type Pos365Status = { configured:boolean; storeConfigured:boolean; credentialsConfigured:boolean; syncEnabled:boolean; orderSyncEnabled:boolean; branchIdConfigured:boolean; mediaPublicUrlConfigured?:boolean };
type Pos365QueueSummary = { receipts:{pending:number;failed:number};prices:{pending:number;failed:number};stocks:{pending:number;failed:number};images?:{pending?:number;failed?:number;skipped?:number};orders:{pending:number;blocked:number;synced:number} };
type Pos365TestResult = { ok:boolean; code:string; message:string; branchCount?:number; branchName?:string };
type ViewKey = keyof AdminData | "overview" | "reports" | "revenue" | "profit" | "marketing" | "googleAds" | "gmc" | "metaAds" | "chatgptAds" | "calendar" | "settings" | "pricing" | "productCreate" | "accessories" | "orderCreate" | "promotionCreate" | "blogEditor" | "banners" | "policies" | "inventory" | "inventoryInbound" | "inventoryOutbound" | "inventoryHistory" | "inventoryReceipts" | "shipping" | "social" | "shopee" | "shopeeOrders" | "operations" | "access" | "contacts" | "gmail" | "loyalty" | "warranty" | "returns" | "reviews" | "collections";

const paths:Record<string,string>={
  home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/><path d="M9 21v-6h6v6"/>',bag:'<rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 6V4a4 4 0 0 1 8 0v2M8 11h8"/>',box:'<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="M3 8v9l9 5 9-5V8M12 13v9"/>',folder:'<path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 9h18"/>',users:'<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',tag:'<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V4h9l8.6 8.6a.57.57 0 0 1 0 .8Z"/><circle cx="7.5" cy="8.5" r="1"/>',file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h8"/>',inventory:'<path d="M3 7h18v14H3zM5 3h14v4H5zM8 11h8M8 15h8"/>',chart:'<path d="M3 3v18h18M7 14l4-4 4 3 6-7M17 6h4v4"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1a1.7 1.7 0 1 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1A1.7 1.7 0 0 0 4.2 12H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z"/>',cart:'<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',coins:'<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v5c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 11v5c0 1.7 3.6 3 8 3 1.6 0 3.1-.2 4.4-.5M20 11v4"/><circle cx="19" cy="19" r="3"/>',person:'<circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',cube:'<path d="m12 3 9 5-9 5-9-5 9-5ZM3 8v9l9 5 9-5V8M12 13v9"/>',search:'<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/>',chevron:'<path d="m7 10 5 5 5-5"/>',arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',gem:'<path d="M6 3h12l4 6-10 12L2 9zM2 9h20M8 3l4 18 4-18M6 3 2 9m16-6 4 6"/>',gift:'<rect x="3" y="9" width="18" height="12" rx="1"/><path d="M2 5h20v4H2zM12 5v16M12 5H8a2 2 0 1 1 2-2c0 1 2 2 2 2Zm0 0h4a2 2 0 1 0-2-2c0 1-2 2-2 2Z"/>',truck:'<path d="M3 6h11v12H3zM14 10h4l3 3v5h-7z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="17.5" cy="19" r="1.5"/>',
};
Object.assign(paths,{check:'<path d="m5 12 4 4L19 6"/>',print:'<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 14h12v7H6zM18 12h.01"/>',phone:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.4 19.4 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z"/>'});
Object.assign(paths,{image:'<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>'});
Object.assign(paths,{mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'});
function Icon({name,className}:{name:string;className?:string}) { return <svg className={className} viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{__html:paths[name]||paths.box}}/>; }

const seed:AdminData={products:[],orders:[],categories:[],customers:[],promotions:[],posts:[],materials:DEFAULT_MATERIALS,sphereStoneGroups:[]};
const apiBase=apiBaseUrl;
function fromApiMaterial(value:Row):MaterialOption{return normalizeMaterialOptions([{...value,scope:value.scope==="GEMSTONE"?"Đá quý":"Trang sức"}])[0];}
function toApiMaterial(value:Partial<Omit<MaterialOption,"imageUrl">> & {imageUrl?:string|null},index=0){return {name:String(value.name||""),scope:value.scope==="Đá quý"?"GEMSTONE":"JEWELRY",kind:value.kind||"STONE",active:value.active!==false,imageUrl:value.imageUrl??null,sortOrder:Number(value.sortOrder??index),...(value.appliedCategoryIds!==undefined?{appliedCategoryIds:value.appliedCategoryIds}:{})};}
function fromApiSphereStoneGroup(value:Row):SphereStoneGroup{const types=Array.isArray(value.stoneTypes)?value.stoneTypes:[];const stoneTypes=types.map((type:Row)=>({id:String(type.id),groupId:String(type.groupId),name:String(type.name||""),slug:String(type.slug||""),sortOrder:Number(type.sortOrder)||0,isActive:type.isActive!==false,productCount:Number(type._count?.products)||0}));return {id:String(value.id),name:String(value.name||""),slug:String(value.slug||""),sortOrder:Number(value.sortOrder)||0,isActive:value.isActive!==false,productCount:stoneTypes.reduce((total:number,type:SphereStoneGroup["stoneTypes"][number])=>total+type.productCount,0),stoneTypes};}
function fromApiCategory(value:Row):AdminCategory{const kind=value.kind==="GEMSTONE"?"Đá quý":value.kind==="OTHER"?"Vật phẩm":"Trang sức";const originalName=String(value.name||"");const name=kind==="Vật phẩm"&&originalName.trim().toLocaleLowerCase("vi")==="khác"?"Vật phẩm":originalName;return {id:String(value.id),name,slug:String(value.slug||""),products:Number(value._count?.products)||0,status:value.status==="INACTIVE"?"Đã ẩn":"Hoạt động",kind,usage:value.usage==="GEMSTONE_TYPE"?"stone":"product",level:Number(value.level)||1,pricingMode:kind==="Đá quý"&&value.pricingMode==="QUALITY"?"GEMSTONE_SIZE":value.pricingMode||"FIXED",parentId:value.parentId||undefined,description:value.description||"",sortOrder:String(value.sortOrder??0),image:value.imageUrl||"",bannerUrl:value.bannerUrl||"",seoTitle:value.seoTitle||"",seoDescription:value.seoDescription||"",isHot:Boolean(value.isHot)};}
function toApiCategory(value:AdminCategory){return {name:value.name,slug:value.slug,kind:value.kind==="Đá quý"?"GEMSTONE":value.kind==="Vật phẩm"?"OTHER":"JEWELRY",usage:value.usage==="stone"?"GEMSTONE_TYPE":"PRODUCT_CATEGORY",level:value.level??(value.parentId?2:1),pricingMode:value.pricingMode||"FIXED",parentId:value.parentId||null,description:value.description||null,status:value.status==="Đã ẩn"?"INACTIVE":"ACTIVE",sortOrder:Number(value.sortOrder)||0,imageUrl:value.image||null,bannerUrl:value.bannerUrl||null,seoTitle:value.seoTitle||null,seoDescription:value.seoDescription||null,isHot:Boolean(value.isHot)};}
function fromApiCustomer(value:Row):Row{return {id:String(value.id),apiId:String(value.id),name:value.name||"",email:value.email||"",phone:value.phone||"",orders:Number(value._count?.orders)||0,total:Number(value.netCaptured)||0,status:value.status==="INACTIVE"?"Inactive":"Active",segment:value.segment||"Khách mới",joined:value.createdAt?new Date(value.createdAt).toLocaleDateString("vi-VN"):"",address:value.defaultAddress||"",note:value.note||"",reviews:Number(value._count?.reviews)||0,history:(value.orders||[]).map((order:Row)=>({id:order.code,date:new Date(order.placedAt).toLocaleDateString("vi-VN"),product:order.items?.map((item:Row)=>item.productName).join(", ")||"Đơn hàng",image:order.items?.[0]?.product?.images?.[0]?.url||"",price:Number(order.totalAmount)||0,status:order.status})),avatar:value.avatarUrl||""};}
const orderStatusUi:Record<string,string>={PENDING_PAYMENT:"Chờ thanh toán",PENDING_CONFIRMATION:"Chờ xác nhận",PROCESSING:"Đang xử lý",SHIPPING:"Đang giao",DELIVERED:"Đã giao",CANCELLED:"Đã hủy"};
const salesChannelLabel=(channel:unknown)=>{const key=String(channel||"").trim().toUpperCase();const known:Record<string,string>={WEBSITE:"Website",DIRECT:"Bán trực tiếp",STORE:"Bán trực tiếp",SHOPEE:"Shopee",FACEBOOK:"Facebook",INSTAGRAM:"Instagram",TIKTOK:"TikTok"};return known[key]||String(channel||"Kênh chưa xác định").replaceAll("_"," ");};
function fromApiOrder(value:Row):Order{
  const rawItems=Array.isArray(value.items)?value.items:[];
  const items:OrderReceiptLine[]=rawItems.map((item:Row,index:number)=>({id:String(item.id||index),productName:String(item.productName||"Sản phẩm"),productSku:String(item.productSku||"—"),quality:item.quality||null,beadSize:item.beadSize||null,quantity:Number(item.quantity)||0,unitPrice:Number(item.unitPrice)||0,lineTotal:Number(item.lineTotal)||0,image:item.product?.images?.[0]?.url||"",weightGrams:item.product?.weightGrams==null?null:Number(item.product.weightGrams)}));
  const first=rawItems[0];
  const paymentRows:Row[]=Array.isArray(value.payments)?value.payments:[];
  const method=paymentRows.find((payment)=>payment.method!=="COD")?.method||paymentRows[0]?.method||"COD";
  const salesChannel=String(value.salesChannel||((value.shippingMethod==="Bán trực tiếp tại cửa hàng")?"DIRECT":"WEBSITE")).toUpperCase();
  const storeSale=salesChannel==="DIRECT"||salesChannel==="STORE";
  const subtotal=Number(value.subtotal)||items.reduce((sum,item)=>sum+item.lineTotal,0);
  const captured=paymentRows.filter((payment)=>["PAID","PARTIALLY_REFUNDED","REFUNDED"].includes(String(payment.status))).reduce((sum,payment)=>sum+Number(payment.amount||0),0);
  const refunded=paymentRows.reduce((sum,payment)=>sum+(Array.isArray(payment.refunds)?payment.refunds.reduce((rowSum:number,refund:Row)=>rowSum+Number(refund.amount||0),0):0),0);
  const paymentStatus=captured>0&&refunded>=captured?"REFUNDED":captured>=Number(value.totalAmount||0)&&captured>0?(refunded>0?"PARTIALLY_REFUNDED":"PAID"):captured>0?"PARTIALLY_PAID":paymentRows.some((payment)=>payment.status==="FAILED")&&!paymentRows.some((payment)=>payment.status==="PENDING")?"FAILED":"PENDING";
  const paymentEntries=paymentRows.map((payment)=>({id:String(payment.id||""),method:String(payment.method||""),status:String(payment.status||""),amount:Number(payment.amount)||0,providerRef:payment.providerRef||null,paidAt:payment.paidAt||null,recordedByAdminId:payment.recordedByAdminId||null,recordingNote:payment.recordingNote||null,refundedAmount:Array.isArray(payment.refunds)?payment.refunds.reduce((sum:number,refund:Row)=>sum+Number(refund.amount||0),0):0}));
  return {id:String(value.code),apiId:String(value.id),customer:value.customerName||value.customer?.name||"",phone:value.customerPhone||value.customer?.phone||"",email:value.customerEmail||value.customer?.email||"",salesChannel,buyerTypeAtCheckout:value.buyerTypeAtCheckout||null,product:first?.productName||"",sku:first?.productSku||"",quantity:items.reduce((sum,item)=>sum+item.quantity,0),subtotal,discountAmount:Number(value.discountAmount)||0,shippingFee:Number(value.shippingFee)||0,total:Number(value.totalAmount)||0,payment:method==="COD"?(storeSale?"Tiền mặt tại quầy":"COD (thu khi giao)"):method,paymentStatus,qrPaymentStartedAt:value.qrPaymentStartedAt||null,qrPaymentExpiresAt:value.qrPaymentExpiresAt||null,paymentCaptured:captured,paymentRefunded:refunded,paymentBalance:Math.max(0,Number(value.totalAmount||0)-captured),paymentEntries,emailOutbox:Array.isArray(value.emailOutbox)?value.emailOutbox[0]||null:null,shipping:String(value.shippingMethod||""),address:String(value.shippingAddress||""),trackingCode:String(value.trackingCode||""),shippingProvider:value.shippingProvider||null,shippingServiceCode:value.shippingServiceCode||null,carrierShipmentStatus:value.carrierShipmentStatus||null,carrierShipmentError:value.carrierShipmentError||null,carrierFreightPayment:value.carrierFreightPayment||null,carrierCodAmount:value.carrierCodAmount==null?null:Number(value.carrierCodAmount),carrierStatusCode:value.carrierStatusCode==null?null:Number(value.carrierStatusCode),carrierStatusName:value.carrierStatusName||null,carrierStatusAt:value.carrierStatusAt||null,carrierLocation:value.carrierLocation||null,carrierFee:value.carrierFee==null?null:Number(value.carrierFee),status:orderStatusUi[value.status]||String(value.status||""),time:new Date(value.placedAt).toLocaleTimeString("vi-VN",{hour:"2-digit",minute:"2-digit"}),date:new Date(value.placedAt).toLocaleDateString("vi-VN"),placedAt:value.placedAt?String(value.placedAt):undefined,note:String(value.note||""),pos365SyncStatus:value.pos365SyncStatus||null,pos365SyncError:value.pos365SyncError||null,items};
}
function preserveOrderImages(next:Order,previous:Order):Order{return {...next,items:next.items.map((item,index)=>{const prior=previous.items.find((candidate)=>candidate.id===item.id)||previous.items[index];const sameProduct=prior?.productSku===item.productSku;return {...item,image:item.image||(sameProduct?prior?.image:"")||"",weightGrams:item.weightGrams??(sameProduct?prior?.weightGrams:null)??null};})};}
function promotionDateTimeParts(value:unknown){const date=new Date(String(value||""));if(Number.isNaN(date.getTime()))return {date:"",time:""};return {date:date.toLocaleDateString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh"}),time:date.toLocaleTimeString("vi-VN",{timeZone:"Asia/Ho_Chi_Minh",hour:"2-digit",minute:"2-digit",hourCycle:"h23"})};}
function promotionLocalTimeToIso(dateValue:unknown,timeValue:unknown){const match=String(dateValue||"").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);const time=String(timeValue||"").match(/^(\d{1,2}):(\d{2})$/);if(!match||!time)return undefined;const [,day,month,year]=match;const local=`${year}-${month.padStart(2,"0")}-${day.padStart(2,"0")}T${time[1].padStart(2,"0")}:${time[2]}:00+07:00`;const parsed=new Date(local);return Number.isNaN(parsed.getTime())?undefined:parsed.toISOString();}
function fromApiPromotion(value:Row):Row {
  const labels:Record<string,string>={PERCENTAGE:"Giảm giá %",FIXED_AMOUNT:"Giảm giá theo tiền",FREE_SHIPPING:"Miễn phí ship",GIFT:"Quà tặng",POINTS:"Tích điểm"};
  const states:Record<string,string>={ACTIVE:"Đang diễn ra",SCHEDULED:"Sắp diễn ra",ENDED:"Đã kết thúc",PAUSED:"Tạm dừng",DRAFT:"Tạm dừng"};
  const targets=value.targets||[], starts=promotionDateTimeParts(value.startsAt), ends=promotionDateTimeParts(value.endsAt);
  const discount=value.type==="PERCENTAGE"?`${Number(value.value)||0}%`:value.type==="FREE_SHIPPING"?"Miễn phí ship":`${new Intl.NumberFormat("vi-VN").format(Number(value.value)||0)}₫`;
  const categoryIds=targets.filter((t:Row)=>t.categoryId&&!t.excluded).map((t:Row)=>t.categoryId);
  return {...value,apiId:String(value.id),apiStatus:value.status,apiDiscount:discount,apiValue:value.value,
    apiStartDate:starts.date,apiStartTime:starts.time,apiEndDate:ends.date,apiEndTime:ends.time,
    type:labels[value.type]||value.type,discount,startDate:starts.date,startTime:starts.time,endDate:ends.date,endTime:ends.time,
    status:states[value.status]||value.status,uses:Number(value._count?.usages)||0,image:value.imageUrl||"",visible:Boolean(value.visible),
    conditions:Array.isArray(value.conditions)?value.conditions:[],categoryId:categoryIds[0]||"",categoryScope:Boolean(categoryIds.length),
    categoryIds,excludedCategoryIds:targets.filter((t:Row)=>t.categoryId&&t.excluded).map((t:Row)=>t.categoryId),
    productIds:targets.filter((t:Row)=>t.productId&&!t.excluded).map((t:Row)=>t.productId),
    excludedProductIds:targets.filter((t:Row)=>t.productId&&t.excluded).map((t:Row)=>t.productId),
    products:targets.map((t:Row)=>t.product?.name||t.category?.name).filter(Boolean),history:[]};
}
function toApiPromotion(value:Row) {
  const types:Record<string,string>={"Giảm giá %":"PERCENTAGE","Giảm giá theo tiền":"FIXED_AMOUNT","Miễn phí ship":"FREE_SHIPPING","Quà tặng":"GIFT","Tích điểm":"POINTS"};
  const statuses:Record<string,string>={"Đang diễn ra":"ACTIVE","Sắp diễn ra":"SCHEDULED","Đã kết thúc":"ENDED","Tạm dừng":"PAUSED"};
  const sameStart=value.startDate===value.apiStartDate&&value.startTime===value.apiStartTime;
  const sameEnd=value.endDate===value.apiEndDate&&value.endTime===value.apiEndTime;
  const status=value.apiStatus==="DRAFT"&&value.status==="Tạm dừng"?"DRAFT":statuses[value.status]||"DRAFT";
  const discount=String(value.discount||"");
  const amount=value.apiDiscount===discount?Number(value.apiValue)||null:
    Number(value.type==="Giảm giá %"?discount.replace(/[^0-9.]/g,""):discount.replace(/[^0-9]/g,""))||null;
  return {name:value.name,description:value.description,type:types[value.type]||"PERCENTAGE",code:value.code||null,value:amount,
    startsAt:sameStart?value.startsAt:promotionLocalTimeToIso(value.startDate,value.startTime)||value.startsAt,
    endsAt:sameEnd?value.endsAt:promotionLocalTimeToIso(value.endDate,value.endTime)||value.endsAt,
    status,usageLimit:Number(value.usageLimit??value.codeLimit)||null,autoEndAtLimit:Boolean(value.autoEndAtLimit??value.autoEnd),
    minimumOrder:Number(value.minimumOrder??value.minOrder)||null,visible:value.visible!==false,conditions:value.conditions||[],
    imageUrl:value.image||value.imageUrl||null,
    categoryIds:value.categoryScope?(value.categoryIds?.length?value.categoryIds:[value.categoryId].filter(Boolean)):[],
    excludedCategoryIds:value.excludedCategoryIds||[],productIds:value.productIds||[],
    excludedProductIds:value.excludedProductIds||[],products:value.products||[]};
}
function fromApiPost(value:Row):Row{const images=(value.images||[]).map((image:Row)=>image.url).filter(Boolean);const coverImageUrl=value.coverImageUrl||images[0]||"";return {...value,apiId:String(value.id),name:value.title,category:value.category||"",tags:value.tags||[],author:value.author?.displayName||"Admin",date:value.publishedAt?new Date(value.publishedAt).toLocaleDateString("vi-VN"):"",status:value.status==="PUBLISHED"?"Đã xuất bản":value.status==="SCHEDULED"?"Đã lên lịch":"Bản nháp",summary:value.summary||"",coverImageUrl,images:images.length?images:coverImageUrl?[coverImageUrl]:[]};}
function toApiPost(value:Row){return {title:value.name,slug:value.slug||undefined,summary:value.summary,category:value.category,tags:value.tags,content:value.content,coverImageUrl:value.coverImageUrl||value.images?.[0]||null,images:value.images,status:value.status==="Đã xuất bản"?"PUBLISHED":value.status==="Đã lên lịch"?"SCHEDULED":"DRAFT",seoTitle:value.seoTitle,seoDescription:value.seoDescription};}
const menu:{key:ViewKey;label:string;icon:string;section:string;badge?:string;chevron?:boolean}[]=[{section:'TỔNG QUAN',key:'overview',label:'Tổng quan',icon:'home'},{section:'BÁN HÀNG',key:'orders',label:'Đơn hàng',icon:'bag',chevron:true},{section:'BÁN HÀNG',key:'shipping',label:'Quản lý giao hàng',icon:'truck'},{section:'BÁN HÀNG',key:'customers',label:'Khách hàng',icon:'users'},{section:'BÁN HÀNG',key:'warranty',label:'Bảo hành',icon:'file'},{section:'BÁN HÀNG',key:'returns',label:'Đổi trả hàng',icon:'file'},{section:'BÁN HÀNG',key:'reviews',label:'Đánh giá sản phẩm',icon:'star'},{section:'BÁN HÀNG',key:'loyalty',label:'Điểm thưởng',icon:'coins'},{section:'SẢN PHẨM & KHO',key:'products',label:'Sản phẩm',icon:'box',chevron:true},{section:'SẢN PHẨM & KHO',key:'accessories',label:'Vật phẩm',icon:'box'},{section:'SẢN PHẨM & KHO',key:'inventory',label:'Quản lý tồn kho',icon:'inventory',chevron:true},{section:'NỘI DUNG & TIẾP THỊ',key:'marketing',label:'Marketing',icon:'chart'},{section:'NỘI DUNG & TIẾP THỊ',key:'googleAds',label:'Google Ads',icon:'chart'},{section:'NỘI DUNG & TIẾP THỊ',key:'gmc',label:'Google Merchant Center',icon:'box'},{section:'NỘI DUNG & TIẾP THỊ',key:'metaAds',label:'Meta Ads',icon:'chart'},{section:'NỘI DUNG & TIẾP THỊ',key:'chatgptAds',label:'ChatGPT Ads',icon:'chart'},{section:'NỘI DUNG & TIẾP THỊ',key:'promotions',label:'Khuyến mãi',icon:'tag',chevron:true},{section:'NỘI DUNG & TIẾP THỊ',key:'posts',label:'Bài viết / Blog',icon:'file',chevron:true},{section:'NỘI DUNG & TIẾP THỊ',key:'social',label:'Mạng xã hội',icon:'file'},{section:'NỘI DUNG & TIẾP THỊ',key:'banners',label:'Banner & Footer',icon:'image'},{section:'NỘI DUNG & TIẾP THỊ',key:'policies',label:'Chính sách',icon:'file'},{section:'VẬN HÀNH',key:'operations',label:'Vận hành & đối soát',icon:'chart'},{section:'VẬN HÀNH',key:'calendar',label:'Lịch sự kiện',icon:'calendar'},{section:'BÁO CÁO',key:'reports',label:'Báo cáo',icon:'chart',chevron:true},{section:'KẾT NỐI & QUẢN TRỊ',key:'shopee',label:'Shopee',icon:'bag'},{section:'KẾT NỐI & QUẢN TRỊ',key:'contacts',label:'Tin nhắn liên hệ',icon:'file'},{section:'KẾT NỐI & QUẢN TRỊ',key:'gmail',label:'Gmail',icon:'mail'},{section:'KẾT NỐI & QUẢN TRỊ',key:'settings',label:'Cài đặt',icon:'settings'},{section:'KẾT NỐI & QUẢN TRỊ',key:'access',label:'Phân quyền',icon:'settings'}];
const adminViewPermissions:Partial<Record<ViewKey,readonly string[]>>={collections:['collections.read'],overview:['dashboard.read'],operations:['returns.read','finance.read','audit.read'],calendar:['calendar.read'],marketing:['marketing.read'],googleAds:['marketing.read','googleAds.manage'],gmc:['marketing.read','gmc.manage'],metaAds:['marketing.read'],chatgptAds:['marketing.read'],access:['access.manage'],orders:['orders.read'],orderCreate:['orders.write'],shipping:['shipping.read'],products:['catalog.products.read'],accessories:['catalog.accessories.read'],productCreate:['catalog.write'],pricing:['catalog.price.write'],categories:['catalog.write'],materials:['catalog.write'],customers:['customers.read'],loyalty:['customers.read'],warranty:['returns.read'],returns:['returns.read'],reviews:['reviews.read'],contacts:['contacts.read'],gmail:['settings.manage'],promotions:['promotions.read'],promotionCreate:['promotions.write'],posts:['content.read'],blogEditor:['content.write'],social:['social.read'],shopee:['integrations.read'],shopeeOrders:['integrations.read'],inventory:['inventory.read'],inventoryInbound:['inventory.write'],inventoryOutbound:['inventory.write'],inventoryHistory:['inventory.read'],inventoryReceipts:['inventory.read'],banners:['settings.manage'],policies:['settings.manage'],reports:['dashboard.read','finance.read','marketing.read','customers.read'],revenue:['finance.read'],profit:['finance.read'],settings:['settings.manage']};
const canOpenAdminView=(permissions:readonly string[],view:ViewKey)=>{const catalogPageMarkers=['catalog.products.read','catalog.accessories.read'];if(view==='products'||view==='accessories'){const required=adminViewPermissions[view]||[];return catalogPageMarkers.some((permission)=>permissions.includes(permission))?required.some((permission)=>permissions.includes(permission)):permissions.includes('catalog.read');}const required=adminViewPermissions[view]||[];return view==='reports'?required.every((permission)=>permissions.includes(permission)):required.some((permission)=>permissions.includes(permission));};
const viewMeta:Record<string,{title:string;description:string}>={collections:{title:'Collection Studio',description:'Quản lý bộ sưu tập và bố cục Storefront.'},overview:{title:'Tổng quan',description:'Tổng quan hoạt động của cửa hàng.'},orders:{title:'Đơn hàng',description:'Theo dõi và cập nhật trạng thái các đơn hàng.'},shipping:{title:'Quản lý giao hàng',description:'Chuẩn bị kiện hàng, tạo vận đơn Viettel Post và theo dõi hành trình giao.'},products:{title:'Sản phẩm',description:'Chỉ quản lý bài đăng trên website. SKU, biến thể và số lượng do mục Quản lý tồn kho phụ trách.'},accessories:{title:'Vật phẩm',description:'Quản lý bài đăng trong danh mục Vật Phẩm, gồm các món Charm đá.'},materials:{title:'Loại đá',description:'Quản lý loại đá cho Trang sức, Mặt đá quý và Vật phẩm.'},productCreate:{title:'Thêm bài đăng',description:'Chọn SKU đang có trong kho để tạo bài đăng bán trên GEME.'},categories:{title:'Danh mục',description:'Tổ chức sản phẩm theo nhóm để khách dễ tìm kiếm.'},customers:{title:'Khách hàng',description:'Thông tin khách hàng và lịch sử mua sắm.'},promotionCreate:{title:'Tạo khuyến mãi',description:'Lập chương trình khuyến mãi cho cửa hàng GEME.'},promotions:{title:'Khuyến mãi',description:'Quản lý mã ưu đãi đang áp dụng cho cửa hàng.'},posts:{title:'Bài viết / Blog',description:'Quản lý bài viết, chủ đề và trạng thái xuất bản.'},blogEditor:{title:'Trình soạn thảo blog',description:'Soạn bài viết cho GEME Journal.'},inventory:{title:'Quản lý tồn kho',description:'Theo dõi số lượng, nhập/xuất và lịch sử trong kho.'},reports:{title:'Báo cáo',description:'Tổng hợp hoạt động kinh doanh theo thời gian.'},revenue:{title:'Báo cáo theo doanh thu',description:'Theo dõi doanh thu và hiệu quả kinh doanh theo thời gian.'},social:{title:'Mạng xã hội',description:'Soạn, duyệt, lên lịch và theo dõi nội dung trên Facebook Page và Instagram Professional.'},settings:{title:'Cài đặt',description:'Cấu hình thông tin hiển thị cơ bản cho cửa hàng.'}};
viewMeta.warranty={title:'Quản lý bảo hành',description:'Tra hóa đơn mua hàng, ghi nhận phí dịch vụ và theo dõi quá trình bảo hành đến khi khách nhận lại sản phẩm.'};viewMeta.returns={title:'Đổi trả hàng',description:'Tiếp nhận yêu cầu đổi trả, kiểm tra thời hạn, duyệt xử lý và đối soát tồn kho, tiền chênh lệch.'};
viewMeta.reviews={title:'Đánh giá sản phẩm',description:'Kiểm duyệt đánh giá gắn với đơn đã mua trước khi hiển thị trên website.'};
viewMeta.banners={title:'Banner & Footer',description:'Quản lý hình ảnh banner, thông tin liên hệ và chân trang.'};
viewMeta.policies={title:'Chính sách',description:'Soạn, chỉnh sửa và kiểm soát nội dung chính sách khách hàng trên website GEME.'};
viewMeta.pricing={title:'Hồ sơ giá',description:'Quản lý bảng giá chuẩn theo SKU và biến thể; giá này được dùng trên website và đồng bộ sang POS365.'};
viewMeta.shopee={title:'Shopee',description:'Kết nối shop, đọc đơn hàng và ghép SKU GEME trong queue riêng.'};
viewMeta.shopeeOrders={title:'Đơn Shopee',description:'Xem riêng đơn marketplace; trạng thái Shopee được đồng bộ theo chế độ chỉ đọc.'};
viewMeta.operations={title:'Vận hành & đối soát',description:'Theo dõi reservation tồn kho, trả hàng, hoàn tiền, COD và nhật ký quản trị.'};
viewMeta.contacts={title:'Tin nhắn liên hệ',description:'Quản lý yêu cầu khách gửi từ biểu mẫu liên hệ trên website GEME.'};
viewMeta.gmail={title:'Gmail',description:'Hộp thư Gmail của GEME. Tách biệt với tin nhắn gửi từ biểu mẫu website.'};
viewMeta.access={title:'Vai trò & quyền truy cập',description:'Cấp quyền quản trị theo chức năng và kiểm tra dấu vết thay đổi.'};
viewMeta.loyalty={title:'Điểm thưởng',description:'Cấu hình tích điểm, đổi điểm và theo dõi sổ giao dịch thành viên.'};
viewMeta.profit={title:'Lợi nhuận sau giá nhập',description:'Theo dõi doanh thu hàng bán sau khi trừ giá vốn nhập kho.'};
viewMeta.calendar={title:'Lịch sự kiện',description:'Lên lịch các sự kiện, công việc và nhắc việc của cửa hàng.'};
viewMeta.marketing={title:'Marketing',description:'Theo dõi nguồn truy cập, đăng ký, đơn đã thanh toán và hiệu quả chiến dịch.'};viewMeta.googleAds={title:'Google Ads',description:'Quản lý chiến dịch, nhóm quảng cáo, quảng cáo, từ khóa, ngân sách, chuyển đổi và danh mục Google Ads API.'};viewMeta.gmc={title:'Google Merchant Center',description:'Theo dõi hiệu quả hiển thị miễn phí và quảng cáo sản phẩm trên Google.'};viewMeta.metaAds={title:'Meta Ads',description:'Báo cáo chiến dịch quảng cáo Facebook và Instagram.'};viewMeta.chatgptAds={title:'ChatGPT Ads',description:'Quản lý tài khoản, chiến dịch, mẫu quảng cáo, sản phẩm và đo lường chuyển đổi trên ChatGPT.'};
const money=(n:number|string)=>new Intl.NumberFormat('vi-VN').format(Number(n)||0)+' ₫';
function statusClass(value:string){return /Đã giao|Đang bán|Đang hoạt động|Đang hiển thị|Đã xuất bản|Thành viên|Hoàn tất|Còn hàng/i.test(value)?'green':/Chờ|Đang xử lý|Đang áp dụng|Bản nháp|Tạm ẩn|Sắp hết/i.test(value)?'amber':/Đang giao/i.test(value)?'blue':'red';}
function Pill({children}:{children:string}){return <span className={`status-pill ${statusClass(children)}`}>{children}</span>;}
function Thumb({index=0}:{index?:number}){const colors=['#9274a2','#aab9c2','#779b82','#c3a176','#a36561'];return <span className="product-thumb" style={{color:colors[index%colors.length]}}><Icon name="gem"/></span>;}
function PageTitle({view,children}:{view:ViewKey;children?:React.ReactNode}){return <div className="page-heading"><div><h1>{viewMeta[view].title}</h1><p>{viewMeta[view].description}</p></div>{children}</div>;}

const fieldDefs:Record<GeneralFormView,FieldDefinition[]>={products:[{key:'id',label:'Mã sản phẩm'},{key:'name',label:'Tên sản phẩm'},{key:'price',label:'Giá bán (₫)',numeric:true},{key:'status',label:'Trạng thái'}],categories:[{key:'name',label:'Tên danh mục'},{key:'slug',label:'Đường dẫn (slug)'},{key:'products',label:'Số sản phẩm',numeric:true},{key:'status',label:'Trạng thái'}],customers:[{key:'id',label:'Mã khách hàng'},{key:'name',label:'Họ tên'},{key:'phone',label:'Số điện thoại'},{key:'email',label:'Email',type:'email'},{key:'orders',label:'Số đơn hàng',numeric:true},{key:'total',label:'Tổng chi tiêu (₫)',numeric:true}],promotions:[{key:'code',label:'Mã ưu đãi'},{key:'name',label:'Tên chương trình'},{key:'discount',label:'Mức ưu đãi'},{key:'uses',label:'Lượt dùng',numeric:true},{key:'expiry',label:'Hạn sử dụng'}],posts:[{key:'name',label:'Tiêu đề bài viết'},{key:'category',label:'Danh mục'},{key:'date',label:'Ngày đăng'}]};

export default function AdminShell({initialPermissions,initialRole,initialAdminId}:{initialPermissions?:string[];initialRole?:string;initialAdminId?:string}){
  const [view,setView]=useState<ViewKey>('overview');
  const [navigationReady,setNavigationReady]=useState(false);
  const currentView=useRef<ViewKey>(view);
  currentView.current=view;
  useEffect(()=>{
    const readView=()=>{
      const requested=new URL(window.location.href).searchParams.get("view") as ViewKey|null;
      return requested&&Object.prototype.hasOwnProperty.call(viewMeta,requested)&&initialPermissions&&canOpenAdminView(initialPermissions,requested)?requested:"overview";
    };
    setView(readView());setNavigationReady(true);
    const onPop=()=>{
      const next=readView();
      if(next!==currentView.current&&!window.dispatchEvent(new Event("geme:admin-draft-leave",{cancelable:true}))){const url=new URL(window.location.href);url.searchParams.set("view",currentView.current);window.history.pushState({},"",url);return;}
      if(currentView.current==="collections"&&next!=="collections"&&!window.dispatchEvent(new Event("geme:collection-studio-leave",{cancelable:true}))){
        const url=new URL(window.location.href);url.searchParams.set("view",currentView.current);window.history.pushState({},"",url);return;
      }
      setView(next);setMenuOpen(false);
    };
    window.addEventListener("popstate",onPop);
    return()=>window.removeEventListener("popstate",onPop);
  },[initialPermissions]);
  useEffect(()=>{
    if(!navigationReady)return;
    const url=new URL(window.location.href);
    if((url.searchParams.get("view")||"overview")!==view){
      if(view==="overview")url.searchParams.delete("view");else url.searchParams.set("view",view);
      window.history.pushState({},"",url);
    }
  },[view,navigationReady]);
  const [data,setData]=useState<AdminData>(seed);
  const [blogCategories,setBlogCategories]=useState<string[]>([]);
  const [blogPostDraft,setBlogPostDraft]=useState<Row|null>(null);
  const [apiStatus,setApiStatus]=useState<"connecting"|"connected"|"offline">("connecting");
  const [offlinePosReady,setOfflinePosReady]=useState(false);
  const [offlinePosAuthorized,setOfflinePosAuthorized]=useState(false);
  const [offlineGrant,setOfflineGrant]=useState<OfflinePosGrant>();
  const [offlineSnapshot,setOfflineSnapshot]=useState<Awaited<ReturnType<typeof loadOfflinePosSnapshot>>>();
  const [offlinePosBootstrapped,setOfflinePosBootstrapped]=useState(false);
  const [offlineOrders,setOfflineOrders]=useState<OfflineOrderRecord[]>([]);
  const [offlineStockReserves,setOfflineStockReserves]=useState<Record<string,number>>({});
  const [notifications,setNotifications]=useState<AdminNotification[]>([]);
  const [unreadNotificationCount,setUnreadNotificationCount]=useState(0);
  const [notificationOpen,setNotificationOpen]=useState(false);
  const [notificationLoading,setNotificationLoading]=useState(false);
  const [notificationError,setNotificationError]=useState("");
  const [adminPermissions,setAdminPermissions]=useState<string[]>(initialPermissions??[]);
  const isAdminRole=initialRole==="ADMIN"||initialRole==="SUPER_ADMIN";
  const [adminPermissionsLoaded,setAdminPermissionsLoaded]=useState(initialPermissions!==undefined);
  const [todayEvents,setTodayEvents]=useState<AdminCalendarEvent[]>([]);
  const [todayEventsDate,setTodayEventsDate]=useState("");
  const todayEventsChecked=useRef(false);
  useEffect(()=>{if(!adminPermissionsLoaded)return;if(!canOpenAdminView(adminPermissions,view)){const firstAllowed=menu.find((item)=>canOpenAdminView(adminPermissions,item.key));if(firstAllowed)setView(firstAllowed.key);}},[adminPermissionsLoaded,adminPermissions,view]);
  const [catalogSyncStatus,setCatalogSyncStatus]=useState<MaterialSyncStatus>('connecting');
  const [pos365Status,setPos365Status]=useState<Pos365Status|null>(null);
  const [pos365QueueSummary,setPos365QueueSummary]=useState<Pos365QueueSummary|null>(null);
  const [pos365ImageSyncing,setPos365ImageSyncing]=useState(false);
  const [pos365Checking,setPos365Checking]=useState(false);
  const [pos365StockSyncing,setPos365StockSyncing]=useState(false);
  const [pos365Result,setPos365Result]=useState<Pos365TestResult|null>(null);
  const [search,setSearch]=useState('');
  const [searchTarget,setSearchTarget]=useState<GlobalSearchResult|null>(null);
  const [orderCustomer,setOrderCustomer]=useState<Row|null>(null);
  const [tableSearch,setTableSearch]=useState('');
  const [menuOpen,setMenuOpen]=useState(false);
  const [expandedMenus,setExpandedMenus]=useState<Partial<Record<ViewKey,boolean>>>({});
  const [toast,setToast]=useState('');
  const [uploadProgress,setUploadProgress]=useState<{done:number;total:number}|null>(null);
  const uploadController=useRef<AbortController|null>(null);
  const uploadedMedia=useRef(new Map<string,string>());
  useEffect(()=>()=>{
    uploadController.current?.abort();
    uploadedMedia.current.clear();
  },[view]);
  const [formView,setFormView]=useState<GeneralFormView|null>(null);
  const [editing,setEditing]=useState<Row|null>(null);
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [selectedOrderId,setSelectedOrderId]=useState('');
  const [receiptOrderId,setReceiptOrderId]=useState('');
  const [paymentQrOrderId,setPaymentQrOrderId]=useState<string|null>(null);
  const handleOrderQrChange=useCallback((snapshot:OrderQrSnapshot)=>{
    setData(old=>{
      const order=old.orders.find(row=>row.apiId===snapshot.id);
      if(!order)return old;
      const status=orderStatusUi[snapshot.orderStatus]||snapshot.orderStatus;
      if(order.status===status&&order.paymentStatus===snapshot.paymentStatus&&order.paymentCaptured===snapshot.paymentCaptured&&order.paymentRefunded===snapshot.paymentRefunded&&order.paymentBalance===snapshot.paymentBalance&&order.qrPaymentExpiresAt===snapshot.paymentExpiresAt)return old;
      return {...old,orders:old.orders.map(row=>row===order?{...row,status,paymentStatus:snapshot.paymentStatus,paymentCaptured:snapshot.paymentCaptured,paymentRefunded:snapshot.paymentRefunded,paymentEntries:snapshot.paymentEntries,paymentBalance:snapshot.paymentBalance,qrPaymentExpiresAt:snapshot.paymentExpiresAt}:row)};
    });
  },[]);
  const [selectedOrderRows,setSelectedOrderRows]=useState<string[]>([]);
  const [statusFilter,setStatusFilter]=useState('');
  const [paymentFilter,setPaymentFilter]=useState('');
  const [shippingFilter,setShippingFilter]=useState('');
  const [channelFilter,setChannelFilter]=useState('');
  const [orderDateFrom,setOrderDateFrom]=useState('');
  const [orderDateTo,setOrderDateTo]=useState('');
  const [orderPage,setOrderPage]=useState(1);
  const [orderPageSize,setOrderPageSize]=useState(25);
  const [orderTotal,setOrderTotal]=useState(0);
  const [orderCounters,setOrderCounters]=useState<Record<string,number>>({});
  const [orderLoading,setOrderLoading]=useState(false);
  const [orderError,setOrderError]=useState("");
  const [orderRevision,setOrderRevision]=useState(0);
  const [exportProgress,setExportProgress]=useState<number|null>(null);
  const exportAbort=useRef<AbortController|null>(null);
  const [productCategoryPreset,setProductCategoryPreset]=useState<AdminCategory>();
  const [dashboardReport,setDashboardReport]=useState<DashboardReport|null>(null);
  const [dashboardReportStatus,setDashboardReportStatus]=useState<"loading"|"loaded"|"error">("loading");
  const loadedCollections=useRef(new Set<string>());
  const collectionRequests=useRef(new Map<string,Promise<void>>());
  const productDetailsRequests=useRef(new Map<string,Promise<AdminProduct>>());
  const settingsRequest=useRef<Promise<void>|null>(null);
  const pos365StatusRequest=useRef<Promise<void>|null>(null);
  const dashboardReportLoadedAt=useRef(0);
  const dashboardReportRequest=useRef<Promise<void>|null>(null);
  const posOrderIdempotency=useRef<{payload:string;key:string}|null>(null);
  const offlineSyncInFlight=useRef(false);
  const connectionCheck=useRef<ReturnType<typeof probeAdminConnection>|null>(null);
  const verifyApiConnection=useCallback(async()=>{
    if(!connectionCheck.current)connectionCheck.current=probeAdminConnection(apiBase);
    const pending=connectionCheck.current;
    const result=await pending;
    if(connectionCheck.current===pending)connectionCheck.current=null;
    if(result==='session-expired'){
      window.location.replace(adminPath('/login'));
    }else{
      setApiStatus(result);
    }
    return result;
  },[]);
  useEffect(()=>{
    let active=true;
    if("serviceWorker" in navigator){
      void navigator.serviceWorker.register(adminPath("/sw.js"),{scope:adminPath("/")}).then(()=>{if(active)setOfflinePosReady(true);}).catch(()=>{if(active)setOfflinePosReady(false);});
    }
    void loadOfflinePosGrant().then(async saved=>{
      if(!saved)return;
      if(!initialAdminId||saved.adminId!==initialAdminId||!initialPermissions?.includes("orders.write")){
        await lockOfflinePos();return;
      }
      const grant=saved;
      if(!grant || !active)return;
      setOfflineGrant(grant);
      try {
        const response=await fetch(`${apiBase}/admin/pos/offline-device/verify`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({token:grant.token}),cache:"no-store"});
        if(!response.ok){if(response.status===403){await lockOfflinePos();if(active)setOfflineGrant(undefined);}return;}
      } catch { return; }
      if(active){setOfflineGrant(grant);setOfflinePosAuthorized(true);}
    }).catch(()=>undefined);
    const onStorage=(event:StorageEvent)=>{if(event.key==="geme-pos-lock"){setOfflineGrant(undefined);setOfflinePosAuthorized(false);window.location.replace(adminPath("/login"));}};
    window.addEventListener("storage",onStorage);
    setOfflinePosBootstrapped(true);
    return()=>{active=false;window.removeEventListener("storage",onStorage);};
  },[initialAdminId,initialPermissions]);
  useEffect(()=>{
    let active=true;
    if(apiStatus!=="offline" || !offlineGrant)return;
    void Promise.all([loadOfflinePosSnapshot(offlineGrant),listOfflineOrders()]).then(([snapshot,orders])=>{
      if(!active)return;
      if(!snapshot){setOfflinePosAuthorized(false);return;}
      setOfflineSnapshot(snapshot);
      setOfflinePosAuthorized(true);
      const cachedProducts=snapshot.products as AdminProduct[];
      const pending=orders.filter((order)=>order.status!=="SYNCED"&&order.adminId===offlineGrant.adminId&&order.deviceId===offlineGrant.deviceId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
      setData(old=>{
        const catalog=cachedProducts;
        const offlineRows=pending.map((record)=>{
          const payload=record.payload;
          const items=(Array.isArray(payload.items)?payload.items as Row[]:[]).map((item)=>{
            const product=catalog.find((entry)=>entry.apiId===String(item.productId||"")||entry.id===String(item.sku||""));
            const variant=product?.priceVariants?.find((entry)=>entry.id===String(item.variantId||""));
            const sphere=product?.sphereItems?.find((entry)=>entry.id===String(item.sphereItemId||""));
            const unitPrice=Number(sphere?.price||variant?.price||product?.price)||0;
            const quantity=Number(item.quantity)||1;
            return {productName:product?.name||String(item.sku||"Sản phẩm"),productSku:variant?.sku||product?.id||String(item.sku||""),quality:variant?.quality||product?.sphereQuality||null,quantity,quantityKg:sphere?.weightKg??item.quantityKg??null,unitPrice,lineTotal:unitPrice*quantity,product:{weightGrams:product?.weightGrams}};
          });
          const total=Number(payload.expectedTotalAmount)||items.reduce((sum,item)=>sum+item.lineTotal,0);
          const localCode=`OFF-${record.id.replace(/-/g,"").toUpperCase()}`;
          const local=fromApiOrder({id:localCode,code:localCode,salesChannel:"STORE",status:payload.paid===true?"DELIVERED":"PENDING_PAYMENT",customerName:payload.customerName||"Khách lẻ",customerPhone:payload.phone||null,shippingMethod:"Bán trực tiếp tại cửa hàng",placedAt:record.createdAt,totalAmount:total,subtotal:total,discountAmount:0,shippingFee:0,payments:[{method:payload.paymentMethod||"COD",status:payload.paid===true?"PAID":"PENDING",amount:total}],items});
          const {apiId:_apiId,...row}=local;
          return {...row,offlineLocalId:record.id,offline:true};
        });
        return {...old,products:cachedProducts,orders:offlineRows as unknown as Order[]};
      });
      setOfflineOrders(pending);
      setOfflineStockReserves(snapshot.reserves);
    }).catch(()=>undefined);
    return()=>{active=false;};
  },[apiStatus,offlineGrant]);
  useEffect(()=>{
    if(apiStatus!=="connected"||adminPermissionsLoaded)return;
    let active=true;
    void fetch(`${apiBase}/admin/auth/me`,{cache:"no-store"}).then(async(response)=>response.ok?response.json():null).then((identity)=>{if(active&&Array.isArray(identity?.permissions)){setAdminPermissions(identity.permissions);setAdminPermissionsLoaded(true);}}).catch(()=>undefined);
    return()=>{active=false;};
  },[apiStatus,adminPermissionsLoaded]);
  useEffect(()=>{
    let alive=true;
    const get=async(path:string)=>{const response=await fetch(`${apiBase}/${path}`,{cache:'no-store'});if(!response.ok)throw new Error(`GET ${path} failed (${response.status})`);return response.json();};
    // The shell can mount before the admin session is ready. Public taxonomy
    // provides the active tree immediately; refresh the full tree after auth.
    void get('categories/public').then((categories)=>{
      if(!alive)return;
      if(loadedCollections.current.has('categories:admin'))return;
      loadedCollections.current.add('categories');
      setData(old=>({...old,categories:(categories as Row[]).map(fromApiCategory)}));
      setApiStatus('connected');setCatalogSyncStatus('connected');
    }).catch(()=>{if(alive)void verifyApiConnection();});
    void get('sphere-stones').then((groups)=>{
      if(!alive)return;
      setData(old=>({...old,sphereStoneGroups:Array.isArray(groups)?(groups as Row[]).map(fromApiSphereStoneGroup):[]}));
    }).catch(()=>{ /* The materials workspace stays usable for other scopes if this optional taxonomy endpoint is unavailable. */ });
    const events=new EventSource(`${apiBase}/materials/events`);
    events.onmessage=(event)=>{try{const records=JSON.parse(event.data) as Row[];if(alive){loadedCollections.current.add('materials');setData(old=>({...old,materials:records.map(fromApiMaterial)}));setCatalogSyncStatus('connected');}}catch{ /* ignore malformed server events */ }};
    return()=>{alive=false;events.close();};
  },[verifyApiConnection]);
  useEffect(()=>{
    if(!adminPermissionsLoaded||apiStatus!=="connected")return;
    let alive=true;
    void fetch(`${apiBase}/categories`,{cache:"no-store",credentials:"include"}).then(async response=>{
      if(!response.ok)return;
      const categories=await response.json() as Row[];
      if(!alive||!Array.isArray(categories))return;
      loadedCollections.current.add("categories:admin");
      loadedCollections.current.add("categories");
      setData(old=>({...old,categories:categories.map(fromApiCategory)}));
    }).catch(()=>undefined);
    return()=>{alive=false;};
  },[adminPermissionsLoaded,apiStatus]);
  useEffect(()=>{
    if(apiStatus!=="offline")return;
    let alive=true;
    let timer=0;
    let delay=1_000;
    let inFlight=false;
    const reconnect=async()=>{
      if(!alive||inFlight)return;
      inFlight=true;
      try{
        const response=await fetch(`${apiBase}/categories`,{cache:"no-store"});
        if(!response.ok)throw new Error(`GET categories failed (${response.status})`);
        const categories=await response.json() as Row[];
        if(!alive)return;
        loadedCollections.current.add("categories");
        setData(old=>({...old,categories:categories.map(fromApiCategory)}));
        setApiStatus("connected");
        setCatalogSyncStatus("connected");
      }catch{
        if(!alive)return;
        const connection=await verifyApiConnection();
        if(connection==='offline'&&alive){timer=window.setTimeout(()=>void reconnect(),delay);delay=Math.min(delay*2,30_000);}
      }finally{inFlight=false;}
    };
    const onOnline=()=>{window.clearTimeout(timer);delay=1_000;void reconnect();};
    timer=window.setTimeout(()=>void reconnect(),delay);
    window.addEventListener("online",onOnline);
    return()=>{alive=false;window.clearTimeout(timer);window.removeEventListener("online",onOnline);};
  },[apiStatus,verifyApiConnection]);
  useEffect(()=>{if(!toast)return;const timer=window.setTimeout(()=>setToast(''),2600);return()=>window.clearTimeout(timer);},[toast]);
  useEffect(()=>{if(!selectedOrderId||view!=='orders'||window.innerWidth>1080)return;document.querySelector('.order-drawer')?.scrollIntoView({behavior:'smooth',block:'start'});},[selectedOrderId,view]);
  // Product search/filtering lives inside ProductsWorkspace. Re-scanning the
  // full catalog here on every shell update duplicated work across thousands
  // of records without affecting the product table.
  const rows=useMemo<Row[]>(()=>(['orders','categories','customers','promotions','posts'].includes(view)?data[view as keyof AdminData] as Row[]:[]),[data,view]);
  const filteredRows=useMemo(()=>rows.filter(row=>Object.values(row).some(value=>String(value).toLocaleLowerCase('vi').includes(tableSearch.toLocaleLowerCase('vi'))||String(value).toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')))),[rows,tableSearch,search]);
  const orderRows=data.orders;
  const selectedOrder=data.orders.find(order=>order.id===selectedOrderId);
  const selectedReceiptOrder=data.orders.find(order=>order.id===receiptOrderId);
  const notify=(text:string)=>setToast(text);
  const testPos365Connection=async()=>{
    if(pos365Checking)return;
    setPos365Checking(true);setPos365Result(null);
    try{
      const result=await apiRequest('integrations/pos365/test-connection','POST') as Pos365TestResult;
      setPos365Result(result);
      if(!result.ok)throw new Error(result.message||'POS365 API trả về lỗi.');
    }catch(error){
      setPos365Result({ok:false,code:'API_ERROR',message:error instanceof Error?error.message:'Không kiểm tra được kết nối POS365.'});
    }finally{setPos365Checking(false);}
  };
  const apiRequest=useCallback(async(path:string,method='GET',body?:unknown,extraHeaders?:Record<string,string>,signal?:AbortSignal)=>{
    const normalizedMethod=method.toUpperCase();
    const endpoint=`${apiBase}/${path}`;
    const headers={...(body===undefined?{}:{'Content-Type':'application/json'}),...(extraHeaders||{})};
    let response:Response|undefined;
    for(let attempt=0;attempt<2;attempt++){
      try{
        response=await fetch(endpoint,{method:normalizedMethod,headers:Object.keys(headers).length?headers:undefined,body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",signal});
      }catch{
        if(signal?.aborted)throw new DOMException("Đã hủy tải tệp.","AbortError");
        if(normalizedMethod==='GET'&&attempt===0){await new Promise(resolve=>window.setTimeout(resolve,300));continue;}
        void verifyApiConnection();
        throw new Error('Mất kết nối tạm thời tới API GEME. Admin sẽ tự kết nối lại; vui lòng thử lại thao tác.');
      }
      if(normalizedMethod==='GET'&&attempt===0&&[502,503,504].includes(response.status)){await new Promise(resolve=>window.setTimeout(resolve,300));continue;}
      break;
    }
    if(!response)throw new Error('Không nhận được phản hồi từ API GEME.');
    if(!response.ok){
      if([401,502,503,504].includes(response.status))void verifyApiConnection();
      let message=`API trả về lỗi ${response.status}.`;
      let failureDetails:Record<string,unknown>={};
      try{const raw=await response.text();if(raw){try{const payload=JSON.parse(raw);const nested=payload?.message&&typeof payload.message==='object'?payload.message:payload;failureDetails=nested&&typeof nested==='object'?nested:{};const candidate=nested?.message??payload?.message;message=Array.isArray(candidate)?candidate.join(' '):typeof candidate==='string'?candidate:JSON.stringify(nested||payload);}catch{message=raw;}}}catch{}
      const failure=Object.assign(new Error(message),{httpStatus:response.status,code:failureDetails.code,providerStatus:failureDetails.providerStatus,providerMessage:failureDetails.message,details:failureDetails});
      throw failure;
    }
    return normalizedMethod==='DELETE'?null:response.json();
  },[verifyApiConnection]);
  useEffect(()=>{setOrderPage(1);setSelectedOrderRows([]);},[search,statusFilter,paymentFilter,shippingFilter,channelFilter,orderDateFrom,orderDateTo,orderPageSize]);
  useEffect(()=>{
    if(view!=="orders"||apiStatus!=="connected"||!adminPermissionsLoaded||!adminPermissions.includes("orders.read"))return;
    const controller=new AbortController();
    setOrderLoading(true);setOrderError("");
    const timer=window.setTimeout(()=>{
      const query=adminOrderQuery({search,status:statusFilter,payment:paymentFilter,shipping:shippingFilter,channel:channelFilter,dateFrom:orderDateFrom,dateTo:orderDateTo},orderPage,orderPageSize);
      void fetch(`${apiBase}/admin/orders/page?${query}`,{cache:"no-store",signal:controller.signal}).then(async response=>{
        if(!response.ok)throw new Error(`Không tải được đơn hàng (${response.status}).`);
        const result=await response.json() as {items:Row[];total:number;counters:Array<{status:string;_count:{_all:number}}>};
        if(!Array.isArray(result.items))throw new Error("Dữ liệu đơn hàng không hợp lệ.");
        if(controller.signal.aborted)return;
        setData(old=>({...old,orders:result.items.map(fromApiOrder)}));
        setOrderTotal(result.total);
        setOrderCounters(Object.fromEntries((result.counters||[]).map(row=>[row.status,row._count._all])));
        if(orderPage>1&&!result.items.length&&result.total>0)setOrderPage(Math.ceil(result.total/orderPageSize));
      }).catch(error=>{if(!controller.signal.aborted)setOrderError(error instanceof Error?error.message:"Không tải được đơn hàng.");})
        .finally(()=>{if(!controller.signal.aborted)setOrderLoading(false);});
    },300);
    return()=>{window.clearTimeout(timer);controller.abort();};
  },[view,apiStatus,adminPermissionsLoaded,adminPermissions,search,statusFilter,paymentFilter,shippingFilter,channelFilter,orderDateFrom,orderDateTo,orderPage,orderPageSize,orderRevision]);
  const selectedOrderApiId=selectedOrder?.apiId;
  useEffect(()=>{
    if(view!=="orders"||apiStatus!=="connected"||!selectedOrderApiId)return;
    let active=true;
    void apiRequest(`admin/orders/${encodeURIComponent(selectedOrderApiId)}`).then((row:Row)=>{
      if(!active)return;
      const mapped=fromApiOrder(row);
      setData(old=>({...old,orders:old.orders.map(order=>order.apiId===mapped.apiId?preserveOrderImages(mapped,order):order)}));
    }).catch(error=>{if(active)notify(error instanceof Error?error.message:"Không tải được chi tiết đơn.");});
    return()=>{active=false;};
  },[view,apiStatus,selectedOrderApiId,apiRequest]);
  const syncOfflineOrders=useCallback(async()=>{
    if(apiStatus!=="connected"||offlineSyncInFlight.current||!offlineGrant||offlineGrant.adminId!==initialAdminId||!initialPermissions?.includes("orders.write")||!navigator.locks)return;
    offlineSyncInFlight.current=true;
    try{
    await navigator.locks.request(`geme-pos-sync:${offlineGrant.adminId}:${offlineGrant.deviceId}`,async()=>{
    const verified=await apiRequest("admin/pos/offline-device/verify","POST",{token:offlineGrant.token});
    if(!verified?.authorized)return;
    const queued=(await listOfflineOrders()).filter((order)=>(order.status==="QUEUED"||order.status==="SYNCING")&&order.adminId===offlineGrant.adminId&&order.deviceId===offlineGrant.deviceId).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    for(const record of queued){
      await updateOfflineOrder(record.id,{status:"SYNCING",error:undefined}).catch(()=>undefined);
      setOfflineOrders((current)=>current.map((item)=>item.id===record.id?{...item,status:"SYNCING",error:undefined}:item));
      try{
        const saved=await apiRequest("admin/orders","POST",{...record.payload,offlineGrant:offlineGrant.token},{"Idempotency-Key":record.idempotencyKey}) as Row;
        await updateOfflineOrder(record.id,{status:"SYNCED",serverOrder:saved,error:undefined});
        const mapped=fromApiOrder(saved);
        setOfflineOrders((current)=>current.filter((item)=>item.id!==record.id));
        setData((current)=>({...current,orders:[mapped,...current.orders.filter((row)=>row.apiId!==mapped.apiId&&row.id!==record.id)]}));
        loadedCollections.current.delete("products");
        loadedCollections.current.delete("orders");
        if(record.payload.qrPayment===true&&record.payload.paymentMethod==="BANK_TRANSFER")setPaymentQrOrderId(String(saved.id));
        notify(`Đã đồng bộ đơn offline ${record.id} thành ${mapped.id}.`);
      }catch(error){
        const message=error instanceof Error?error.message:"Không đồng bộ được đơn offline.";
        const transient=!navigator.onLine||/Mất kết nối|Không nhận được phản hồi|Failed to fetch/i.test(message);
        const status=transient?"QUEUED":"REVIEW";
        await updateOfflineOrder(record.id,{status,error:message}).catch(()=>undefined);
        setOfflineOrders((current)=>current.map((item)=>item.id===record.id?{...item,status,error:message}:item));
        if(transient){void verifyApiConnection();break;}
      }
    }});
    }catch(error){
      if((error as {httpStatus?:number})?.httpStatus===403){await lockOfflinePos().catch(()=>undefined);setOfflineGrant(undefined);setOfflinePosAuthorized(false);notify("Quyền POS đã bị thu hồi. Đơn chờ vẫn được giữ để kiểm tra.");}
    }finally{offlineSyncInFlight.current=false;}
  },[apiRequest,apiStatus,offlineGrant,initialAdminId,initialPermissions,verifyApiConnection]);
  useEffect(()=>{if(apiStatus==="connected")void syncOfflineOrders();},[apiStatus,syncOfflineOrders]);
  const claimOfflinePosDevice=useCallback(async()=>{
    try{
      if(!initialAdminId||!initialPermissions?.includes("orders.write"))return;
      const deviceId=await getOfflinePosDeviceId();
      const result=await apiRequest("admin/pos/offline-device","POST",{deviceId}) as {grant:OfflinePosGrant};
      await saveOfflinePosGrant(result.grant);
      setOfflineGrant(result.grant);
      setOfflinePosAuthorized(true);
    }catch(error){
      setOfflinePosAuthorized(false);
      if(error instanceof Error&&!/Mất kết nối|Không nhận được phản hồi|Failed to fetch/i.test(error.message))notify(error.message);
    }
  },[apiRequest,initialAdminId,initialPermissions]);
  useEffect(()=>{
    if(!offlineGrant)return;
    void navigator.serviceWorker?.ready.then(registration=>registration.active?.postMessage({type:"GEME_PREPARE_POS"})).catch(()=>undefined);
    const timer=window.setTimeout(()=>{setOfflinePosAuthorized(false);setOfflineGrant(undefined);void lockOfflinePos();},Math.max(0,offlineGrant.expiresAt-Date.now()));
    return()=>window.clearTimeout(timer);
  },[offlineGrant]);
  useEffect(()=>{
    if(view!=="orderCreate"||apiStatus!=="connected"||!offlineGrant||offlineGrant.adminId!==initialAdminId)return;
    let active=true;
    void (async()=>{
      await apiRequest("admin/pos/offline-device/verify","POST",{token:offlineGrant.token});
      const products:AdminProduct[]=[];
      const seen=new Set<string>();
      for(let offset=0;offset<=1_000_000;offset+=1000){
        const page=await apiRequest(`admin/products?all=true&view=admin-summary&limit=1000&offset=${offset}`) as Row[];
        if(!active)return;
        if(!Array.isArray(page))throw new Error("Danh mục POS không hợp lệ.");
        for(const row of page){const id=String(row.id);if(seen.has(id))throw new Error("Danh mục POS bị trùng trang.");seen.add(id);products.push(fromApiProduct(row));}
        if(page.length<1000){
          const [reserveData,settings]=await Promise.all([apiRequest("admin/pos/offline-stock-reserves"),apiRequest("settings/public")]);
          if(!active)return;
          const reserves=Object.fromEntries(Object.entries(reserveData?.reserves||{}).map(([k,v])=>[k,Number(v)||0]));
          const bankQr=settings?.bankQr||{};
          await saveOfflinePosSnapshot(offlineGrant,products,reserves,bankQr);
          setOfflineStockReserves(reserves);
          return;
        }
      }
      throw new Error("Danh mục POS vượt giới hạn tải.");
    })().catch(error=>{if(active&&(error as {httpStatus?:number})?.httpStatus===403){void lockOfflinePos();setOfflineGrant(undefined);setOfflinePosAuthorized(false);}});
    return()=>{active=false;};
  },[view,apiStatus,offlineGrant,initialAdminId,apiRequest]);
  useEffect(()=>{
    if(view!=="orderCreate"||apiStatus!=="connected")return;
    let alive=true;
    void apiRequest("admin/pos/offline-stock-reserves").then(async(payload)=>{
      const reserves=(payload as Row)?.reserves;
      if(!alive||!reserves||typeof reserves!=="object")return;
      const normalized=Object.fromEntries(Object.entries(reserves).map(([sku,value])=>[sku,Number(value)||0]));
      setOfflineStockReserves(normalized);
      // The complete POS snapshot is refreshed separately.
    }).catch(()=>undefined);
    return()=>{alive=false;};
  },[view,apiStatus,apiRequest]);
  const persistOfflineStockReserves=async(reserves:Record<string,number>)=>{
    const saved=await apiRequest("admin/pos/offline-stock-reserves","PUT",{reserves}) as Row;
    const normalized=Object.fromEntries(Object.entries((saved.reserves||{}) as Record<string,unknown>).map(([sku,value])=>[sku,Number(value)||0]));
    setOfflineStockReserves(normalized);
    if(offlineGrant){const snapshot=await loadOfflinePosSnapshot(offlineGrant);if(snapshot)await saveOfflinePosSnapshot(offlineGrant,snapshot.products,normalized,snapshot.bankQr);}
  };
  useEffect(()=>{
    if(!initialAdminId||apiStatus!=="connected"||!adminPermissionsLoaded||!adminPermissions.includes("calendar.read")||todayEventsChecked.current)return;
    const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    const storageKey=`geme-admin-calendar-reminder:v2:${initialAdminId}:${date}`;
    try{if(window.localStorage.getItem(storageKey)){todayEventsChecked.current=true;return;}}catch{}
    let alive=true;
    void apiRequest("admin/calendar/today").then((payload)=>{
      if(!alive)return;
      todayEventsChecked.current=true;
      try{window.localStorage.setItem(storageKey,"1");}catch{}
      const result=payload as Row;
      const events=Array.isArray(result?.events)?result.events as AdminCalendarEvent[]:[];
      setTodayEventsDate(String(result?.date||date));
      if(events.length)setTodayEvents(events);
    }).catch(()=>{if(alive)todayEventsChecked.current=false;});
    return()=>{alive=false;};
  },[initialAdminId,apiStatus,adminPermissionsLoaded,adminPermissions,apiRequest]);
  const checkDueEvents=useCallback(async()=>{
      try{
        const payload=await apiRequest("admin/calendar/due") as Row;
        const events=Array.isArray(payload?.events)?payload.events as AdminCalendarEvent[]:[];
        const date=String(payload?.date||new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()));
        const due=events.filter(event=>{
          const key=`geme-admin-calendar-time:${initialAdminId}:${event.id}:${date}`;
          try{if(window.localStorage.getItem(key))return false;window.localStorage.setItem(key,"1");}catch{}
          return true;
        });
        if(due.length){setTodayEventsDate(date);setTodayEvents(current=>[...current,...due.filter(event=>!current.some(existing=>existing.id===event.id))]);}
      }catch(error){throw error;}
  },[initialAdminId,apiRequest]);
  useVisiblePoll(Boolean(initialAdminId)&&apiStatus==="connected"&&adminPermissionsLoaded&&adminPermissions.includes("calendar.read"),15000,checkDueEvents);
  const refreshNotifications=useCallback(async()=>{
    try{
      const result=await apiRequest('notifications?limit=30') as AdminNotificationResponse;
      setNotifications(Array.isArray(result.items)?result.items:[]);
      setUnreadNotificationCount(Number(result.unreadCount)||0);
      setNotificationError('');
    }catch(error){
      setNotificationError(error instanceof Error?error.message:'Không tải được thông báo.');
    }
  },[apiRequest]);
  useVisiblePoll(apiStatus==="connected"&&adminPermissionsLoaded&&adminPermissions.includes("dashboard.read"),15000,refreshNotifications);
  const handleNotificationClick=async(item:AdminNotification)=>{
    if(!item.readAt){
      try{
        await apiRequest(`notifications/${encodeURIComponent(item.id)}/read`,'PATCH',{});
        setNotifications(current=>current.map(row=>row.id===item.id?{...row,readAt:new Date().toISOString()}:row));
        setUnreadNotificationCount(count=>Math.max(0,count-1));
      }catch(error){notify(error instanceof Error?error.message:'Không thể cập nhật trạng thái thông báo.');}
    }
    setNotificationOpen(false);
    if(item.entityType==='ORDER')go('orders');
    else if(item.entityType==='CUSTOMER')go('customers');
    else if(item.entityType==='CALENDAR_EVENT')go('calendar');
  };
  const markAllNotificationsRead=async()=>{
    if(!unreadNotificationCount)return;
    setNotificationLoading(true);
    try{
      await apiRequest('notifications/read-all','PATCH',{});
      await refreshNotifications();
    }catch(error){notify(error instanceof Error?error.message:'Không thể đánh dấu thông báo đã đọc.');}
    finally{setNotificationLoading(false);}
  };
  const loadCollection=(cacheKey:string,destination:keyof AdminData,path:string,mapper:(record:Row)=>any,force=false)=>{
    if(!force&&(loadedCollections.current.has(cacheKey)||(cacheKey.startsWith('dashboard:')&&loadedCollections.current.has(destination))))return Promise.resolve();
    const existing=collectionRequests.current.get(cacheKey);
    if(existing)return existing;
    const fetchRecords=async():Promise<Row[]>=>{
      if(destination!=='products'||!path.includes('all=true')||/[?&]limit=/.test(path))
        return await apiRequest(path) as Row[];
      const pageSize=1000;
      const records:Row[]=[];
      const seen=new Set<string>();
      for(let offset=0;offset<=1_000_000;offset+=pageSize){
        const page=await apiRequest(`${path}${path.includes('?')?'&':'?'}limit=${pageSize}&offset=${offset}`) as Row[];
        if(!Array.isArray(page))throw new Error('Dữ liệu danh sách sản phẩm không hợp lệ.');
        for(const item of page){const id=String(item.id);if(!seen.has(id)){seen.add(id);records.push(item);}}
        if(page.length<pageSize)return records;
      }
      throw new Error('Danh sách sản phẩm vượt giới hạn tải.');
    };
    const request=fetchRecords().then(records=>{
      if(!Array.isArray(records))throw new Error(`GET ${path} returned invalid data`);
      loadedCollections.current.add(cacheKey);
      const visibleRecords=destination==='products'?records.filter(record=>record.status!=="ARCHIVED"):records;
      const mapped=visibleRecords.map(mapper);
      if(destination==='orders'&&currentView.current==='orders')return;
      setData(old=>({...old,[destination]:mapped}));
    }).finally(()=>collectionRequests.current.delete(cacheKey));
    collectionRequests.current.set(cacheKey,request);
    return request;
  };
  const loadAdminSettings=()=>{
    if(loadedCollections.current.has('settings'))return Promise.resolve();
    if(settingsRequest.current)return settingsRequest.current;
    const request=(apiRequest('settings') as Promise<Row>).then(settings=>{
      loadedCollections.current.add('settings');

      setBlogCategories(Array.isArray(settings.blogCategories)?settings.blogCategories.filter((item:unknown)=>typeof item==='string'):[]);
    }).finally(()=>{settingsRequest.current=null;});
    settingsRequest.current=request;
    return request;
  };
  useEffect(()=>{
    if(apiStatus!=='connected')return;
    const quietLoad=(key:string,destination:keyof AdminData,path:string,mapper:(record:Row)=>any)=>{
      void loadCollection(key,destination,path,mapper).catch(error=>notify(error instanceof Error?error.message:'Không thể tải dữ liệu quản trị.'));
    };
    if(view==='overview'){
      quietLoad('dashboard:products','products','admin/products?all=true&limit=100&view=storefront-list',fromApiProduct);
      quietLoad('dashboard:orders','orders','orders?limit=5&view=admin-summary',fromApiOrder);
      quietLoad('dashboard:promotions','promotions','promotions?limit=5&view=admin-summary',fromApiPromotion);
      quietLoad('dashboard:posts','posts','admin/blog?all=true&limit=5&view=admin-summary',fromApiPost);
    }else if(view==='products'||view==='accessories'){ /* The workspace loads its own filtered page. */ }
    else if(view==='pricing')quietLoad('products','products','admin/products?all=true&view=admin-summary',fromApiProduct);
    // Product creation has a dedicated inventory request and loads the selected
    // product detail on demand. Keep this fallback list lightweight instead of
    // downloading every gallery and media object just to populate the page.
    else if(view==='productCreate'){ /* Inventory picker loads scoped pages. */ }
    else if(view==='shipping')quietLoad('orders','orders','orders',fromApiOrder);
    else if(view==='orderCreate'){
      quietLoad('products','products','admin/products?all=true&view=admin-summary',fromApiProduct);
      quietLoad('customers','customers','customers',fromApiCustomer);
    }else if(view==='customers'){ /* Customer workspace loads its own paginated projection. */ }
    else if(view==='promotions'){ /* Workspace loads its own paginated list. */ }
    else if(view==='promotionCreate'){
      quietLoad('products','products','admin/products?all=true&view=admin-summary',fromApiProduct);
      /* Promotion codes are validated by the server on save. */
    }else if(view==='posts')quietLoad('posts','posts','admin/blog?all=true',fromApiPost);
    if(view==='settings'||view==='posts'||view==='blogEditor')void loadAdminSettings().catch(()=>notify('Không đọc được cài đặt cửa hàng.'));
    if(view==='settings'&&!loadedCollections.current.has('pos365-status')&&!pos365StatusRequest.current){
      const request=Promise.all([
        apiRequest('integrations/pos365/sync-summary') as Promise<Pos365QueueSummary>,
        apiRequest('integrations/pos365/status') as Promise<Pos365Status>
      ]).then(([summary,status])=>{loadedCollections.current.add('pos365-status');setPos365QueueSummary(summary);setPos365Status(status);}).catch(()=>{setPos365QueueSummary(null);setPos365Status(null);}).finally(()=>{pos365StatusRequest.current=null;});
      pos365StatusRequest.current=request;
    }
  },[view,apiStatus]);
  useEffect(()=>{
    if(!searchTarget||apiStatus!=="connected"||searchTarget.type==="product")return;
    const target=searchTarget;
    let alive=true;
    const collection=target.type==="order"?"orders":"customers";
    void (async()=>{
      await collectionRequests.current.get(collection)?.catch(()=>undefined);
      const path=target.type==="order"?"orders?code="+encodeURIComponent(target.key):"customers?id="+encodeURIComponent(target.id);
      const records=await apiRequest(path) as Row[];
      if(!alive||!Array.isArray(records))return;
      if(target.type==="order"){
        const mapped=records.map(fromApiOrder);
        setData(old=>({...old,orders:[...mapped.filter(row=>!old.orders.some(item=>item.id===row.id)),...old.orders]}));
      }else{
        const mapped=records.map(fromApiCustomer);
        setData(old=>({...old,customers:[...mapped.filter(row=>!old.customers.some(item=>item.id===row.id)),...old.customers]}));
      }
    })().catch(()=>{if(alive)notify("Không tải được chi tiết kết quả tìm kiếm.");});
    return()=>{alive=false;};
  },[searchTarget,apiStatus,apiRequest,notify]);
  const refreshPos365Summary=useCallback(async()=>{
    const summary=await apiRequest("integrations/pos365/sync-summary");
    setPos365QueueSummary(summary as Pos365QueueSummary);
  },[apiRequest]);
  useVisiblePoll(view==="settings"&&apiStatus==="connected"&&adminPermissionsLoaded&&adminPermissions.includes("settings.manage"),15000,refreshPos365Summary);
  useEffect(()=>{
    if(!["overview","reports","revenue"].includes(view)||apiStatus!=="connected")return;
    if(dashboardReportLoadedAt.current&&Date.now()-dashboardReportLoadedAt.current<30_000){setDashboardReportStatus("loaded");return;}
    setDashboardReportStatus("loading");
    if(!dashboardReportRequest.current){
      const request=(apiRequest('reports/overview') as Promise<DashboardReport>).then((report)=>{dashboardReportLoadedAt.current=Date.now();setDashboardReport(report);setDashboardReportStatus("loaded");}).catch(()=>{setDashboardReportStatus("error");}).finally(()=>{dashboardReportRequest.current=null;});
      dashboardReportRequest.current=request;
    }
  },[view,apiStatus,apiRequest]);
  useEffect(()=>{
    let alive=true;
    let refreshTimer:number|undefined;
    const dirtyIds=new Set<string>();
    let invalidateAll=false;
    const events=new EventSource(`${apiBase}/products/events`);
    events.onmessage=(event)=>{
      let change:Row;
      try{change=JSON.parse(event.data) as Row;}catch{return;}
      if(change.entity!=="product")return;
      window.dispatchEvent(new CustomEvent("geme:admin-product-changed",{detail:change.id?String(change.id):undefined}));
      if(currentView.current==="products"||currentView.current==="accessories"){
        if(change.id)setData(old=>({...old,products:old.products.filter(item=>item.apiId!==String(change.id))}));
        return;
      }
      if(change.id)dirtyIds.add(String(change.id));else invalidateAll=true;
      const fullWasLoaded=loadedCollections.current.has('products');
      const productListWasLoaded=loadedCollections.current.has('product-list');
      const previewWasLoaded=loadedCollections.current.has('dashboard:products');
      if(refreshTimer)window.clearTimeout(refreshTimer);
      refreshTimer=window.setTimeout(()=>{
        if(!alive)return;
        const batchNeedsReload=invalidateAll||dirtyIds.size>1;
        dirtyIds.clear();invalidateAll=false;
        const active=currentView.current;
        const needsFullProducts=['products','productCreate','pricing','orderCreate','promotionCreate'].includes(active);
        const needsPreview=active==='overview';
        const useLeanProductList=active==='products'&&!fullWasLoaded&&productListWasLoaded;
        const key=useLeanProductList?'product-list':needsFullProducts?'products':'dashboard:products';
        const route=useLeanProductList?'admin/products?all=true&view=admin-list':needsFullProducts?'admin/products?all=true&view=admin-summary':'admin/products?all=true&limit=100&view=storefront-list';
        const hasCurrentList=needsFullProducts?(fullWasLoaded||useLeanProductList):previewWasLoaded;
        if(batchNeedsReload){
          loadedCollections.current.delete('products');
          loadedCollections.current.delete('product-list');
          loadedCollections.current.delete('dashboard:products');
          if(needsFullProducts||needsPreview)void loadCollection(key,'products',route,fromApiProduct,true).catch(()=>{});
          return;
        }
        if(change.id&&hasCurrentList&&(needsFullProducts||needsPreview)){
          void fetch(`${apiBase}/products/${encodeURIComponent(String(change.id))}`,{cache:'no-store'}).then(async response=>{
            if(response.status===404)return null;
            if(!response.ok)throw new Error(`GET products/${change.id} failed (${response.status})`);
            return response.json() as Promise<Row>;
          }).then(record=>{
            if(!alive)return;
            if(!record||record.status==='ARCHIVED'){
              setData(old=>({...old,products:old.products.filter(item=>item.apiId!==String(change.id))}));
            }else{
              const mapped=fromApiProduct(record);
              setData(old=>{
                const exists=old.products.some(item=>item.apiId===mapped.apiId);
                const products=exists?old.products.map(item=>item.apiId===mapped.apiId?mapped:item):change.action==='created'?[mapped,...old.products].slice(0,needsPreview?5:undefined):old.products;
                return {...old,products};
              });
            }
            loadedCollections.current.add(key);
            loadedCollections.current.delete(needsFullProducts?'dashboard:products':'products');
          }).catch(()=>{
            loadedCollections.current.delete(key);
            if(needsFullProducts||needsPreview)void loadCollection(key,'products',route,fromApiProduct,true).catch(()=>{});
          });
          return;
        }
        loadedCollections.current.delete('products');
        loadedCollections.current.delete('dashboard:products');
        if(needsFullProducts||needsPreview)void loadCollection(key,'products',route,fromApiProduct,true).catch(()=>{});
      },120);
    };
    return()=>{alive=false;events.close();if(refreshTimer)window.clearTimeout(refreshTimer);};
  },[]);
  const openBlogEditor=(post?:Row)=>{if(!adminPermissionsLoaded||!canOpenAdminView(adminPermissions,'blogEditor')){notify(adminPermissionsLoaded?'Tài khoản chưa được cấp quyền mở trang này.':'Đang kiểm tra quyền truy cập…');return;}setBlogPostDraft(post?{...post}:null);setView('blogEditor');setMenuOpen(false);window.scrollTo({top:0,behavior:'smooth'});};
  const saveBlogCategory=async(name:string)=>{const normalized=name.trim();const existing=blogCategories.find((category)=>category.toLocaleLowerCase('vi')===normalized.toLocaleLowerCase('vi'));if(existing)return blogCategories;const next=[...blogCategories,normalized];await apiRequest('settings','PATCH',{blogCategories:next});setBlogCategories(next);return next;};
  const saveBlogPost=async(post:Row)=>{const id=post.apiId?encodeURIComponent(String(post.apiId)):'';const saved=await apiRequest(`blog${id?`/${id}`:''}`,id?'PATCH':'POST',toApiPost(post)) as Row;const mapped=fromApiPost(saved);setData(old=>({...old,posts:id?old.posts.map(item=>item.apiId===mapped.apiId?mapped:item):[mapped,...old.posts]}));setView('posts');setBlogPostDraft(null);setMenuOpen(false);window.scrollTo({top:0,behavior:'smooth'});notify(mapped.status==='Đã xuất bản'?'Bài viết đã xuất bản và lưu vào database.':'Bản nháp đã lưu vào database.');};
  const persistCollection=async(kind:'categories'|'promotions'|'posts',current:Row[],next:Row[])=>{
    const route=kind==='posts'?'blog':kind;
    const normalize=(rows:Row[])=>kind==='categories'?rows.map(fromApiCategory):kind==='promotions'?rows.map(fromApiPromotion):rows.map(fromApiPost);
    const encode=(row:Row)=>kind==='categories'?toApiCategory(row as AdminCategory):kind==='promotions'?toApiPromotion(row):toApiPost(row);
    const keyOf=(row:Row)=>String(row.apiId||row.id||row.code||row.slug||row.name);
    const oldById=new Map(current.filter(row=>row.apiId||row.id).map(row=>[keyOf(row),row]));
    const nextIds=new Set(next.filter(row=>row.apiId||row.id).map(keyOf));
    for(const old of current){if((old.apiId||old.id)&&!nextIds.has(keyOf(old))){if(kind!=='categories')await apiRequest(`${route}/${encodeURIComponent(String(old.apiId||old.id))}`,'DELETE');}}
    for(const row of next){
      const old=row.apiId||row.id?oldById.get(keyOf(row)):undefined;
      if(!old){const saved=await apiRequest(route,'POST',encode(row));if(kind==='categories')row.apiId=String(saved.id);}
      else {const before=JSON.stringify(encode(old));const after=JSON.stringify(encode(row));if(before!==after)await apiRequest(`${route}/${encodeURIComponent(String(old.apiId||old.id))}`,'PATCH',encode(row));}
    }
    const remote=await apiRequest(kind==='categories'?route:kind==='promotions'?route:'admin/blog?all=true') as Row[];
    const mapped=normalize(remote);
    setData(old=>({...old,[kind]:mapped}));
    return mapped;
  };
  const persistProduct=async(product:Product,publish?:boolean)=>{
    if(product.apiId&&!product.detailsLoaded){
      const missing=product.detailsMissing?.length?product.detailsMissing.join(', '):'hồ sơ chi tiết từ máy chủ';
      throw new Error(`Không thể lưu SKU ${product.id}: chưa tải đủ ${missing}. Tải lại chi tiết sản phẩm rồi thử lại.`);
    }
    const canFullCatalog=isAdminRole||adminPermissions.includes('catalog.write');
    const canEditContent=canFullCatalog||adminPermissions.includes('catalog.content.write');
    const canEditPrice=canFullCatalog||adminPermissions.includes('catalog.price.write');
    if(!product.apiId&&!canFullCatalog)throw new Error('Bạn chưa được cấp quyền tạo sản phẩm.');
    if(publish&&!adminPermissions.includes('catalog.publish')&&!canFullCatalog)throw new Error('Bạn chưa được cấp quyền xuất bản sản phẩm.');
    const controller=new AbortController();
    uploadController.current?.abort();
    uploadController.current=controller;
    const limitUpload=createConcurrencyLimiter(3);
    const sourceGallery=product.gallery?.length?product.gallery:product.image?[product.image]:[];
    const total=canEditContent?[...sourceGallery.slice(0,MAX_PRODUCT_IMAGES),product.technicalImage,...(product.priceVariants||[]).flatMap(v=>(v.imageUrls||[]).slice(0,8))].filter(v=>v?.startsWith("data:image/")).length:0;
    let done=0;
    if(total)setUploadProgress({done,total});
    const uploadImage=async(value:string|undefined,filename:string):Promise<string>=>{
      if(!value?.startsWith('data:image/'))return value||'';
      const comma=value.indexOf(',');
      if(comma<0)throw new Error('Dữ liệu ảnh sản phẩm không hợp lệ.');
      return limitUpload(async()=>{
        const cached=uploadedMedia.current.get(value);
        if(cached){setUploadProgress({done:++done,total});return cached;}
        const mimeType=value.slice(5,value.indexOf(';'));
        const asset=await apiRequest('media','POST',{filename,mimeType,base64:value.slice(comma+1),alt:product.name},undefined,controller.signal) as Row;
        if(typeof asset.url!=='string'||!asset.url)throw new Error('Không nhận được đường dẫn ảnh đã lưu trong thư viện media.');
        uploadedMedia.current.set(value,asset.url);
        setUploadProgress({done:++done,total});
        return asset.url;
      },controller.signal);
    };
    let gallery:string[]=[],technicalImage='';
    let priceVariants=product.priceVariants||[];
    try{
      gallery=canEditContent?await Promise.all(sourceGallery.slice(0,MAX_PRODUCT_IMAGES).map((image,index)=>uploadImage(image,`product-${product.id}-${index+1}.webp`))):[];
      technicalImage=canEditContent?await uploadImage(product.technicalImage,`product-${product.id}-technical.webp`):'';
      priceVariants=canEditContent?await Promise.all((product.priceVariants||[]).map(async(variant,index)=>({
        ...variant,
        imageUrls:await Promise.all((variant.imageUrls||[]).slice(0,8).map((image,imageIndex)=>uploadImage(image,`variant-${product.id}-${index+1}-${imageIndex+1}.webp`))),
      }))):product.priceVariants||[];
    }catch(error){controller.abort();throw error;}
    finally{setUploadProgress(null);if(uploadController.current===controller)uploadController.current=null;}
    const productWithMedia={...product,gallery,image:gallery[0]||'',technicalImage,priceVariants};
    const complete:Row=toApiProduct(productWithMedia,publish);
    if(product.apiId&&publish===undefined)delete complete.status;
    // Existing-product label changes go through the dedicated, audited endpoint.
    // Ordinary edits must never reset the label or its expiry.
    if(product.apiId){delete complete.isNew;delete complete.newUntil;}
    if(!adminPermissions.includes('catalog.publish')&&!isAdminRole)delete complete.isNew;
    let payload:Row=complete;
    if(product.apiId&&!canFullCatalog){
      payload={};
      if(canEditContent)for(const key of ['name','description','fullDescription','coverVideoUrl','technicalImageUrl','technicalVideoUrl','gallery','seoTitle','seoDescription'] as const)payload[key]=complete[key];
      if(canEditPrice){payload.price=product.price;payload.originalPrice=product.originalPrice||null;}
      if(canEditContent||canEditPrice){
        const scopedVariants=(product.priceVariants||[]).map((variant)=>{
          const scoped:Row={};
          if(variant.id)scoped.id=variant.id;else if(variant.sku)scoped.sku=variant.sku;
          if(canEditPrice){scoped.price=variant.price;scoped.originalPrice=variant.originalPrice||null;}
          if(canEditContent){scoped.imageUrls=variant.imageUrls||[];scoped.videoUrl=variant.videoUrl||null;}
          return scoped;
        });
        if(scopedVariants.length)payload.priceVariants=scopedVariants;
      }
      if(!Object.keys(payload).length)throw new Error('Tài khoản này chỉ có quyền xem, không có trường nào được phép lưu.');
    }
    const saved=await apiRequest(product.apiId?`products/by-sku/${encodeURIComponent(product.id)}`:'products',product.apiId?'PATCH':'POST',payload) as Row;
    const mapped=fromApiProduct(saved);
    uploadedMedia.current.clear();
    loadedCollections.current.add('products');
    setData(old=>({...old,products:mapped.status==="Đã gỡ bài"?old.products.filter(item=>item.apiId!==mapped.apiId):[mapped,...old.products.filter(item=>item.apiId!==mapped.apiId)]}));
    return mapped;
  };
  const loadProductDetails=(apiId:string):Promise<AdminProduct>=>{
    const existing=data.products.find((product)=>product.apiId===apiId);
    if(existing?.detailsLoaded)return Promise.resolve(existing);
    const pending=productDetailsRequests.current.get(apiId);
    if(pending)return pending;
    const request=apiRequest(`products/${encodeURIComponent(apiId)}`).then((record:Row)=>{
      const mapped=fromApiProduct(record as Row);
      setData((old)=>({...old,products:old.products.map((product)=>product.apiId===apiId?{
        // Detail GET hydrates the side panel only. Keep every field used by
        // the catalog row, search, filters, and ordering from the list result;
        // detail responses can omit or normalize these fields differently.
        ...mapped,
        id: product.id,
        apiId: product.apiId,
        name: product.name,
        productType: product.productType,
        category: product.category,
        categoryId: product.categoryId,
        subcategory: product.subcategory,
        stoneFilterKey: product.stoneFilterKey,
        status: product.status,
        stock: product.stock,
        price: product.price,
        isNew: product.isNew,
        newLabelActive: product.newLabelActive,
        isPremiumGemstone: product.isPremiumGemstone,
        image: product.image,
      }:product)}));
      return mapped;
    }).finally(()=>productDetailsRequests.current.delete(apiId));
    productDetailsRequests.current.set(apiId,request);
    return request;
  };
  const persistPriceProfile=async(product:Product)=>{
    if(!product.apiId)throw new Error('Không tìm thấy mã sản phẩm trong API.');
    const full=fromApiProduct(await apiRequest(`products/${encodeURIComponent(product.apiId)}`) as Row);
    if(product.productType==='Vật phẩm'&&(product.sphereItems?.length||0)>0){
      const spherePrices=new Map((product.sphereItems||[]).map((item)=>[item.id,Number(item.price)||0]));
      const saved=await apiRequest(`products/${encodeURIComponent(product.apiId)}/sphere-item-prices`,'PATCH',{items:(full.sphereItems||[]).map((item)=>({sphereItemId:item.id,price:spherePrices.get(item.id)||0}))}) as Row;
      return fromApiProduct(saved);
    }
    const editedVariants=new Map((product.priceVariants||[]).map((variant)=>[variant.id||variant.sku||'',variant]));
    const priceVariants=(full.priceVariants||[]).map((variant)=>{
      const edited=editedVariants.get(variant.id||variant.sku||'');
      return edited?{...variant,price:edited.price,originalPrice:edited.originalPrice}:variant;
    });
    return persistProduct({...full,price:product.price,originalPrice:product.originalPrice,priceVariants});
  };
  const deleteProduct=async(product:Product)=>{
    if(!product.apiId)throw new Error('Không tìm thấy mã sản phẩm trong API.');
    await apiRequest(`products/${encodeURIComponent(product.apiId)}`,'DELETE');
    loadedCollections.current.add('products');
    setData(old=>({...old,products:old.products.filter(item=>item.apiId!==product.apiId)}));
  };
  const setProductPublication=async(product:Product,status:'ACTIVE'|'HIDDEN',reason:string):Promise<Product>=>{
    if(!product.apiId)throw new Error('Không tìm thấy mã sản phẩm trong API.');
    const saved=await apiRequest(`products/${encodeURIComponent(product.apiId)}/publication`,'PATCH',{status,reason}) as Row;
    const mapped=fromApiProduct(saved);
    setData(old=>({...old,products:old.products.map(item=>item.apiId===mapped.apiId?mapped:item)}));
    return mapped;
  };
  const setProductNewLabel=async(product:Product,isNew:boolean,newUntil?:string|null):Promise<Product>=>{
    if(!product.apiId)throw new Error('Không tìm thấy mã sản phẩm trong API.');
    const saved=await apiRequest(`products/${encodeURIComponent(product.apiId)}/new-label`,'PATCH',{isNew,...(newUntil!==undefined?{newUntil}: {})}) as Row;
    const mapped=fromApiProduct(saved);
    setData(old=>({...old,products:old.products.map(item=>item.apiId===mapped.apiId?mapped:item)}));
    return mapped;
  };
  const assignProductStoneGroup=async(product:Product,groupId:string|null):Promise<void>=>{
    if(!product.apiId)throw new Error('Không tìm thấy mã sản phẩm trong API.');
    const saved=await apiRequest(`admin/products/${encodeURIComponent(product.apiId)}/jewelry-stone-group`,'PATCH',{jewelryStoneGroupId:groupId}) as Row;
    setData(old=>({...old,products:old.products.map(item=>item.apiId===product.apiId?{...item,jewelryStoneGroupId:saved.jewelryStoneGroupId??null,jewelryStoneGroup:saved.jewelryStoneGroup??null}:item)}));
  };
  const reloadProducts=async()=>{const records=await apiRequest('admin/products?all=true&view=admin-summary') as Row[];loadedCollections.current.add('products');loadedCollections.current.delete('dashboard:products');setData(old=>({...old,products:records.filter(item=>item.status!=='ARCHIVED').map(fromApiProduct)}));};
  const syncAllPrices=async()=>await apiRequest('integrations/pos365/sync-product-prices','POST',{}) as {queued?:number;skippedWithoutPrice?:number;synced?:number;syncing?:number;pending?:number;retrying?:number};
  const syncAllProductImages=async()=>{
    if(pos365ImageSyncing)return;
    setPos365ImageSyncing(true);
    try{
      const result=await apiRequest('integrations/pos365/sync-product-images','POST',{}) as {queued?:number};
      const summary=await apiRequest('integrations/pos365/sync-summary') as Pos365QueueSummary;
      setPos365QueueSummary(summary);
      notify('Đã đưa '+(result.queued||0)+' sản phẩm có ảnh vào hàng đợi POS365. Ảnh sẽ được đối chiếu chính xác theo SKU.');
    }catch(error){notify(error instanceof Error?error.message:'Không thể đồng bộ ảnh sản phẩm sang POS365.');}
    finally{setPos365ImageSyncing(false);}
  };
  const checkPriceSyncStatuses=async(productIds:string[])=>{
    const batches:string[][]=[];
    for(let index=0;index<productIds.length;index+=100)batches.push(productIds.slice(index,index+100));
    const records=(await Promise.all(batches.map((productIds)=>apiRequest('integrations/pos365/product-price-status','POST',{productIds}) as Promise<Row[]>))).flat();
    const statuses=new Map(records.map((record)=>[String(record.id),record]));
    setData(old=>({...old,products:old.products.map((product)=>{
      const status=statuses.get(String(product.apiId||''));
      return status?{...product,pos365PriceSyncStatus:status.status||null,pos365PriceSyncError:status.error||null,pos365PriceSyncedAt:status.syncedAt||null}:product;
    })}));
    return records.map((record)=>({id:String(record.id),sku:String(record.sku||''),status:record.status||null,error:record.error||null,syncedAt:record.syncedAt||null}));
  };
  const syncUnsentOrders=async()=>await apiRequest('integrations/pos365/sync-unsent-orders','POST',{}) as {queued?:number};
  const syncCurrentInventory=async()=>{
    if(pos365StockSyncing)return;
    setPos365StockSyncing(true);
    try{
      const result=await apiRequest('integrations/pos365/sync-current-inventory','POST',{}) as {stockLines?:number;verified?:number;targetUnits?:number;createdProducts?:number};
      notify(result.stockLines?`Đã đồng bộ và xác minh ${result.verified??0}/${result.stockLines} SKU, tổng ${result.targetUnits??0} sản phẩm tồn.`:'Kho GEME hiện chưa có SKU để đồng bộ.');
    }catch(error){notify(error instanceof Error?error.message:'Không thể đồng bộ tồn hiện tại sang POS365.');}
    finally{setPos365StockSyncing(false);}
  };
  const commitCollection=(kind:'categories'|'promotions'|'posts',next:Row[])=>{void persistCollection(kind,data[kind] as Row[],next).catch(error=>notify(error instanceof Error?error.message:'Không thể đồng bộ dữ liệu với API.'));};
  const deleteCategory=async(id:string):Promise<AdminCategory[]>=>{
    await apiRequest(`categories/${encodeURIComponent(id)}`,'DELETE');
    const categories=await apiRequest('categories') as Row[];
    const mappedCategories=categories.map(fromApiCategory);
    loadedCollections.current.add('categories');loadedCollections.current.delete('products');loadedCollections.current.delete('dashboard:products');
    setData(old=>({...old,categories:mappedCategories}));
    return mappedCategories;
  };
  const persistMaterial=async(method:'POST'|'PATCH'|'DELETE',id?:string,value:MaterialMutationValue={}):Promise<MaterialOption|null>=>{
    if(catalogSyncStatus!=='connected')throw new Error('API chưa kết nối. Hãy khởi động backend rồi thử lại.');
    const payload:Row={};
    if(value.name!==undefined)payload.name=value.name;
    if(value.scope!==undefined)payload.scope=value.scope==='Đá quý'?'GEMSTONE':'JEWELRY';
    if(value.kind!==undefined)payload.kind=value.kind;
    if(value.active!==undefined)payload.active=value.active;
    if(value.imageUrl!==undefined)payload.imageUrl=value.imageUrl;
    if(value.sortOrder!==undefined)payload.sortOrder=value.sortOrder;
    if(value.appliedCategoryIds!==undefined)payload.appliedCategoryIds=value.appliedCategoryIds;
    try{
      const saved=await apiRequest(`materials${id?`/${encodeURIComponent(id)}`:''}`,method,method==='DELETE'?undefined:method==='POST'?toApiMaterial(value):payload) as Row|null;
      return method==='DELETE'?null:fromApiMaterial(saved as Row);
    }catch(error){
      if(method==='DELETE'&&error instanceof Error&&error.message.includes('404'))return null;
      throw error;
    }
  };
  const persistSphereStone=async(kind:'groups'|'types',method:'POST'|'PATCH',id:string|undefined,value:Record<string,unknown>):Promise<SphereStoneGroup[]>=>{
    if(catalogSyncStatus!=='connected')throw new Error('API chưa kết nối. Hãy khởi động backend rồi thử lại.');
    const route=`sphere-stones/${kind}${method==='PATCH'&&id?`/${encodeURIComponent(id)}`:''}`;
    const records=await apiRequest(route,method,value) as Row[];
    const mapped=Array.isArray(records)?records.map(fromApiSphereStoneGroup):[];
    setData(old=>({...old,sphereStoneGroups:mapped}));
    return mapped;
  };
  const go=(key:ViewKey)=>{if(key!==view&&!window.dispatchEvent(new Event("geme:admin-draft-leave",{cancelable:true})))return;if(view==='collections'&&key!=='collections'&&!window.dispatchEvent(new Event('geme:collection-studio-leave',{cancelable:true})))return;if(!adminPermissionsLoaded||!canOpenAdminView(adminPermissions,key)){notify(adminPermissionsLoaded?'Tài khoản chưa được cấp quyền mở trang này.':'Đang kiểm tra quyền truy cập…');return;}setView(key);setSearchTarget(null);setOrderCustomer(null);setSearch('');setTableSearch('');setMenuOpen(false);window.scrollTo({top:0,behavior:'smooth'});};
  const requestProductCreate=(initialCategory?:AdminCategory)=>{if(!adminPermissions.includes('catalog.write')){notify('Tài khoản chưa được cấp quyền tạo sản phẩm.');return;}setProductCategoryPreset(initialCategory);setView('productCreate');setSearch('');setTableSearch('');setMenuOpen(false);window.scrollTo({top:0,behavior:'smooth'});};
  const openProductCreate=()=>requestProductCreate();
  const backFromProductCreate=()=>{setProductCategoryPreset(undefined);go('products');};
  const openForm=(kind:keyof typeof fieldDefs,item?:Row)=>{setFormView(kind);setEditing(item||null);const initial:Record<string,string>={};fieldDefs[kind].forEach(field=>{initial[field.key]=item?String(item[field.key]??''):'';});if(!item&&kind==='customers'){initial.id=`KH${String(Date.now()).slice(-4)}`;initial.status='Active';initial.orders='0';initial.total='0';}if(!item&&kind==='products')initial.id=`SP${String(Date.now()).slice(-4)}`;if(!item&&kind==='posts')initial.date=new Date().toLocaleDateString('vi-VN');setDraft(initial);};
  const closeForm=()=>{setFormView(null);setEditing(null);setDraft({});};
  const saveForm=(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();if(!formView)return;const entry:Row={...draft};void apiRequest(`customers${editing?.apiId?`/${editing.apiId}`:''}`,editing?.apiId?'PATCH':'POST',{name:entry.name,email:entry.email||null,phone:entry.phone||null,status:entry.status==='Inactive'?'INACTIVE':'ACTIVE',defaultAddress:entry.address||null,note:entry.note||null,segment:entry.segment||'Khách mới'}).then((saved:Row)=>{const mapped=fromApiCustomer(saved);setData(old=>({...old,customers:editing?.apiId?old.customers.map(row=>row.apiId===editing.apiId?mapped:row):[mapped,...old.customers]}));window.dispatchEvent(new Event('geme:customers-changed'));notify(editing?'Đã cập nhật khách hàng.':'Đã thêm khách hàng.');closeForm();}).catch((error:unknown)=>notify(error instanceof Error?error.message:'Không thể lưu khách hàng vào API.'));};
  const changeOrder=(id:string,status:string)=>{const row=data.orders.find(order=>order.id===id);if(!row?.apiId){notify('Không tìm thấy mã đơn hàng trong API.');return;}const statuses:Record<string,string>={'Chờ xác nhận':'PENDING_CONFIRMATION','Đang xử lý':'PROCESSING','Đang giao':'SHIPPING','Đã giao':'DELIVERED','Đã hủy':'CANCELLED'};const reason=status==='Đã hủy'?window.prompt('Lý do hủy đơn (tối thiểu 5 ký tự):')?.trim():undefined;if(status==='Đã hủy'&&(!reason||reason.length<5)){notify('Cần nhập lý do hủy đơn tối thiểu 5 ký tự.');return;}void apiRequest(`orders/${row.apiId}/status`,'PATCH',{status:statuses[status],...(reason?{reason}:{})}).then((saved:Row)=>{const mapped=fromApiOrder(saved);setData(old=>({...old,orders:old.orders.map(order=>order.apiId===row.apiId?preserveOrderImages(mapped,order):order)}));if(currentView.current==='orders')setOrderRevision(n=>n+1);notify(`Đã cập nhật đơn hàng ${id}.`);}).catch((error:unknown)=>notify(error instanceof Error?error.message:'Không thể cập nhật trạng thái đơn hàng.'));};
  const recordOrderPayment=async(id:string)=>{const row=data.orders.find(order=>order.id===id);if(!row?.apiId)throw new Error('Không tìm thấy mã đơn hàng trong API.');if(row.payment==='BANK_TRANSFER'){if(!window.confirm(`Kiểm tra đơn ${id} trên POS365. Chỉ xác nhận khi POS365 ghi nhận đúng tổng tiền ${money(row.total)}. Tiếp tục đối soát?`))return;const idempotencyKey=`pos-payment-${crypto.randomUUID()}`;await apiRequest(`orders/${row.apiId}/payments/confirm-pos365`,'POST',undefined,{'Idempotency-Key':idempotencyKey});await refreshOrders();notify(`POS365 đã xác nhận đúng ${money(row.total)} cho đơn ${id}.`);return;}const amountText=window.prompt(`Số tiền thực nhận (₫). Còn phải thu ${money(row.paymentBalance??row.total)}:`);if(!amountText)return;const amount=Number(amountText.replace(/[^0-9]/g,''));if(!Number.isSafeInteger(amount)||amount<=0)throw new Error('Số tiền thu không hợp lệ.');const method=window.prompt('Phương thức: MOMO, CREDIT_CARD hoặc OTHER',row.payment||'OTHER')?.trim().toUpperCase();if(!method)return;const providerRef=window.prompt('Mã giao dịch hoặc chứng từ thu thực tế')?.trim();if(!providerRef)return;const note=window.prompt('Ghi chú khoản thu (tối thiểu 5 ký tự)')?.trim();if(!note||note.length<5)throw new Error('Cần ghi chú khoản thu tối thiểu 5 ký tự. Chỉ ghi sau khi tiền đã thực sự về.');const idempotencyKey=`payment-${crypto.randomUUID()}`;await apiRequest(`orders/${row.apiId}/payments`,'POST',{amount,method,providerRef,note,idempotencyKey},{'Idempotency-Key':idempotencyKey});await refreshOrders();notify(`Đã ghi nhận khoản thu ${money(amount)} cho đơn ${id}.`);};
  const refundPreShipmentOrder=async(id:string)=>{const row=data.orders.find(order=>order.id===id);if(!row?.apiId)throw new Error('Không tìm thấy mã đơn hàng trong API.');const amountText=window.prompt('Số tiền đã hoàn thực tế (₫)');if(!amountText)return;const amount=Number(amountText.replace(/[^0-9]/g,''));const externalReference=window.prompt('Mã giao dịch hoàn tiền ngân hàng/cổng thanh toán');if(!externalReference?.trim())return;const note=window.prompt('Lý do hoàn tiền (tối thiểu 5 ký tự)');if(!amount||!note||note.trim().length<5)throw new Error('Số tiền hoặc lý do hoàn tiền chưa hợp lệ. Chỉ ghi nhận sau khi đã hoàn tiền thực tế.');await apiRequest(`orders/${row.apiId}/refunds`,'POST',{amount,externalReference:externalReference.trim(),note:note.trim(),idempotencyKey:`refund-${crypto.randomUUID()}`});await refreshOrders();notify(`Đã ghi nhận khoản hoàn cho đơn ${id}.`);};
  const getViettelPostStatus=()=>apiRequest('integrations/viettel-post/status');
  const getViettelPostPrintUrl=(order:Order)=>{if(!order.apiId)throw new Error('Không tìm thấy mã đơn hàng trong API.');return apiRequest(`integrations/viettel-post/orders/${order.apiId}/print-url`,'POST') as Promise<{url:string}>;};
  const quoteViettelPost=(order:Order,body:Record<string,unknown>)=>{if(!order.apiId)throw new Error('Không tìm thấy mã đơn hàng trong API.');return apiRequest(`integrations/viettel-post/orders/${order.apiId}/services`,'POST',body) as Promise<{services:Array<{code:string;name:string;price:number;deliveryTime:string;exchangeWeight:number}>}>;};
  const createViettelPostShipment=async(order:Order,body:Record<string,unknown>)=>{if(!order.apiId)throw new Error('Không tìm thấy mã đơn hàng trong API.');const saved=await apiRequest(`integrations/viettel-post/orders/${order.apiId}/shipment`,'POST',body) as Row;const mapped=fromApiOrder(saved);setData(old=>({...old,orders:old.orders.map(row=>row.apiId===mapped.apiId?preserveOrderImages(mapped,row):row)}));notify(`Đã tạo vận đơn Viettel Post ${mapped.trackingCode} cho đơn ${mapped.id}.`);return mapped;};
  const refreshOrders=async()=>{if(currentView.current==='orders'){setOrderRevision(n=>n+1);return;}const rows=await apiRequest('orders') as Row[];const mapped=rows.map(fromApiOrder);loadedCollections.current.add('orders');loadedCollections.current.delete('dashboard:orders');setData(old=>({...old,orders:mapped}));};
  const retryOrderEmail=async(id:string)=>{const row=data.orders.find(order=>order.id===id);if(!row?.apiId)throw new Error('Không tìm thấy mã đơn hàng trong API.');await apiRequest(`orders/${row.apiId}/email/retry`,'POST');await refreshOrders();};
   const openGlobalSearchResult=(result:GlobalSearchResult)=>{
    const destination:ViewKey=result.type==='order'?'orders':result.type==='customer'?'customers':result.kind==='OTHER'?'accessories':'products';
    if(!adminPermissionsLoaded||!canOpenAdminView(adminPermissions,destination)){notify('Tài khoản chưa được cấp quyền mở mục này.');return;}
    go(destination);
    if(result.type==='order'){
      setStatusFilter('');setPaymentFilter('');setShippingFilter('');setChannelFilter('');setOrderDateFrom('');setOrderDateTo('');
      setSelectedOrderId(result.key);
    }
    setSearchTarget(result);
  };
  const openShippingOrder=(id:string)=>{setSelectedOrderId(id);setView('orders');setMenuOpen(false);window.scrollTo({top:0,behavior:'smooth'});};
   const createPosCustomer=async(customer:{name:string;phone:string})=>{const saved=await apiRequest('customers','POST',{name:customer.name,phone:customer.phone,email:null,status:'ACTIVE',segment:'Khách mới'});const mapped=fromApiCustomer(saved as Row);setData(old=>({...old,customers:[mapped,...old.customers.filter(row=>row.apiId!==mapped.apiId)]}));return mapped;};
   const loadBankQrSettings=async()=>{try{const settings=await apiRequest('settings/public') as Row;const bankQr=(settings.bankQr||{}) as Row;const normalized={enabled:bankQr.enabled===true,bankCode:String(bankQr.bankCode||''),accountNumber:String(bankQr.accountNumber||''),accountName:String(bankQr.accountName||'')};return normalized;}catch(error){const cached=offlineSnapshot?.bankQr as {enabled:boolean;bankCode:string;accountNumber:string;accountName:string}|undefined;if(cached?.enabled)return cached;throw error;}};
   const createPosOrder=async(order:Record<string,unknown>):Promise<Row>=>{
    const payload=JSON.stringify(order);
    if(!posOrderIdempotency.current||posOrderIdempotency.current.payload!==payload)posOrderIdempotency.current={payload,key:crypto.randomUUID()};
    const requestKey=posOrderIdempotency.current.key;
    const qrPayment=order.qrPayment===true&&order.paymentMethod==='BANK_TRANSFER';
    try{
      const saved=await apiRequest('admin/orders','POST',order,{'Idempotency-Key':requestKey}) as Row;
      posOrderIdempotency.current=null;
      const mapped=fromApiOrder(saved);
      loadedCollections.current.delete('orders');loadedCollections.current.delete('products');loadedCollections.current.delete('dashboard:orders');loadedCollections.current.delete('dashboard:products');
      setData(old=>({...old,orders:[mapped,...old.orders.filter(row=>row.apiId!==mapped.apiId)]}));
      setSelectedOrderId(mapped.id);setView('orders');setMenuOpen(false);
      if(qrPayment)setPaymentQrOrderId(String(saved.id));
      notify(qrPayment?`Đã tạo đơn ${mapped.id}. Chờ khách quét QR để SePay đối soát.`:saved.payments?.[0]?.status==='PAID'?`Đã hoàn tất đơn ${mapped.id} và cập nhật tồn kho.`:`Đã lưu đơn ${mapped.id} chờ thanh toán.`);
      return saved;
    }catch(error){
      const isOffline=!navigator.onLine||apiStatus==='offline'||(error instanceof Error&&/Mất kết nối|Không nhận được phản hồi|Failed to fetch/i.test(error.message));
      if(!isOffline)throw error;
      if(!offlinePosAuthorized)throw new Error('Máy này chưa được đăng ký làm máy POS offline. Hãy kết nối mạng và mở màn Tạo đơn hàng để đăng ký trước.');
      const grant=offlineGrant;
      if(!grant||grant.adminId!==initialAdminId)throw new Error("Quyền hoặc danh mục POS offline không hợp lệ.");
      const snapshot=offlineSnapshot??await loadOfflinePosSnapshot(grant);
      if(!snapshot)throw new Error("Danh mục POS offline chưa được chuẩn bị đầy đủ.");
      setOfflineSnapshot(snapshot);
      setApiStatus('offline');
      const record=await enqueueOfflinePosOrder(order,requestKey,snapshot.products as AdminProduct[],snapshot.reserves,grant);
      const localId=record.id;
      const code=`OFF-${localId.replace(/-/g,'').toUpperCase()}`;
      const createdAt=record.createdAt;
      const items=(Array.isArray(order.items)?order.items as Row[]:[]).map((item)=>{
        const product=data.products.find((entry)=>entry.apiId===String(item.productId||'')||entry.id===String(item.sku||''));
        const variant=product?.priceVariants?.find((entry)=>entry.id===String(item.variantId||''));
        const sphere=product?.sphereItems?.find((entry)=>entry.id===String(item.sphereItemId||''));
        const unitPrice=Number(sphere?.price||variant?.price||product?.price)||0;
        return {productName:product?.name||String(item.sku||'Sản phẩm'),productSku:variant?.sku||product?.id||String(item.sku||''),quality:variant?.quality||product?.sphereQuality||null,quantity:Number(item.quantity)||1,quantityKg:sphere?.weightKg??item.quantityKg??null,unitPrice,lineTotal:unitPrice*(Number(item.quantity)||1),variantId:item.variantId||null,sphereItemId:item.sphereItemId||null,productId:item.productId||null};
      });
      const total=Number(order.expectedTotalAmount)||items.reduce((sum,item)=>sum+item.lineTotal,0);
      const localOrder=fromApiOrder({id:code,code,salesChannel:'STORE',status:order.paid===true?'DELIVERED':'PENDING_PAYMENT',customerName:order.customerName||'Khách lẻ',customerPhone:order.phone||null,shippingMethod:'Bán trực tiếp tại cửa hàng',placedAt:createdAt,totalAmount:total,subtotal:total,discountAmount:0,shippingFee:0,payments:[{method:order.paymentMethod||'COD',status:order.paid===true?'PAID':'PENDING',amount:total}],items});
      const {apiId:_apiId,...localRow}=localOrder;
      const displayRow={...localRow,offlineLocalId:localId,offline:true,paymentStatus:order.paid===true?'PAID':'PENDING'} as unknown as Order;
      setOfflineOrders((current)=>[...current,record]);
      setData((current)=>({...current,orders:[displayRow,...current.orders]}));
      setSelectedOrderId(code);setView('orders');setMenuOpen(false);
      notify(qrPayment?'Đã lưu đơn offline. QR sẽ hiện sau khi có mạng; chưa xác nhận thanh toán.':order.paid===true?'Đã ghi nhận bán tiền mặt offline; đơn đang chờ đồng bộ.':'Đã lưu đơn offline chờ thanh toán và đồng bộ.');
      return {id:localId,code,offline:true};
    }
   };
   const togglePost=(name:string)=>{setData(old=>({...old,posts:old.posts.map(post=>post.name===name?{...post,status:post.status==='Đã xuất bản'?'Bản nháp':'Đã xuất bản'}:post)}));};
  const exportOrders=async()=>{
    if(exportAbort.current)return;
    const controller=new AbortController();exportAbort.current=controller;setExportProgress(0);
    try{
      const rows:Order[]=[];
      for(let page=1;;page++){
        const query=adminOrderQuery({search,status:statusFilter,payment:paymentFilter,shipping:shippingFilter,channel:channelFilter,dateFrom:orderDateFrom,dateTo:orderDateTo},page,100,"export");
        const response=await fetch(`${apiBase}/admin/orders/page?${query}`,{cache:"no-store",signal:controller.signal});
        if(!response.ok)throw new Error(`Xuất đơn hàng thất bại (${response.status}).`);
        const result=await response.json() as {items:Row[];total:number;totalPages:number};
        if(!Array.isArray(result.items)||result.total>50000)throw new Error("Kết quả xuất không hợp lệ hoặc vượt 50.000 đơn. Hãy thu hẹp bộ lọc.");
        rows.push(...result.items.map(fromApiOrder));setExportProgress(rows.length);
        if(page>=result.totalPages)break;
      }
      const {exportOrdersExcel}=await import("./order-excel-export");
      if(!controller.signal.aborted)exportOrdersExcel(rows,{dateFrom:orderDateFrom,dateTo:orderDateTo,channel:channelFilter?salesChannelLabel(channelFilter):"",status:statusFilter,payment:paymentFilter,shipping:shippingFilter,search});
    }catch(error){if(!controller.signal.aborted)notify(error instanceof Error?error.message:"Không xuất được đơn hàng.");}
    finally{exportAbort.current=null;setExportProgress(null);}
  };

  const renderOrders=(items:Row[],mini=false)=><div className="page-table-wrap"><table className="orders-table"><thead><tr><th>Mã đơn</th><th>Khách hàng</th><th>Tổng tiền</th><th>Trạng thái</th><th>Thời gian</th>{!mini&&<th></th>}</tr></thead><tbody>{items.length?items.map((row,index)=><tr key={String(row.id)}><td className="order-id">{String(row.id)}</td><td>{String(row.customer)}</td><td className="amount">{money(row.total as number)}</td><td>{mini?<Pill>{String(row.status)}</Pill>:<select className="table-status" value={String(row.status)} onChange={e=>changeOrder(String(row.id),e.target.value)}><option>Chờ xác nhận</option><option>Đang xử lý</option><option>Đang giao</option><option>Đã giao</option><option>Đã hủy</option></select>}</td><td>{String(row.time)}</td>{!mini&&<td><button className="row-action" onClick={()=>notify('Chi tiết đơn hàng sẽ hiển thị khi kết nối backend.')}>Chi tiết</button></td>}</tr>):<tr><td className="table-empty" colSpan={6}>Không có dữ liệu phù hợp.</td></tr>}</tbody></table></div>;
  const renderGeneralRows=()=>{
    if(!filteredRows.length)return <tr><td className="table-empty" colSpan={8}>Không có dữ liệu phù hợp.</td></tr>;
    return filteredRows.map((row,index)=>{
      if(view==='products')return <tr key={String(row.id)}><td className="strong-cell">{String(row.id)}</td><td><span className="product-cell">{<Thumb index={index}/>}<span>{String(row.name)}</span></span></td><td>{money(row.price as number)}</td><td>{row.sold}</td><td>{row.stock}</td><td><Pill>{String(row.status)}</Pill></td><td><button className="row-action" onClick={()=>openForm('products',row)}>Sửa</button></td></tr>;
      
      if(view==='categories')return <tr key={String(row.slug)}><td className="strong-cell">{String(row.name)}</td><td>{String(row.slug)}</td><td>{row.products} sản phẩm</td><td><Pill>{String(row.status)}</Pill></td><td><button className="row-action" onClick={()=>openForm('categories',row)}>Sửa</button></td></tr>;
      if(view==='customers')return <tr key={String(row.id)}><td className="strong-cell">{String(row.id)}</td><td>{String(row.name)}</td><td>{String(row.email)}</td><td>{row.orders}</td><td>{money(row.total as number)}</td><td><Pill>{String(row.status)}</Pill></td><td><button className="row-action" onClick={()=>notify('Hồ sơ chi tiết sẽ được tải từ API sau này.')}>Chi tiết</button></td></tr>;
      if(view==='promotions')return <tr key={String(row.code)}><td className="strong-cell">{String(row.code)}</td><td>{String(row.name)}</td><td>{String(row.discount)}</td><td>{row.uses}</td><td>{String(row.expiry)}</td><td><Pill>{String(row.status)}</Pill></td><td><button className="row-action" onClick={()=>openForm('promotions',row)}>Sửa</button></td></tr>;
      return <tr key={String(row.name)}><td className="strong-cell">{String(row.name)}</td><td>{String(row.category)}</td><td>{String(row.date)}</td><td><button className="row-action" onClick={()=>togglePost(String(row.name))}><Pill>{String(row.status)}</Pill></button></td><td><button className="row-action" onClick={()=>openForm('posts',row)}>Sửa</button></td></tr>;
    });
  };
  const headers:Record<string,string[]>={products:['Mã SP','Sản phẩm','Giá bán','Đã bán','Tồn kho','Trạng thái',''],categories:['Tên danh mục','Đường dẫn','Sản phẩm','Trạng thái',''],customers:['Mã KH','Khách hàng','Email','Đơn hàng','Tổng chi tiêu','Hạng',''],promotions:['Mã ưu đãi','Tên chương trình','Ưu đãi','Lượt dùng','Hạn sử dụng','Trạng thái',''],posts:['Tiêu đề bài viết','Danh mục','Ngày đăng','Trạng thái','']};
  const addLabel:Partial<Record<ViewKey,string>>={products:'Thêm sản phẩm',categories:'Thêm danh mục',customers:'Thêm khách hàng',promotions:'Thêm mã ưu đãi',posts:'Thêm bài viết'};
  const tablePanel=(key:ViewKey)=> <section className="panel"><div className="table-toolbar"><label className="global-search"><Icon name="search"/><input value={tableSearch} onChange={e=>setTableSearch(e.target.value)} type="search" placeholder="Tìm trong danh sách..."/></label>{addLabel[key]&&<button className="button button-primary" onClick={()=>openForm(key as keyof typeof fieldDefs)}><Icon name="plus"/>{addLabel[key]}</button>}</div><div className="page-table-wrap"><table className="data-table"><thead><tr>{headers[key].map((head,i)=><th key={`${head}-${i}`}>{head}</th>)}</tr></thead><tbody>{renderGeneralRows()}</tbody></table></div></section>;

  const orderStats=[{label:'Tất cả đơn',filter:'',tone:'green',icon:'bag'},{label:'Chờ thanh toán',filter:'Chờ thanh toán',tone:'amber',icon:'clock'},{label:'Chờ xác nhận',filter:'Chờ xác nhận',tone:'amber',icon:'clock'},{label:'Đang xử lý',filter:'Đang xử lý',tone:'orange',icon:'box'},{label:'Đang giao',filter:'Đang giao',tone:'blue',icon:'truck'},{label:'Đã giao',filter:'Đã giao',tone:'green',icon:'check'}];
  const ordersPage=()=>view==='orderCreate'?<><section className="offline-pos-banner"><strong>POS offline</strong><p>{offlinePosAuthorized?'Thiết bị đã được cấp quyền. Danh mục được chuẩn bị khi mở POS online.':'Cấp quyền thiết bị khi có mạng để bán offline.'}</p>{apiStatus==='connected'&&<button type="button" onClick={()=>void claimOfflinePosDevice()}>{offlinePosAuthorized?'Gia hạn quyền POS':'Cấp quyền POS offline'}</button>}</section><OrderCreateWorkspace initialCustomer={orderCustomer} products={apiStatus==='offline'&&offlineSnapshot?offlineSnapshot.products as AdminProduct[]:data.products} offlineOrders={offlineOrders} offline={apiStatus==='offline'} offlineStockReserves={offlineStockReserves} onSaveOfflineStockReserves={persistOfflineStockReserves} customers={data.customers} onBack={()=>go('orders')} onCreateCustomer={createPosCustomer} onCreateOrder={createPosOrder} onLoadBankQr={loadBankQrSettings}/></>:<div className="orders-page">
    <section className="orders-main">
      {(apiStatus==='offline'||offlineOrders.length>0)&&<section className="offline-pos-banner" role="status"><div><strong>{apiStatus==='offline'?'Đang bán hàng offline':'Đơn offline đang chờ xử lý'}</strong><p>{offlinePosReady?'Máy này lưu dữ liệu POS tại chỗ. Đơn sẽ tự đồng bộ khi kết nối lại.':'Service worker chưa sẵn sàng; giữ tab này mở để tiếp tục bán.'} {offlineOrders.length>0&&`${offlineOrders.length} đơn còn trong hàng đợi.`}</p></div>{offlineOrders.some((item)=>item.status==='REVIEW')&&<div className="offline-pos-queue">{offlineOrders.filter((item)=>item.status==='REVIEW').map((item)=><div key={item.id}><span>{item.id.slice(0,8)} · {item.error||'Cần kiểm tra trước khi đồng bộ'}</span><button type="button" onClick={()=>void updateOfflineOrder(item.id,{status:'QUEUED',error:undefined}).then(()=>{setOfflineOrders(current=>current.map(row=>row.id===item.id?{...row,status:'QUEUED',error:undefined}:row));if(apiStatus==='connected')void syncOfflineOrders();})}>Thử đồng bộ lại</button></div>)}</div>}</section>}
      <div className="shopee-source-switch"><button className="is-active" onClick={()=>go('orders')}>Đơn GEME · Website & trực tiếp</button><button onClick={()=>go('shopeeOrders')}>Đơn Shopee <span>Chỉ đọc</span></button></div>
      <div className="orders-heading"><div><h1>Đơn hàng</h1><p>Quản lý và theo dõi các đơn hàng của GEME.</p></div>
        <div className="orders-header-actions"><input className="order-filter" type="search" aria-label="Tìm đơn hàng" placeholder="Tìm mã đơn, khách, SKU…" value={search} onChange={event=>setSearch(event.target.value)}/><input className="order-filter" type="date" aria-label="Từ ngày" value={orderDateFrom} onChange={event=>setOrderDateFrom(event.target.value)}/><input className="order-filter" type="date" aria-label="Đến ngày" value={orderDateTo} onChange={event=>setOrderDateTo(event.target.value)}/><select className="order-filter" aria-label="Lọc kênh bán hàng" value={channelFilter} onChange={event=>setChannelFilter(event.target.value)}><option value="">Tất cả kênh bán</option>{Array.from(new Set(data.orders.map(order=>order.salesChannel).filter(Boolean))).map(channel=><option key={channel} value={channel}>{salesChannelLabel(channel)}</option>)}</select><select className="order-filter" aria-label="Lọc trạng thái đơn hàng" value={statusFilter} onChange={event=>setStatusFilter(event.target.value)}><option value="">Trạng thái đơn hàng</option>{['Chờ thanh toán','Chờ xác nhận','Đang xử lý','Đang giao','Đã giao','Đã hủy'].map(status=><option key={status}>{status}</option>)}</select><select className="order-filter" aria-label="Lọc phương thức thanh toán" value={paymentFilter} onChange={event=>setPaymentFilter(event.target.value)}><option value="">Phương thức thanh toán</option>{Array.from(new Set(data.orders.map(order=>order.payment).filter(Boolean))).map(method=><option key={method} value={method}>{method}</option>)}</select><select className="order-filter" aria-label="Lọc vận chuyển" value={shippingFilter} onChange={event=>setShippingFilter(event.target.value)}><option value="">Vận chuyển</option>{Array.from(new Set(data.orders.map(order=>order.shipping).filter(Boolean))).map(method=><option key={method} value={method}>{method}</option>)}</select></div>
        <div className="orders-actions"><button className="button button-quiet" onClick={()=>void exportOrders()} disabled={exportProgress!==null}><Icon name="file"/>Xuất Excel</button>{exportProgress!==null&&<button type="button" onClick={()=>exportAbort.current?.abort()}>Hủy xuất ({exportProgress})</button>}<button className="button button-primary" onClick={()=>go('orderCreate')}>＋ Tạo đơn hàng</button></div>
      </div>
      <div className="order-stats">{orderStats.map(stat=>{const count=stat.filter?orderCounters[Object.keys(orderStatusUi).find(key=>orderStatusUi[key]===stat.filter)||""]||0:Object.values(orderCounters).reduce((a,b)=>a+b,0);return <button key={stat.label} className={'order-stat'+(statusFilter===stat.filter?' is-selected':'')} onClick={()=>setStatusFilter(stat.filter)}><span className={'stat-glyph '+stat.tone}><Icon name={stat.icon}/></span><span className="stat-copy"><small>{stat.label}</small><strong>{count}</strong></span></button>;})}</div>
      <section className="orders-table-panel" aria-label="Danh sách đơn hàng">
        <div className="bulk-toolbar">
          <label className="check-label">
            <input
              type="checkbox"
              aria-label="Chọn tất cả đơn hàng"
              checked={orderRows.length > 0 && orderRows.every(order => selectedOrderRows.includes(order.id))}
              onChange={event => setSelectedOrderRows(event.target.checked ? orderRows.map(order => order.id) : [])}
            />
            <span>Chọn tất cả</span>
          </label>
          <select
            className="bulk-select"
            defaultValue=""
            disabled={!selectedOrderRows.length}
            aria-label="Cập nhật trạng thái hàng loạt"
            onChange={event => {
              const nextStatus = event.target.value;
              if (!nextStatus) return;
              selectedOrderRows.forEach(id => changeOrder(id, nextStatus));
              setSelectedOrderRows([]);
              event.currentTarget.value = "";
            }}
          >
            <option value="">Xử lý hàng loạt</option>
            <option>Đang xử lý</option>
            <option>Đang giao</option>
            <option>Đã giao</option>
            <option>Đã hủy</option>
          </select>
          {selectedOrderRows.length > 0 && <span className="selected-count">Đã chọn {selectedOrderRows.length} đơn</span>}
        </div>
        <div className="page-table-wrap order-table-scroll">
          <table className="data-table orders-full-table">
            <thead><tr><th className="check-column"></th><th>Mã đơn</th><th>Khách hàng</th><th>Sản phẩm</th><th>Tổng tiền</th><th>Thanh toán</th><th>Trạng thái</th><th>Thời gian</th><th></th></tr></thead>
            <tbody>
              {orderRows.length ? orderRows.map(order => (
                <tr
                  key={order.id}
                  className={'orders-clickable-row' + (selectedOrderId === order.id ? ' row-selected' : '')}
                  tabIndex={0}
                  aria-label={'Xem chi tiết đơn ' + order.id}
                  onClick={() => setSelectedOrderId(order.id)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setSelectedOrderId(order.id);
                    }
                  }}
                >
                  <td onClick={event => event.stopPropagation()}>
                    <input
                      type="checkbox"
                      aria-label={'Chọn đơn ' + order.id}
                      checked={selectedOrderRows.includes(order.id)}
                      onChange={event => setSelectedOrderRows(current => event.target.checked ? [...current, order.id] : current.filter(id => id !== order.id))}
                    />
                  </td>
                  <td><button className="order-id-button" type="button" onClick={event => { event.stopPropagation(); setSelectedOrderId(order.id); }}>#{order.id}</button><small className="order-channel-tag">{salesChannelLabel(order.salesChannel)}</small></td>
                  <td><span className="order-customer">{order.customer || 'Khách lẻ'}</span>{order.phone && <small className="order-secondary">{order.phone}</small>}</td>
                  <td><span className="order-product">{order.items[0]?.image ? <img className="product-thumb" src={order.items[0].image} alt=""/> : <span className="product-thumb" aria-hidden="true">◇</span>}<span>{order.product || 'Đơn hàng'}<small className="order-secondary">{order.sku || '—'}{order.quantity > 1 ? ' · x' + order.quantity : ''}</small></span></span></td>
                  <td className="amount">{money(order.total)}</td>
                  <td>{order.payment==="BANK_TRANSFER"?"Chuyển khoản":order.payment}{order.apiId&&<OrderQrButton order={order} onClick={()=>setPaymentQrOrderId(order.apiId!)}/>}</td>
                  <td><Pill>{order.status}</Pill></td>
                  <td>{order.date}<small className="order-secondary">{order.time}</small></td>
                  <td><button className="more-button" type="button" aria-label={'Chi tiết ' + order.id} onClick={event => { event.stopPropagation(); setSelectedOrderId(order.id); }}>•••</button></td>
                </tr>
              )) : <tr><td className="table-empty" colSpan={9}>Không có đơn hàng phù hợp.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="orders-pagination"><span>{orderLoading?"Đang tải…":orderError||`Hiển thị ${orderRows.length} / ${orderTotal} đơn hàng`}</span><select aria-label="Số đơn mỗi trang" value={orderPageSize} onChange={e=>setOrderPageSize(Number(e.target.value))}>{[25,50,100].map(size=><option key={size} value={size}>{size} / trang</option>)}</select><button disabled={orderPage<=1||orderLoading} onClick={()=>setOrderPage(p=>p-1)}>Trước</button><span>Trang {orderPage} / {Math.max(1,Math.ceil(orderTotal/orderPageSize))}</span><button disabled={orderPage*orderPageSize>=orderTotal||orderLoading} onClick={()=>setOrderPage(p=>p+1)}>Sau</button></div>
      </section>
    </section>
    {selectedOrder?<OrderDetailPanel order={selectedOrder} onClose={()=>setSelectedOrderId('')} onConfirm={()=>changeOrder(selectedOrder.id,'Đang xử lý')} onDispatch={()=>changeOrder(selectedOrder.id,'Đang giao')} onDelivered={()=>changeOrder(selectedOrder.id,'Đã giao')} onRecordPayment={()=>recordOrderPayment(selectedOrder.id)} onRefundPreShipment={()=>void refundPreShipmentOrder(selectedOrder.id).catch((error:unknown)=>notify(error instanceof Error?error.message:'Không thể ghi nhận hoàn tiền.'))} onRetryOrderEmail={()=>retryOrderEmail(selectedOrder.id)} onShowBill={()=>setReceiptOrderId(selectedOrder.id)} onShowPaymentQr={selectedOrder.apiId?()=>setPaymentQrOrderId(selectedOrder.apiId!):undefined} onCustomerHistory={()=>setSearch(selectedOrder.phone||selectedOrder.customer)} onGetViettelPostStatus={getViettelPostStatus} onGetViettelPostPrintUrl={()=>getViettelPostPrintUrl(selectedOrder)} onQuoteViettelPost={(body)=>quoteViettelPost(selectedOrder,body)} onCreateViettelPostShipment={(body)=>createViettelPostShipment(selectedOrder,body)} onRefreshOrders={refreshOrders}/>:<aside className="order-drawer order-drawer-empty"><strong>Chi tiết đơn hàng</strong><p>Chọn một đơn hàng để xem thông tin khách, sản phẩm và thanh toán.</p></aside>}
  </div>;

  const menuViews:Partial<Record<ViewKey,ViewKey[]>>={operations:['operations'],calendar:['calendar'],orders:['orders','orderCreate'],shipping:['shipping'],products:['products','productCreate','pricing','categories','materials','collections'],customers:['customers'],warranty:['warranty'],returns:['returns'],loyalty:['loyalty'],contacts:['contacts'],gmail:['gmail'],promotions:['promotions','promotionCreate'],posts:['posts','blogEditor'],social:['social'],shopee:['shopee','shopeeOrders'],inventory:['inventory','inventoryInbound','inventoryOutbound','inventoryHistory','inventoryReceipts'],banners:['banners'],policies:['policies'],reports:['reports','revenue','profit'],settings:['settings'],access:['access']};
  // Fail closed: never expose every Admin section while the permission profile is unavailable.
  const visibleMenu=adminPermissionsLoaded?menu.filter((item)=>(menuViews[item.key]||[item.key]).some((view)=>canOpenAdminView(adminPermissions,view))):[];
  const dashboard=()=> <DashboardWorkspace products={data.products} orders={data.orders} promotions={data.promotions} posts={data.posts} customerCount={data.customers.length} report={dashboardReport} reportLoading={dashboardReportStatus==="loading"||apiStatus==="connecting"} onOpen={go} onSelectOrder={setSelectedOrderId}/>;
  const settings=()=> <div className="settings-grid"><InventoryReceiptPasswordSettings request={apiRequest}/><section className="panel setting-card"><h2>Kết nối Shopee</h2><p>Đọc đơn hàng marketplace trong khu vực riêng. Cấu hình Partner ID, Partner Key, callback URL và khóa mã hóa token ở môi trường backend.</p><div className="settings-actions"><button className="button button-primary" onClick={()=>go('shopee')}>Mở Shopee</button></div></section><section className="panel setting-card"><h2>Thông tin cửa hàng</h2><p>Địa chỉ, hotline, email và giờ làm việc được quản lý tại Banner &amp; Footer để chỉ có một nguồn dữ liệu trên website.</p><div className="settings-actions"><button className="button button-primary" onClick={()=>go('banners')}>Mở quản lý Banner &amp; Footer</button></div></section><section className="panel setting-card"><h2>Thanh toán QR qua SePay</h2><p>GEME lấy tài khoản nhận từ tài khoản đang hoạt động trên SePay sau khi SEPAY_API_TOKEN được cấu hình ở môi trường backend. Không nhập hoặc lưu thông tin ngân hàng tại Admin.</p><div className="notice-card"><span className="activity-icon"><Icon name="info"/></span><span>Nguồn tài khoản nhận<small>QR tự điền số tiền theo đơn và nội dung chuyển khoản chứa mã đơn; SePay webhook đối soát giao dịch về đúng tài khoản này.</small></span></div></section><section className="panel setting-card"><h2>Kết nối backend</h2><p>Admin và storefront sử dụng chung API, mỗi ứng dụng chạy riêng.</p><div className="notice-card"><span className="activity-icon"> <Icon name="info"/></span><span>Trạng thái API<span><small>{apiStatus==='connected'?'Đã kết nối PostgreSQL qua API':apiStatus==='connecting'?'Đang kết nối API…':'API chưa kết nối; hãy kiểm tra backend và DATABASE_URL.'}</small></span></span></div><div className="notice-card"><span className="activity-icon amber"><Icon name="box"/></span><span>NestJS + PostgreSQL + Prisma<small>Danh mục, sản phẩm, đơn hàng, khách hàng, khuyến mãi và blog dùng chung database.</small></span></div><a className="button button-quiet" href="https://geme.vn" target="_blank" rel="noreferrer">Mở storefront GEME</a></section><section className="panel setting-card pos365-setting-card"><div className="pos365-heading"><div><h2>Kết nối POS365</h2><p>Phiếu nhập kho, giá bán, tồn kho và ảnh được đồng bộ qua hàng đợi. Đồng bộ đơn GEME sang POS được cấu hình riêng. Thông tin đăng nhập chỉ lưu trong cấu hình backend.</p></div><span className={`pos365-badge ${pos365Result?.ok?'is-connected':pos365Result?.ok===false?'is-error':pos365Status?.syncEnabled?'is-connected':pos365Status?.configured?'is-ready':'is-unconfigured'}`}>{pos365Result?.ok?'Đã kết nối':pos365Result?.ok===false?'Cần kiểm tra':pos365Status?.syncEnabled?'Tự đồng bộ':'Chưa cấu hình'}</span></div><div className="notice-card"><span className={`activity-icon ${pos365Result?.ok?'':'amber'}`}><Icon name={pos365Result?.ok?'check':'info'}/></span><span>{pos365Result?.ok?'Kiểm tra kết nối thành công':pos365Result?.message?'Kết quả kiểm tra POS365':pos365Status?.configured?'Đã tìm thấy cấu hình POS365 phía máy chủ':'Chưa tìm thấy đủ cấu hình POS365'}<small>{pos365Result?.message||(!pos365Status?'Chưa đọc được trạng thái từ API GEME.':pos365Status.configured?'Có thể kiểm tra đăng nhập và quyền truy cập chi nhánh POS365.':'Cần host dạng https://{mã-cửa-hàng}.pos365.vn, tài khoản quản trị và mật khẩu.')}</small>{pos365Result?.branchName&&<small>Chi nhánh nhận phiếu: {pos365Result.branchName}.</small>}{pos365Result?.ok&&pos365Result.branchCount!==undefined&&<small>Số chi nhánh trong POS365: {pos365Result.branchCount}.</small>}</span></div><div className="notice-card"><span className={`activity-icon ${pos365Status?.syncEnabled?'':'amber'}`}><Icon name={pos365Status?.syncEnabled?'check':'box'}/></span><span>Trạng thái đồng bộ<span><small>Phiếu nhập chờ/lỗi: {pos365QueueSummary?.receipts.pending ?? '—'}/{pos365QueueSummary?.receipts.failed ?? '—'}; giá chờ/lỗi: {pos365QueueSummary?.prices.pending ?? '—'}/{pos365QueueSummary?.prices.failed ?? '—'}; tồn kho sản phẩm chờ/lỗi: {pos365QueueSummary?.stocks.pending ?? '—'}/{pos365QueueSummary?.stocks.failed ?? '—'}; ảnh chờ/lỗi: {pos365QueueSummary?.images?.pending ?? '—'}/{pos365QueueSummary?.images?.failed ?? '—'}, bỏ qua SKU chưa có trên POS: {pos365QueueSummary?.images?.skipped ?? '—'}; đơn đang chờ: {pos365QueueSummary?.orders.pending ?? '—'}. Đồng bộ đơn GEME → POS: {pos365Status?.orderSyncEnabled?'Đang bật':'Đã tắt'}.</small><small>Đơn cần cấu hình thanh toán: {pos365QueueSummary?.orders.blocked ?? '—'}; đơn đã đồng bộ: {pos365QueueSummary?.orders.synced ?? '—'}.</small><small>Đơn chuyển khoản, MoMo hoặc thẻ đã thanh toán cần khai báo mã tài khoản POS365 tương ứng trên backend.</small></span></span></div>{pos365Status?.mediaPublicUrlConfigured===false&&<div className="notice-card"><span className="activity-icon amber"><Icon name="info"/></span><span>Thiếu cổng ảnh công khai<small>Triển khai Worker tại outputs/geme-media-worker, lấy URL HTTPS workers.dev do Wrangler cấp và đặt vào MEDIA_PUBLIC_BASE_URL trên backend (Worker chỉ phục vụ ảnh trong media/; giữ bucket R2 riêng tư). Khởi động lại API rồi nhấn “Đồng bộ ảnh sản phẩm” để thử lại ảnh theo SKU.</small></span></div>}<div className="pos365-actions"><span className="muted">Ảnh GEME được thêm/cập nhật/xóa sẽ đồng bộ theo SKU; ảnh POS không do GEME quản lý được giữ nguyên. Nút bên dưới đưa ảnh sản phẩm hiện có vào hàng đợi.</span><button className="button button-quiet" type="button" onClick={()=>void syncAllProductImages()} disabled={!pos365Status?.syncEnabled||pos365ImageSyncing}>{pos365ImageSyncing?'Đang xếp hàng ảnh…':'Đồng bộ ảnh sản phẩm'}</button><button className="button button-quiet" type="button" onClick={()=>void syncCurrentInventory()} disabled={!pos365Status?.syncEnabled||pos365StockSyncing}>{pos365StockSyncing?'Đang đồng bộ tồn…':'Đồng bộ tồn hiện tại'}</button><button className="button button-quiet" type="button" onClick={()=>void syncUnsentOrders().then(result=>{notify(`Đã đưa ${result.queued||0} đơn chưa đồng bộ vào hàng đợi POS365.`);return apiRequest('integrations/pos365/sync-summary');}).then(summary=>{if(summary)setPos365QueueSummary(summary as Pos365QueueSummary);}).catch((error:unknown)=>notify(error instanceof Error?error.message:'Không thể đưa đơn vào hàng đợi POS365.'))} disabled={!pos365Status?.syncEnabled||!pos365Status?.orderSyncEnabled}>{pos365Status?.orderSyncEnabled?'Đồng bộ đơn cũ':'Đồng bộ đơn đã tắt'}</button><button className="button button-primary" type="button" onClick={()=>void testPos365Connection()} disabled={pos365Checking||apiStatus!=='connected'}>{pos365Checking?'Đang kiểm tra…':'Kiểm tra kết nối'}</button></div><p className="receipt-zero-stock-password-note">Mã hàng tồn 0 cần được thêm tại Quản lý tồn kho → Nhập hàng để có lịch sử phiếu và xác thực Admin.</p></section></div>;


  return <div className="app-shell"><aside className={`sidebar ${menuOpen?'open':''}`}><a className="brand" href="#tong-quan" onClick={()=>go('overview')}><span className="brand-word">G E M E</span><span className="brand-caption">SILVER &amp; GEMSTONE JEWELRY</span></a><nav className="side-nav" aria-label="Điều hướng quản trị">{visibleMenu.map((item, index) => {
  const active = view === item.key || (item.key === 'orders' && view === 'orderCreate') || (item.key === 'shopee' && view === 'shopeeOrders') || (item.key === 'products' && (view === 'productCreate' || view === 'categories' || view === 'materials' || view === 'pricing')) || (item.key === 'promotions' && view === 'promotionCreate') || (item.key === 'reports' && (view === 'revenue' || view === 'profit')) || (item.key === 'inventory' && (view === 'inventoryInbound' || view === 'inventoryOutbound' || view === 'inventoryHistory' || view === 'inventoryReceipts'));
  const toggleSubmenu = () => setExpandedMenus((current) => ({ ...current, [item.key]: !current[item.key] }));
  const openSubmenu = () => setExpandedMenus((current) => ({ ...current, [item.key]: true }));
  return <div className="nav-group-wrap" key={item.key}>{visibleMenu[index - 1]?.section !== item.section && <div className="nav-section-label">{item.section}</div>}<div className="nav-group">
    {item.chevron ? <div className={`nav-item nav-item-split ${active ? 'active' : ''}`}>
      <span className="nav-icon"><Icon name={item.icon}/></span>
      <button type="button" className="nav-main-link" onClick={() => { go(item.key); openSubmenu(); }}>{item.label}</button>
      {item.badge && <b className="nav-badge">{item.badge}</b>}
      <button type="button" className="nav-chevron nav-chevron-action" aria-label={expandedMenus[item.key] ? `Thu gọn menu ${item.label}` : `Mở menu ${item.label}`} title="Hiện menu con" aria-expanded={!!expandedMenus[item.key]} onClick={toggleSubmenu}><Icon name="chevron"/></button>
    </div> : <button className={`nav-item ${active ? 'active' : ''}`} onClick={() => go(item.key)}><span className="nav-icon"><Icon name={item.icon}/></span><span>{item.label}</span>{item.badge && <b className="nav-badge">{item.badge}</b>}</button>}
    {item.key === 'orders' && expandedMenus.orders === true && canOpenAdminView(adminPermissions,'orderCreate') && <div className="nav-submenu"><button className={view === 'orderCreate' ? 'active' : ''} onClick={() => go('orderCreate')}>Tạo đơn hàng</button></div>}
    {item.key === 'products' && expandedMenus.products === true && <div className="nav-submenu">{canOpenAdminView(adminPermissions,'products')&&<button className={view === 'products' ? 'active' : ''} onClick={() => go('products')}>Tất cả sản phẩm</button>}{canOpenAdminView(adminPermissions,'productCreate')&&<button className={view === 'productCreate' ? 'active' : ''} onClick={openProductCreate}>Thêm sản phẩm</button>}{canOpenAdminView(adminPermissions,'pricing')&&<button className={view === 'pricing' ? 'active' : ''} onClick={() => go('pricing')}>Hồ sơ giá</button>}{canOpenAdminView(adminPermissions,'categories')&&<button className={view === 'categories' ? 'active' : ''} onClick={() => go('categories')}>Danh mục</button>}{canOpenAdminView(adminPermissions,'materials')&&<button className={view === 'materials' ? 'active' : ''} onClick={() => go('materials')}>Loại đá</button>}{canOpenAdminView(adminPermissions,'collections')&&<button className={view === 'collections' ? 'active' : ''} onClick={() => go('collections')}>Collection Studio</button>}</div>}
    {item.key === 'promotions' && expandedMenus.promotions === true && <div className="nav-submenu">{canOpenAdminView(adminPermissions,'promotions')&&<button className={view === 'promotions' ? 'active' : ''} onClick={() => go('promotions')}>Tất cả khuyến mãi</button>}{canOpenAdminView(adminPermissions,'promotionCreate')&&<button className={view === 'promotionCreate' ? 'active' : ''} onClick={() => go('promotionCreate')}>Tạo khuyến mãi</button>}</div>}
    {item.key === 'posts' && expandedMenus.posts === true && <div className="nav-submenu"><button className={view === 'posts' ? 'active' : ''} onClick={() => go('posts')}>Tất cả bài viết</button></div>}
    {item.key === 'inventory' && expandedMenus.inventory === true && <div className="nav-submenu">{canOpenAdminView(adminPermissions,'inventory')&&<button className={view === 'inventory' ? 'active' : ''} onClick={() => go('inventory')}>Tồn kho sản phẩm</button>}{canOpenAdminView(adminPermissions,'inventoryInbound')&&<button className={view === 'inventoryInbound' ? 'active' : ''} onClick={() => go('inventoryInbound')}>Nhập hàng</button>}{canOpenAdminView(adminPermissions,'inventoryOutbound')&&<button className={view === 'inventoryOutbound' ? 'active' : ''} onClick={() => go('inventoryOutbound')}>Xuất kho</button>}{canOpenAdminView(adminPermissions,'inventoryReceipts')&&<button className={view === 'inventoryReceipts' ? 'active' : ''} onClick={() => go('inventoryReceipts')}>Phiếu nhập</button>}{canOpenAdminView(adminPermissions,'inventoryHistory')&&<button className={view === 'inventoryHistory' ? 'active' : ''} onClick={() => go('inventoryHistory')}>Lịch sử tồn kho</button>}</div>}
    {item.key === 'reports' && expandedMenus.reports === true && <div className="nav-submenu">{canOpenAdminView(adminPermissions,'reports')&&<button className={view === 'reports' ? 'active' : ''} onClick={() => go('reports')}>Tổng quan báo cáo</button>}{canOpenAdminView(adminPermissions,'revenue')&&<button className={view === 'revenue' ? 'active' : ''} onClick={() => go('revenue')}>Doanh thu</button>}{canOpenAdminView(adminPermissions,'profit')&&<button className={view === 'profit' ? 'active' : ''} onClick={() => go('profit')}>Lợi nhuận sau giá nhập</button>}</div>}
  </div></div>;
})}</nav><div className="sidebar-bottom"><div className="service-status"><i/> <span>{apiStatus==="offline"?"Đang offline":apiStatus==="connected"?"Website đang hoạt động":"Đang kết nối"}</span></div><a href="https://geme.vn" target="_blank" rel="noreferrer">Xem website <Icon name="arrow"/></a></div></aside><main className="workspace"><header className="topbar"><button className="mobile-menu icon-button" onClick={()=>setMenuOpen(v=>!v)} aria-label="Mở menu"><Icon name="menu"/></button><AdminGlobalSearch request={apiRequest} onSelect={openGlobalSearchResult}/><div className="topbar-actions"><div className="notification-wrap"><button className="icon-button notification-button" onClick={()=>{const open=!notificationOpen;setNotificationOpen(open);if(open)void refreshNotifications();}} aria-label="Thông báo" aria-expanded={notificationOpen}><Icon name="bell"/>{unreadNotificationCount>0&&<span className="notification-count">{unreadNotificationCount>99?'99+':unreadNotificationCount}</span>}</button>{notificationOpen&&<section className="notification-popover" role="dialog" aria-label="Thông báo quản trị"><header className="notification-popover-header"><strong>Thông báo</strong><div>{unreadNotificationCount>0&&<button type="button" onClick={()=>void markAllNotificationsRead()} disabled={notificationLoading}>{notificationLoading?'Đang cập nhật…':'Đánh dấu đã đọc'}</button>}<button type="button" className="notification-close" onClick={()=>setNotificationOpen(false)} aria-label="Đóng"><Icon name="close"/></button></div></header><div className="notification-list">{notificationError?<p className="notification-empty">{notificationError}</p>:notifications.length?notifications.map(item=><button type="button" key={item.id} className={`notification-item ${item.readAt?'is-read':'is-unread'}`} onClick={()=>void handleNotificationClick(item)}><span className={`notification-item-icon ${item.type==='CUSTOMER_REGISTERED'?'is-customer':''}`}><Icon name={item.type==='CUSTOMER_REGISTERED'?'users':'bag'}/></span><span className="notification-item-copy"><strong>{item.title}</strong><span>{item.message}</span><small>{new Date(item.createdAt).toLocaleString('vi-VN')}</small></span>{!item.readAt&&<i aria-label="Chưa đọc"/>}</button>):<p className="notification-empty">Chưa có sự kiện mới.</p>}</div></section>}</div><button className="admin-profile" onClick={()=>{void lockOfflinePos().catch(()=>undefined).finally(()=>{navigator.serviceWorker?.controller?.postMessage({type:'GEME_ADMIN_LOGOUT'});void fetch(adminPath('/api/admin/auth/logout'),{method:'POST'}).finally(()=>window.location.assign(adminPath('/login')));});}}><span className="avatar"><Icon name="person"/></span><strong>Admin</strong><Icon name="chevron"/></button></div></header><div className="page-content">{!adminPermissionsLoaded?<div className="workspace-loading" role="status">Đang kiểm tra quyền truy cập…</div>:!canOpenAdminView(adminPermissions,view)?<div className="workspace-loading" role="alert">Tài khoản chưa được cấp quyền mở trang này.</div>:apiStatus==='offline'&&(view!=='orderCreate'||!offlinePosAuthorized||!offlineSnapshot)?<div className="offline-pos-blocked" role="alert"><strong>Thiết bị này chưa được cấp quyền làm POS offline.</strong><p>Chỉ POS được cấp quyền và có danh mục hoàn chỉnh mới dùng được khi mất mạng. <a href={adminPath('/pos-offline')}>Mở POS offline</a></p></div>:<>{apiStatus==='offline'&&view!=='banners'&&view!=='orders'&&view!=='products'&&view!=='accessories'&&view!=='productCreate'&&view!=='categories'&&view!=='materials'&&view!=='customers'&&view!=='promotions'&&view!=='promotionCreate'&&view!=='posts'&&view!=='blogEditor'&&view!=='reports'&&view!=='revenue'&&view!=='inventory'&&view!=='inventoryInbound'&&view!=='inventoryOutbound'&&view!=='inventoryHistory'&&view!=='inventoryReceipts'&&view!=='contacts'&&view!=='calendar'&&view!=='profit'&&view!=='marketing'&&view!=='policies'&&<div className="demo-notice"><Icon name="info"/>Chưa kết nối dữ liệu backend. Các danh sách sẽ hiển thị khi có dữ liệu.</div>}{view==='warranty'?<WarrantyWorkspace request={apiRequest} canManage={adminPermissions.includes('returns.manage')} onNotify={notify}/>:view==='returns'?<ReturnsWorkspace request={apiRequest} permissions={adminPermissions} onNotify={notify}/>:view==='reviews'?<ProductReviewsWorkspace request={apiRequest} canManage={adminPermissions.includes('reviews.manage')} onNotify={notify}/>:view==='loyalty'?<LoyaltyWorkspace request={apiRequest} canManage={adminPermissions.includes('customers.write')} onNotify={notify}/>:view==='operations'?<OperationsWorkspace request={apiRequest} permissions={adminPermissions}/>:view==='marketing'?<MarketingWorkspace request={apiRequest} canManage={adminPermissions.includes('marketing.manage')}/>:view==='googleAds'?<GoogleAdsWorkspace request={apiRequest} canManage={adminPermissions.includes('googleAds.manage')}/>:view==='gmc'?<MerchantWorkspace request={apiRequest} permissions={adminPermissions}/>:view==='metaAds'?<AdsReportingWorkspace platform="meta-ads" request={apiRequest}/>:view==='chatgptAds'?<ChatgptAdsWorkspace request={apiRequest} canManage={adminPermissions.includes('chatgptAds.manage')} canManageSensitive={adminPermissions.includes('chatgptAds.sensitive.manage')} canManageBilling={adminPermissions.includes('chatgptAds.billing.manage')}/>:view==='access'?<AccessWorkspace request={apiRequest}/>:view==='contacts'?<ContactInquiriesWorkspace request={apiRequest} canManage={adminPermissions.includes('contacts.manage')}/>:view==='gmail'?<GmailWorkspace request={apiRequest}/>:view==='shopee'?<ShopeeWorkspace/>:view==='shopeeOrders'?<ShopeeWorkspace initialTab="orders"/>:view==='social'?<SocialWorkspace/>:view==='banners'?<BannerFooterWorkspace onNotify={notify}/>:view==='policies'?<PolicyWorkspace request={apiRequest} onNotify={notify}/>:(view==='orders'||view==='orderCreate')?ordersPage():view==='shipping'?<><PageTitle view="shipping"/><ShippingWorkspace orders={data.orders} onOpenOrder={openShippingOrder} request={apiRequest}/></>:view==='pricing'?<PriceProfileWorkspace products={data.products} categories={data.categories} materials={data.materials} onSave={persistPriceProfile} onNotify={notify} onSyncAll={syncAllPrices} onRefresh={reloadProducts} onCheckSyncStatus={checkPriceSyncStatuses}/>:view==='productCreate'?(adminPermissionsLoaded&&adminPermissions.includes('catalog.write'))?<ProductCreatePage request={apiRequest} products={data.products} categories={data.categories} materials={data.materials} initialCategory={productCategoryPreset} onLoadDetails={loadProductDetails} onBack={backFromProductCreate} onNotify={notify} onSave={async(created,publish)=>{const saved=await persistProduct(created,publish);setProductCategoryPreset(undefined);setView('products');setMenuOpen(false);notify(publish?`Đã đăng ${saved.id} với ${saved.gallery?.length??0} ảnh.`:`Đã lưu nháp ${saved.id} với ${saved.gallery?.length??0} ảnh.`);}}/>:<div className="workspace-loading">{adminPermissionsLoaded?'Tài khoản chưa được cấp quyền tạo sản phẩm.':'Đang kiểm tra quyền truy cập…'}</div>:view==='materials'?<MaterialsWorkspace materials={data.materials} categories={data.categories} onChange={(materials)=>setData(old=>({...old,materials}))} onPersist={persistMaterial} onSaveCategories={(nextCategories)=>persistCollection('categories',data.categories,nextCategories) as Promise<AdminCategory[]>} onDeleteCategory={deleteCategory} syncStatus={catalogSyncStatus} onNotify={notify}/>:view==='categories'?<CategoriesWorkspace categories={data.categories} onSave={(categories)=>persistCollection('categories',data.categories,categories) as Promise<AdminCategory[]>} onDelete={deleteCategory} onNotify={notify} onCreateProduct={requestProductCreate}/>:view==='promotionCreate'?<PromotionCreateWorkspace products={data.products} categories={data.categories} existingCodes={data.promotions.map((promotion)=>String(promotion.code||''))} onBack={()=>go('promotions')} onSave={async(promotion)=>{const saved=await apiRequest('promotions','POST',toApiPromotion(promotion)) as Row;const mapped=fromApiPromotion(saved);setData(old=>({...old,promotions:[mapped,...old.promotions]}));setView('promotions');setMenuOpen(false);window.scrollTo({top:0,behavior:'smooth'});notify('Đã lưu khuyến mãi vào database.');}}/>:view==='profit'?<ProfitReportWorkspace request={apiRequest}/>:view==='calendar'?<CalendarWorkspace request={apiRequest} canManage={adminPermissions.includes('calendar.manage')}/>:view==='revenue'?<RevenueWorkspace report={dashboardReport} loading={dashboardReportStatus==="loading"}/>:view==='reports'?<ReportsWorkspace request={apiRequest}/>:view==='blogEditor'?<BlogEditorPage post={blogPostDraft} categories={blogCategories} onBack={()=>go('posts')} onSave={saveBlogPost} onSaveCategory={saveBlogCategory} onNotify={notify}/>:view==='posts'?<BlogWorkspace posts={data.posts} categories={blogCategories} onCreate={()=>openBlogEditor()} onEdit={(post)=>openBlogEditor(post)} onDelete={async(post)=>{if(!post.apiId)throw new Error('Không tìm thấy mã bài viết trong API.');await apiRequest(`blog/${encodeURIComponent(String(post.apiId))}`,'DELETE');setData(old=>({...old,posts:old.posts.filter((item)=>item.apiId!==post.apiId)}));notify('Đã xóa bài viết khỏi database.');}} onNotify={notify}/>:view==='promotions'?<PromotionsWorkspace request={apiRequest} mapPromotion={fromApiPromotion} onCreate={()=>go('promotionCreate')} onPersist={async(promotion)=>{const id=promotion.apiId?encodeURIComponent(String(promotion.apiId)):'';const saved=await apiRequest(id?'promotions/'+id:'promotions',id?'PATCH':'POST',toApiPromotion(promotion)) as Row;const mapped=fromApiPromotion(saved) as typeof promotion;setData(old=>({...old,promotions:id?old.promotions.map(item=>item.apiId===mapped.apiId?mapped:item):[mapped,...old.promotions]}));return mapped;}} onNotify={notify}/>:view==='inventory'||view==='inventoryInbound'||view==='inventoryOutbound'||view==='inventoryHistory'||view==='inventoryReceipts'?<InventoryWorkspace categories={data.categories} materials={data.materials} initialTab={view==='inventoryInbound'?'inbound':view==='inventoryOutbound'?'outbound':view==='inventoryHistory'?'history':view==='inventoryReceipts'?'receipts':'stock'} onNavigate={(tab:InventoryTab)=>go(tab==='inbound'?'inventoryInbound':tab==='outbound'?'inventoryOutbound':tab==='history'?'inventoryHistory':tab==='receipts'?'inventoryReceipts':'inventory')} onNotify={notify} onCategoryCreated={(category)=>setData(old=>({...old,categories:old.categories.some((item)=>item.id===category.id)?old.categories.map((item)=>item.id===category.id?category:item):[...old.categories,category]}))}/>:<>{view!=='products'&&view!=='accessories'&&view!=='customers'&&view!=='collections'&&<PageTitle view={view}>{(view==='overview')&&<button className="date-control" onClick={()=>notify('Bộ lọc ngày sẽ sử dụng API khi backend được kết nối.')}><Icon name="calendar"/><span>Chọn khoảng thời gian</span><Icon name="chevron"/></button>}</PageTitle>}{view==='collections'?<CollectionStudio permissions={adminPermissions} notify={notify}/>:view==='overview'?dashboard():view==='settings'?settings():view==='customers'?<CustomersWorkspace request={apiRequest} canCreateOrder={adminPermissions.includes("orders.write")} onCreateOrder={(customer)=>{if(!canOpenAdminView(adminPermissions,"orderCreate"))return;go("orderCreate");setOrderCustomer(customer);}} initialSelectedId={searchTarget?.type==='customer'?searchTarget.id:undefined} customers={data.customers} onAdd={()=>openForm('customers')} onNotify={notify}/>:(view==='products'||view==='accessories')?<ProductsWorkspace initialSelectedId={searchTarget?.type==='product'?searchTarget.id:undefined} initialCatalogKind={view==='accessories'?'Vật phẩm':undefined} products={data.products} categories={data.categories} materials={data.materials} request={apiRequest} permissions={adminPermissions} isAdmin={isAdminRole} onAdd={openProductCreate} onSave={persistProduct} onDelete={deleteProduct} onSetNewLabel={setProductNewLabel} onAssignProductGroup={assignProductStoneGroup} onSetPublication={setProductPublication} onNotify={notify} onLoadDetails={loadProductDetails}/>:tablePanel(view)}</>}</>}</div></main>{todayEvents.length>0&&<TodayEventsModal events={todayEvents} date={todayEventsDate} onClose={()=>setTodayEvents([])}/>}{uploadProgress&&<div className="toast show" role="status">Đang tải ảnh {uploadProgress.done}/{uploadProgress.total}…</div>}{toast&&<div className="toast show" role="status">{toast}</div>}{formView&&<div className="dialog-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)closeForm();}}><section className="edit-dialog" role="dialog" aria-modal="true" aria-labelledby="dialogTitle"><div className="dialog-heading"><div><span className="eyebrow">GEME ADMIN</span><h2 id="dialogTitle">{editing?'Sửa':'Thêm'} {viewMeta[formView].title.toLocaleLowerCase('vi')}</h2></div><button className="icon-button dialog-close" onClick={closeForm} aria-label="Đóng"><Icon name="close"/></button></div><form onSubmit={saveForm}><div className="dialog-fields">{fieldDefs[formView].map(field=><div className="field" key={field.key}><label htmlFor={`admin-${field.key}`}>{field.label}</label><input id={`admin-${field.key}`} name={field.key} type={field.type|| (field.numeric?'number':'text')} min={field.numeric?0:undefined} value={draft[field.key]||''} readOnly={field.key==='id'&&!!editing} onChange={e=>setDraft(old=>({...old,[field.key]:e.target.value}))} required/></div>)}</div><div className="dialog-actions"><button type="button" className="button button-quiet" onClick={closeForm}>Hủy</button><button className="button button-primary" type="submit">Lưu thông tin</button></div></form></section></div>}{paymentQrOrderId&&<OrderPaymentQrModal key={paymentQrOrderId} orderId={paymentQrOrderId} onClose={()=>setPaymentQrOrderId(null)} onChange={handleOrderQrChange}/>} {selectedReceiptOrder && <OrderReceiptModal order={selectedReceiptOrder} onClose={()=>setReceiptOrderId("")}/>}</div>;
}
function Activity({icon,tone,children}:{icon:string;tone?:string;children:React.ReactNode}){return <div className="activity-item"><span className={`activity-icon ${tone||''}`}><Icon name={icon}/></span><span className="activity-text">{children}</span></div>;}
