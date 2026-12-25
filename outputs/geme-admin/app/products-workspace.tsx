"use client";

import { JewelryDimensions } from "./jewelry-dimensions";
import { JewelryProductMetadata } from "./jewelry-product-metadata";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useUnsavedChanges } from "../lib/use-unsaved-changes";
import type { AdminCategory } from "./categories-workspace";
import type { MaterialOption } from "./materials-workspace";
import { uploadProductImage, uploadProductVideo, MAX_PRODUCT_IMAGES, MAX_VARIANT_MEDIA_ITEMS, parsePriceInput } from "./product-images";
import { TechnicalImagePicker } from "./technical-image-picker";
import NewArrivalsAdminWorkspace, { type AdminJewelryStoneGroup } from "./new-arrivals-admin-workspace";
import { categoryAncestors, normalizeProductSearch, productMatchesCategory } from "./product-category-filter";

export type AdminProduct = {
  id: string;
  apiId?: string;
  detailsLoaded?: boolean;
  detailsMissing?: string[];
  contentQuality?: { missingImage: boolean; missingPrice: boolean; missingDescription: boolean };
  name: string;
  price: number;
  sold: number;
  revenue: number;
  stock: number;
  stockKg?: number;
  sphereQuality?: string | null;
  sphereItems?: Array<{ id: string; label?: string | null; weightKg: number; price: number; imageUrls?: string[]; status: string; sortOrder?: number }>;
  status: string;
  isNew?: boolean;
  newLabelActive?: boolean;
  newUntil?: string | null;
  firstPublishedAt?: string | null;
  publicationHistoryKnown?: boolean;
  jewelryStoneGroupId?: string | null;
  jewelryStoneGroup?: Pick<AdminJewelryStoneGroup, "id" | "slug" | "name" | "active"> | null;
  isPremiumGemstone?: boolean;
  productType?: "Trang sức" | "Đá quý" | "Vật phẩm";
  category?: string;
  categoryId?: string;
  categoryParentId?: string;
  materialOptionId?: string;
  metalMaterial?: string | null;
  stoneShape?: string | null;
  gemstoneTypeId?: string;
  categoryPricingMode?: "FIXED" | "QUALITY" | "QUALITY_AND_BEAD_SIZE" | "GEMSTONE_SIZE" | "GEMSTONE_CARAT" | "GEMSTONE_CARAT_AND_QUALITY";
  subcategory?: string;
  stoneFilterKey?: string;
  qualityGrades?: string[];
  beadSizes?: string[];
  priceVariants?: ProductPriceVariant[];
  originalPrice?: number;
  description?: string;
  fullDescription?: string;
  image?: string;
  gallery?: string[];
  coverVideoUrl?: string;
  technicalImage?: string;
  technicalVideo?: string;
  weightGrams?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  rating?: number;
  reviews?: number;
  seoTitle?: string;
  seoDescription?: string;
  pos365PriceSyncStatus?: string | null;
  pos365PriceSyncError?: string | null;
  pos365PriceSyncedAt?: string | null;
};

export type ProductPriceVariant = {
  id?: string;
  sku?: string | null;
  quality: string;
  shape?: string | null;
  beadSize?: string;
  carat?: number | string | null;
  gemstoneQuality?: string | null;
  price: number;
  originalPrice?: number;
  stock: number;
  imageUrls?: string[];
  videoUrl?: string | null;
};

type Props = {
  initialSelectedId?: string;
  products: AdminProduct[];
  onSave: (product: AdminProduct) => Promise<AdminProduct>;
  onDelete: (product: AdminProduct) => Promise<void>;
  onAdd: () => void;
  onNotify: (message: string) => void;
  categories: AdminCategory[];
  materials: MaterialOption[];
  request: (path: string, method?: string, body?: unknown) => Promise<any>;
  onLoadDetails: (apiId: string) => Promise<AdminProduct | void>;
  permissions: string[];
  isAdmin?: boolean;
  onSetNewLabel: (product: AdminProduct, isNew: boolean, newUntil?: string | null) => Promise<AdminProduct>;
  onAssignProductGroup: (product: AdminProduct, groupId: string | null) => Promise<void>;
  onSetPublication: (product: AdminProduct, status: "ACTIVE" | "HIDDEN", reason: string) => Promise<AdminProduct>;
  initialCatalogKind?: "Trang sức" | "Đá quý" | "Vật phẩm";
};

const PRODUCT_PAGE_SIZE = 50;

const qualityPricing = (mode?: AdminProduct["categoryPricingMode"]) => mode === "QUALITY" || mode === "QUALITY_AND_BEAD_SIZE" || mode === "GEMSTONE_SIZE" || mode === "GEMSTONE_CARAT" || mode === "GEMSTONE_CARAT_AND_QUALITY";

const iconPaths: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
  gem: '<path d="M6 3h12l4 6-10 12L2 9zM2 9h20M8 3l4 18 4-18"/>',
  bag: '<rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 6V4a4 4 0 0 1 8 0v2"/>',
  upload: '<path d="M12 16V4m0 0L7 9m5-5 5 5M4 16v4h16v-4"/>',
  download: '<path d="M12 4v12m0 0 5-5m-5 5-5-5M4 17v3h16v-3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  edit: '<path d="m4 16.5-.8 4.3 4.3-.8L20 7.5 16.5 4 4 16.5Z"/><path d="m14.8 5.7 3.5 3.5"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  eyeOff: '<path d="m3 3 18 18"/><path d="M10.6 10.6a2 2 0 0 0 2.8 2.8"/><path d="M9.9 5.2A10.7 10.7 0 0 1 12 5c6.5 0 10 7 10 7a16 16 0 0 1-3 3.9M6.2 6.2C3.4 8.1 2 12 2 12s3.5 7 10 7c1.3 0 2.4-.3 3.4-.7"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5M3 16l9 5 9-5"/>',
  code: '<path d="m8 8-4 4 4 4m8-8 4 4-4 4m-3-11-2 14"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  reset: '<path d="M3 12a9 9 0 0 1 15-6l2 2m1-5v5h-5M21 12a9 9 0 0 1-15 6l-2-2m-1 5v-5h5"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2m3 0-1 15H6L5 6m4 4v7m6-7v7"/>',
};

function Icon({ name }: { name: string }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: iconPaths[name] ?? iconPaths.gem }} />;
}

function money(value: number) {
  return `${new Intl.NumberFormat("vi-VN").format(value)} ₫`;
}

function productPriceLabel(product: AdminProduct) {
  if (product.isPremiumGemstone) return "Liên hệ";
  const itemPrices = (product.sphereItems || []).map((item) => Number(item.price) || 0).filter((price) => price > 0);
  if (product.sphereItems?.length) return itemPrices.length ? `Từ ${money(Math.min(...itemPrices))}` : "Chưa có giá";
  return money(product.price);
}

function toHcmDateTimeLocal(value?: string | null) {
  if (!value) return "";
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? new Date(timestamp + 7 * 60 * 60 * 1000).toISOString().slice(0, 16) : "";
}

function Status({ children }: { children: string }) {
  const tone = children === "Đang hoạt động" ? "green" : children === "Tạm ẩn" || children === "Bản nháp" ? "muted" : "red";
  return <span className={`product-status ${tone}`}><i />{children}</span>;
}

const tabs = [
  { key: "basic", label: "Thông tin cơ bản", icon: "edit" },
  { key: "variants", label: "Biến thể & Giá", icon: "layers" },
  { key: "images", label: "Hình ảnh", icon: "image" },
  { key: "seo", label: "SEO", icon: "code" },
  { key: "history", label: "Lịch sử", icon: "clock" },
];

export default function ProductsWorkspace({ products: cachedProducts, categories: categoryRecords, materials, request, onSave, onDelete, onAdd, onNotify, onLoadDetails, permissions, isAdmin = false, onSetNewLabel, onAssignProductGroup, onSetPublication, initialCatalogKind, initialSelectedId }: Props) {
  const canFullCatalog = isAdmin || permissions.includes("catalog.write");
  const canEditContent = canFullCatalog || permissions.includes("catalog.content.write");
  const canEditPrice = canFullCatalog || permissions.includes("catalog.price.write");
  // Show the action to authenticated Admin roles even if a stale API response
  // omits its permission list. The status endpoint remains the authority and
  // enforces catalog.publish before making any change.
  const canPublish = isAdmin || canFullCatalog || permissions.includes("catalog.publish");
  const canManageNewArrivals = isAdmin || permissions.includes("catalog.write") || permissions.includes("settings.manage");
  const canDelete = (canFullCatalog || permissions.includes("catalog.delete")) && permissions.includes("integrations.manage");
  const defaultCatalogKind = initialCatalogKind ?? "Trang sức";
  const [pageProducts,setPageProducts]=useState<AdminProduct[]>([]);
  const [detailProducts,setDetailProducts]=useState<Record<string,AdminProduct>>({});
  const [pageTotal,setPageTotal]=useState(0);
  const [pageCounts,setPageCounts]=useState<{kind:string;status:string;_count:{_all:number}}[]>([]);
  const [emptyCounts,setEmptyCounts]=useState<{kind:string;_count:{_all:number}}[]>([]);
  const [typeOptions,setTypeOptions]=useState<{key:string;label:string}[]>([]);
  const [pageLoading,setPageLoading]=useState(false);
  const [pageError,setPageError]=useState("");
  const [pageRevision,setPageRevision]=useState(0);
  const [exporting,setExporting]=useState(false);
  const cancelExport=useRef(false);
  const cachedByApiId=useMemo(()=>new Map(cachedProducts.filter(p=>p.apiId&&p.detailsLoaded).map(p=>[p.apiId,p])),[cachedProducts]);
  const products=useMemo(()=>pageProducts.map(item=>cachedByApiId.get(item.apiId)||detailProducts[item.id]||item),
    [pageProducts,cachedByApiId,detailProducts]);
  const refreshProductPage=(saved?:AdminProduct)=>{
    if(saved){
      setPageProducts(rows=>rows.map(row=>row.apiId===saved.apiId?saved:row));
      setDetailProducts(rows=>{const next={...rows};delete next[saved.id];return next;});
    }
    setPageRevision(n=>n+1);
  };
  const [catalogKind, setCatalogKind] = useState<"Trang sức" | "Đá quý" | "Vật phẩm">(defaultCatalogKind);
  const [selectedId, setSelectedId] = useState(products.find((item) => item.productType === defaultCatalogKind)?.id ?? "");
  const [activeTab, setActiveTab] = useState("basic");
  const [imageIndex, setImageIndex] = useState(0);
  const [draft, setDraft] = useState<Partial<AdminProduct>>({});
  useUnsavedChanges(Object.keys(draft).length > 0);
  const [search, setSearch] = useState("");
  const deferredSearch = useDeferredValue(search);
  const [page, setPage] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [contentFilter, setContentFilter] = useState<"" | "image" | "price" | "description">("");
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const checkedIdSet = useMemo(() => new Set(checkedIds), [checkedIds]);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadingCoverVideo, setUploadingCoverVideo] = useState(false);
  const [uploadingTechnicalImage, setUploadingTechnicalImage] = useState(false);
  const [uploadingTechnicalVideo, setUploadingTechnicalVideo] = useState(false);
  const [uploadingVariantMedia, setUploadingVariantMedia] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [busyActionId, setBusyActionId] = useState("");
  const [previewVariantImage, setPreviewVariantImage] = useState<{ src: string; alt: string } | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState("");
  const [detailsRetry, setDetailsRetry] = useState(0);
  const [stoneGroups, setStoneGroups] = useState<AdminJewelryStoneGroup[]>([]);
  const [stoneGroupWorkspaceOpen, setStoneGroupWorkspaceOpen] = useState(false);
  const [savingStoneGroup, setSavingStoneGroup] = useState(false);
  const [invalidDimensions, setInvalidDimensions] = useState<Record<string, boolean>>({});
  useEffect(()=>{
    let timer=0;
    const changed=(event:Event)=>{
      const id=(event as CustomEvent<string|undefined>).detail;
      if(id)setDetailProducts(old=>Object.fromEntries(Object.entries(old).filter(([,p])=>p.apiId!==id)));
      else setDetailProducts({});
      window.clearTimeout(timer);timer=window.setTimeout(()=>setPageRevision(n=>n+1),200);
    };
    window.addEventListener("geme:admin-product-changed",changed);
    return()=>{window.removeEventListener("geme:admin-product-changed",changed);window.clearTimeout(timer);};
  },[]);
  useEffect(()=>{
    let active=true;
    setPageLoading(true);setPageError("");
    const timer=window.setTimeout(()=>{
      const params=new URLSearchParams({page:String(page+1),pageSize:String(PRODUCT_PAGE_SIZE),
        kind:catalogKind==="Trang sức"?"JEWELRY":catalogKind==="Đá quý"?"GEMSTONE":"OTHER"});
      if(deferredSearch.trim())params.set("search",deferredSearch.trim());
      if(categoryFilter.startsWith("id:"))params.set("categoryId",categoryFilter.slice(3));
      if(typeFilter.startsWith("sphere:"))params.set("sphereStoneTypeId",typeFilter.slice(7));
      if(typeFilter.startsWith("material:"))params.set("materialOptionId",typeFilter.slice(9));
      if(statusFilter==="Hết hàng")params.set("stock","out");
      else if(statusFilter)params.set("status",statusFilter==="Đang hoạt động"?"ACTIVE":statusFilter==="Tạm ẩn"?"HIDDEN":"DRAFT");
      if(contentFilter)params.set("content",contentFilter);
      void request(`admin/products/page?${params}`).then(result=>{
        if(!active)return;
        if(!Array.isArray(result?.items))throw new Error("Dữ liệu sản phẩm không hợp lệ.");
        // Mapping is shared with the other admin workspaces.
        return import("./product-api-mapper").then(({fromApiProduct})=>{
          if(!active)return;
          setPageProducts(result.items.map(fromApiProduct));setPageTotal(result.total);
          setPageCounts(result.counts||[]);setEmptyCounts(result.emptyCounts||[]);setTypeOptions(result.types||[]);
          if(page>0&&!result.items.length)setPage(Math.max(0,Math.ceil(result.total/PRODUCT_PAGE_SIZE)-1));
        });
      }).catch(error=>{if(active)setPageError(error instanceof Error?error.message:"Không tải được sản phẩm.");})
      .finally(()=>{if(active)setPageLoading(false);});
    },300);
    return()=>{active=false;window.clearTimeout(timer);};
  },[request,catalogKind,deferredSearch,categoryFilter,typeFilter,statusFilter,contentFilter,page,pageRevision]);

  useEffect(() => {
    const nextKind = initialCatalogKind ?? "Trang sức";
    setCatalogKind(nextKind);
    setPage(0);
    setCategoryFilter("");
    setTypeFilter("");
    setContentFilter("");
    setSelectedId(products.find((item) => item.productType === nextKind)?.id ?? "");
    setDraft({});
  }, [initialCatalogKind]);
  const appliedSearchTarget = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!initialSelectedId) { appliedSearchTarget.current = undefined; return; }
    if (appliedSearchTarget.current === initialSelectedId) return;
    appliedSearchTarget.current=initialSelectedId;
    let active=true;
    void onLoadDetails(initialSelectedId).then(target=>{
      if(!active||!target)return;
      setDetailProducts(old=>({...old,[target.id]:target}));
      setCatalogKind(target.productType||"Trang sức");setSelectedId(target.id);
      setSearch(target.id);setCategoryFilter("");setTypeFilter("");setStatusFilter("");setPage(0);setDraft({});
    }).catch(error=>{if(active)onNotify(error instanceof Error?error.message:"Không tải được sản phẩm.");});
    return()=>{active=false;};
  }, [initialSelectedId]);

  useEffect(() => {
    if (!canFullCatalog) return;
    let active = true;
    void request("admin/catalog/jewelry-stone-groups").then((result) => {
      if (active && Array.isArray(result?.groups)) setStoneGroups(result.groups);
    }).catch(() => { /* The group manager provides a visible retry state. */ });
    return () => { active = false; };
  }, [canFullCatalog, request]);

  useEffect(() => {
    if (!previewVariantImage) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPreviewVariantImage(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [previewVariantImage]);

  const selected = useMemo(() => products.find((product) => product.id === selectedId)||detailProducts[selectedId], [products, selectedId, detailProducts]);
  const product = selected ? { ...selected, ...draft } : undefined;
  useEffect(() => {
    if (!selectedId) {
      const firstProduct = products.find((item) => item.productType === catalogKind);
      if (firstProduct) setSelectedId(firstProduct.id);
    }
  }, [products, selectedId, catalogKind]);
  useEffect(() => {
    if (!selected?.apiId || selected.detailsLoaded) {
      setDetailsLoading(false);
      setDetailsError("");
      return;
    }
    let active = true;
    setDetailsLoading(true);
    setDetailsError("");
    void onLoadDetails(selected.apiId).then((loaded) => {
      if(active&&loaded)setDetailProducts(old=>({...old,[loaded.id]:loaded}));
    }).catch((error) => {
      if (active) setDetailsError(error instanceof Error ? error.message : "Không tải được chi tiết sản phẩm.");
    }).finally(() => {
      if (active) setDetailsLoading(false);
    });
    return () => { active = false; };
  }, [selected?.apiId, selected?.detailsLoaded, detailsRetry, onLoadDetails]);
  const isGemstone = product?.productType === "Đá quý";
  const categoryKind = product?.productType;
  const selectedCategory = product && (product.productType === "Đá quý"
    ? categoryRecords.find((item) => item.id === product.gemstoneTypeId) ?? categoryRecords.find((item) => item.id === product.categoryId)
    : categoryRecords.find((item) => item.id === product.categoryId) ?? categoryRecords.find((item) => item.kind === categoryKind && item.name === product.category));
  const gemstoneTypes = categoryRecords.filter((item) => item.kind === "Đá quý" && item.level === 2 && item.status === "Hoạt động");
  const pricingMode = product?.categoryPricingMode ?? selectedCategory?.pricingMode ?? (isGemstone ? "GEMSTONE_SIZE" : "FIXED");
  const usesQualityPricing = qualityPricing(pricingMode);
  const productRoot = categoryRecords.find((item) => !item.parentId && item.kind === categoryKind && (product?.productType !== "Vật phẩm" || item.slug === "vat-pham"));
  const isWithinProductRoot = (category: AdminCategory) => {
    if (!productRoot) return false;
    let parentId = category.parentId;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      if (parentId === productRoot.id) return true;
      seen.add(parentId);
      parentId = categoryRecords.find((item) => item.id === parentId)?.parentId;
    }
    return false;
  };
  const productCategories = isGemstone
    ? gemstoneTypes
    : categoryRecords.filter((item) => item.kind === categoryKind && item.parentId && item.status === "Hoạt động" && item.usage !== "stone" && (item.level ?? 2) > 1 && isWithinProductRoot(item));
  const materialCategoryId = product?.categoryId || selectedCategory?.id;
  const isApplicableMaterial = (item: MaterialOption) => item.id === product?.materialOptionId || !Array.isArray(item.appliedCategoryIds) || !materialCategoryId || item.appliedCategoryIds.includes(materialCategoryId);
  const materialOptions = materials.filter((item) => item.scope === "Trang sức" && item.active && isApplicableMaterial(item));
  const isBangleProduct = selectedCategory?.slug === "vong-kieng";
  const categoryById = useMemo(() => new Map(categoryRecords.map((item) => [item.id, item])), [categoryRecords]);
  const categories = useMemo(() => {
    const options = categoryRecords
      .filter((item) => item.kind === catalogKind && item.parentId && item.usage !== "stone")
      .map((item) => ({
        key: `id:${item.id}`,
        label: categoryAncestors(item.id, categoryById).filter((ancestor) => ancestor.parentId).map((ancestor) => ancestor.name).join(" › "),
      }));
    const legacyNames = new Set(products.filter((item) => item.productType === catalogKind && !categoryById.has(item.categoryId || "") && item.category).map((item) => item.category!));
    return [...options, ...[...legacyNames].map((name) => ({ key: `name:${name}`, label: name }))]
      .sort((a, b) => a.label.localeCompare(b.label, "vi"));
  }, [categoryRecords, categoryById, products, catalogKind]);
  const types=typeOptions;
  const rows=products;
  const kinds:Record<string,string>={"Trang sức":"JEWELRY","Đá quý":"GEMSTONE","Vật phẩm":"OTHER"};
  const productCounts={
    jewelry:pageCounts.filter(x=>x.kind==="JEWELRY").reduce((n,x)=>n+x._count._all,0),
    gemstone:pageCounts.filter(x=>x.kind==="GEMSTONE").reduce((n,x)=>n+x._count._all,0),
    accessories:pageCounts.filter(x=>x.kind==="OTHER").reduce((n,x)=>n+x._count._all,0),
  };
  const scopedCounts=pageCounts.filter(x=>x.kind===kinds[catalogKind]);
  const catalogCounts={
    total:scopedCounts.reduce((n,x)=>n+x._count._all,0),
    active:scopedCounts.filter(x=>x.status==="ACTIVE").reduce((n,x)=>n+x._count._all,0),
    hidden:scopedCounts.filter(x=>x.status==="HIDDEN").reduce((n,x)=>n+x._count._all,0),
    outOfStock:emptyCounts.find(x=>x.kind===kinds[catalogKind])?._count._all||0,
  };
  const pageCount=Math.max(1,Math.ceil(pageTotal/PRODUCT_PAGE_SIZE));
  const currentPage=Math.min(page,pageCount-1);
  const visibleRows=rows;
  const visibleStart=pageTotal?currentPage*PRODUCT_PAGE_SIZE+1:0;
  const visibleEnd=Math.min(currentPage*PRODUCT_PAGE_SIZE+rows.length,pageTotal);
  const gallery = product?.gallery?.length ? product.gallery : product?.image ? [product.image] : [];

  const selectProduct = (id: string) => {
    if (id !== selectedId && Object.keys(draft).length && !window.confirm("Bạn có thay đổi chưa lưu. Bỏ thay đổi để chuyển sản phẩm?")) return;
    setSelectedId(id);
    setDraft({});
    setActiveTab("basic");
    setImageIndex(0);
  };
  const update = (key: keyof AdminProduct, value: string | number | boolean | string[] | ProductPriceVariant[] | null | undefined) => setDraft((old) => ({ ...old, [key]: value }));
  const cancelChanges = () => { setDraft({}); setInvalidDimensions({}); };
  const categoryTypeChanged = (value: "Trang sức" | "Đá quý" | "Vật phẩm") => {
    update("productType", value);
    update("category", "");
    update("categoryId", "");
    update("materialOptionId", "");
    if (value !== "Trang sức") { update("metalMaterial", null); update("stoneShape", null); }
    update("gemstoneTypeId", "");
    update("categoryPricingMode", value === "Đá quý" ? "QUALITY" : "FIXED");
    update("subcategory", "");
    update("qualityGrades", value === "Đá quý" ? ["A", "AA", "AAA"] : []);
    update("beadSizes", []);
  };
  const gemstoneTypeChanged = (typeId: string) => {
    const type = gemstoneTypes.find((item) => item.id === typeId);
    update("gemstoneTypeId", type?.id ?? "");
    update("subcategory", "");
    update("categoryId", type?.id ?? "");
    update("category", type?.name ?? "");
    update("materialOptionId", "");
    update("priceVariants", []);
    update("categoryPricingMode", type?.pricingMode ?? "GEMSTONE_SIZE");
  };
  const categoryChanged = (categoryId: string) => {
    setInvalidDimensions({});
    const record = productCategories.find((item) => item.id === categoryId);
    if (product?.productType === "Đá quý") { gemstoneTypeChanged(categoryId); return; }
    const mode = record?.pricingMode ?? "FIXED";
    update("categoryId", record?.id ?? "");
    update("category", record?.name ?? "");
    update("materialOptionId", "");
    update("stoneShape", null);
    update("subcategory", "");
    update("categoryPricingMode", mode);
    update("qualityGrades", qualityPricing(mode) ? (product?.qualityGrades?.length ? product.qualityGrades : ["A", "AA", "AAA"]) : []);
    update("beadSizes", mode === "QUALITY_AND_BEAD_SIZE" ? (product?.beadSizes?.length ? product.beadSizes : ["6mm", "8mm", "10mm"]) : []);
  };
  const combinationRows = (value: AdminProduct): ProductPriceVariant[] => {
    return value.priceVariants ?? [];
  };
  const updatePriceVariant = (variant: ProductPriceVariant, key: "price", value: number) => {
    if (!product) return;
    const keyOf = (item: ProductPriceVariant) => item.id || `${item.shape ?? ""}::${item.quality}::${item.beadSize ?? ""}::${item.carat ?? ""}::${item.gemstoneQuality ?? ""}`;
    const map = new Map(combinationRows(product).map((item) => [keyOf(item), item]));
    const itemKey = keyOf(variant);
    map.set(itemKey, { ...map.get(itemKey)!, [key]: value });
    update("priceVariants", [...map.values()]);
  };
  const updateVariantMedia = (variant: ProductPriceVariant, patch: Partial<ProductPriceVariant>) => {
    if (!product) return;
    const keyOf = (item: ProductPriceVariant) => item.id || `${item.shape ?? ""}::${item.quality}::${item.beadSize ?? ""}::${item.carat ?? ""}::${item.gemstoneQuality ?? ""}`;
    const itemKey = keyOf(variant);
    const sameBangleGroup = (item: ProductPriceVariant) => String(item.shape || "").toUpperCase() === String(variant.shape || "").toUpperCase()
      && String(item.quality || "").trim().toUpperCase() === String(variant.quality || "").trim().toUpperCase();
    update("priceVariants", combinationRows(product).map((item) => (isBangleProduct && sameBangleGroup(item)) || keyOf(item) === itemKey ? { ...item, ...patch } : item));
  };
  const handleVariantImages = async (variant: ProductPriceVariant, fileList?: FileList | File[]) => {
    if (!fileList?.length || !product) return;
    const existing = variant.imageUrls || [];
    const mediaCount = existing.length + (variant.videoUrl ? 1 : 0);
    const files = Array.from(fileList).slice(0, Math.max(0, MAX_VARIANT_MEDIA_ITEMS - mediaCount));
    if (!files.length) { onNotify(`Mỗi biến thể tối đa ${MAX_VARIANT_MEDIA_ITEMS} tệp, tính cả video.`); return; }
    const key = variant.sku || `${variant.shape || ""}-${variant.quality}-${variant.beadSize || ""}`;
    setUploadingVariantMedia((current) => ({ ...current, [key]: true }));
    try {
      const added: string[] = [];
      for (let index = 0; index < files.length; index += 1) added.push(await uploadProductImage(files[index], `variant-${product.id}-${key}-${existing.length + index + 1}.webp`, `${product.name} · ${variant.shape || ""} ${variant.quality}`));
      updateVariantMedia(variant, { imageUrls: [...existing, ...added].slice(0, 8) });
      onNotify(`Đã tải ${added.length} ảnh cho SKU ${variant.sku || "biến thể"} lên.`);
    } catch (error) { onNotify(error instanceof Error ? error.message : "Không xử lý được ảnh biến thể."); }
    finally { setUploadingVariantMedia((current) => ({ ...current, [key]: false })); }
  };
  const handleVariantVideo = async (variant: ProductPriceVariant, file?: File) => {
    if (!file || !product) return;
    if (!variant.videoUrl && (variant.imageUrls?.length || 0) >= MAX_VARIANT_MEDIA_ITEMS) { onNotify(`Mỗi biến thể tối đa ${MAX_VARIANT_MEDIA_ITEMS} tệp, tính cả video.`); return; }
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension !== "mp4" && extension !== "webm") { onNotify("Chỉ nhận video MP4 hoặc WebM."); return; }
    const key = variant.sku || `${variant.shape || ""}-${variant.quality}-${variant.beadSize || ""}`;
    setUploadingVariantMedia((current) => ({ ...current, [key]: true }));
    try {
      const url = await uploadProductVideo(file, `variant-${product.id}-${key}.${extension}`, `${product.name} · ${variant.shape || ""} ${variant.quality}`);
      updateVariantMedia(variant, { videoUrl: url });
      onNotify(`Đã tải video cho SKU ${variant.sku || "biến thể"}. Lưu thay đổi để hoàn tất.`);
    } catch (error) { onNotify(error instanceof Error ? error.message : "Không thể lưu video biến thể."); }
    finally { setUploadingVariantMedia((current) => ({ ...current, [key]: false })); }
  };
  const save = async () => {
    if (!product || saving || uploadingImages || uploadingCoverVideo || uploadingTechnicalImage || uploadingTechnicalVideo || Object.values(uploadingVariantMedia).some(Boolean)) return;
    if (Object.values(invalidDimensions).some(Boolean)) {
      onNotify("Kiểm tra lại kích thước: giá trị phải lớn hơn 0 và đúng độ chính xác hiển thị.");
      setActiveTab("basic");
      return;
    }
    const hasNewLabelDraft = Object.prototype.hasOwnProperty.call(draft, "isNew") || Object.prototype.hasOwnProperty.call(draft, "newUntil");
    const contentDraft = { ...draft };
    delete contentDraft.isNew;
    delete contentDraft.newUntil;
    const newLabelDraft = {
      ...(Object.prototype.hasOwnProperty.call(draft, "isNew") ? { isNew: Boolean(draft.isNew) } : {}),
      ...(Object.prototype.hasOwnProperty.call(draft, "newUntil") ? { newUntil: draft.newUntil } : {}),
    };
    const saveLabel = async (savedProduct: AdminProduct) => {
      const localDeadline = typeof newLabelDraft.newUntil === "string" ? newLabelDraft.newUntil : undefined;
      const deadline = localDeadline === undefined ? undefined : localDeadline === "" ? null : new Date(`${localDeadline}:00+07:00`).toISOString();
      return onSetNewLabel(savedProduct, newLabelDraft.isNew === undefined ? Boolean(product.isNew) : newLabelDraft.isNew, deadline);
    };
    if (Object.keys(draft).length > 0 && Object.keys(draft).every((key) => key === "isNew" || key === "newUntil")) {
      setSaving(true);
      try {
        const localDeadline = typeof draft.newUntil === "string" ? draft.newUntil : undefined;
        const deadline = localDeadline === undefined ? undefined : localDeadline === "" ? null : new Date(`${localDeadline}:00+07:00`).toISOString();
        const saved = await onSetNewLabel(product, draft.isNew === undefined ? Boolean(product.isNew) : Boolean(draft.isNew), deadline);
        refreshProductPage(saved);
        setDraft({});
        onNotify(saved.isNew ? `Đã gắn nhãn “Mới” cho ${saved.id}.` : `Đã bỏ nhãn “Mới” khỏi ${saved.id}.`);
      } catch (error) {
        onNotify(error instanceof Error ? error.message : "Không thể cập nhật nhãn sản phẩm mới.");
      } finally {
        setSaving(false);
      }
      return;
    }
    if (hasNewLabelDraft && !canFullCatalog && !permissions.includes("catalog.publish")) {
      onNotify("Bạn chưa được cấp quyền quản lý nhãn sản phẩm mới.");
      return;
    }
    if (!canFullCatalog) {
      setSaving(true);
      try {
        const savedProduct = await onSave({ ...product, ...contentDraft });
        refreshProductPage(savedProduct);
        if (hasNewLabelDraft) {
          setDraft(newLabelDraft);
          try {
            const labeled = await saveLabel(savedProduct);
            setDraft({});
            onNotify(`Đã lưu nội dung và nhãn “Mới” cho ${labeled.id}.`);
          } catch (error) {
            onNotify(`Đã lưu nội dung, nhưng chưa cập nhật được nhãn: ${error instanceof Error ? error.message : "Lỗi không xác định."}`);
          }
        } else {
          onNotify(`Đã lưu thay đổi được cấp quyền cho ${product.id}.`);
          setDraft({});
        }
      } catch (error) {
        onNotify(error instanceof Error ? error.message : "Không thể lưu sản phẩm.");
      } finally {
        setSaving(false);
      }
      return;
    }
    if (combinationRows(product).some((variant) => (variant.imageUrls?.length || 0) + (variant.videoUrl ? 1 : 0) > MAX_VARIANT_MEDIA_ITEMS)) {
      onNotify(`Mỗi biến thể chỉ lưu tối đa ${MAX_VARIANT_MEDIA_ITEMS} ảnh/video cộng lại.`);
      setActiveTab("variants");
      return;
    }
    if (!product.name.trim() || !product.category) {
      onNotify("Nhập tên sản phẩm và chọn danh mục cấp 2 trước khi lưu.");
      setActiveTab("basic");
      return;
    }
    if (product.productType === "Đá quý" && (!selectedCategory || selectedCategory.kind !== "Đá quý" || selectedCategory.level !== 2 || selectedCategory.id !== product.gemstoneTypeId)) {
      onNotify("Chọn đúng danh mục loại đá cấp 2 cho hồ sơ đá quý.");
      setActiveTab("basic");
      return;
    }
    if (usesQualityPricing && !combinationRows(product).length && product.status === "Đang hoạt động") {
      onNotify("Danh mục này cần biến thể được tạo từ phiếu nhập kho trước khi đăng bán.");
      setActiveTab("variants");
      return;
    }
    const saved = { ...product, ...contentDraft, category: isGemstone ? selectedCategory?.name ?? product.category : product.category, categoryId: isGemstone ? product.gemstoneTypeId ?? selectedCategory?.id : product.categoryId ?? selectedCategory?.id, gemstoneTypeId: isGemstone ? product.gemstoneTypeId ?? selectedCategory?.id : product.gemstoneTypeId, categoryPricingMode: pricingMode };
    if (combinationRows(saved).length && !saved.isPremiumGemstone) {
      saved.priceVariants = combinationRows(saved);
      if (saved.priceVariants.some((variant) => variant.price <= 0)) {
        onNotify("Nhập giá bán cho từng biến thể đã có trong kho trước khi lưu.");
        setActiveTab("variants");
        return;
      }
      const prices = saved.priceVariants.map((variant) => variant.price).filter((price) => price > 0);
      if (prices.length) saved.price = Math.min(...prices);
    } else if (!saved.isPremiumGemstone && !(saved.productType === "Vật phẩm" && Boolean(saved.sphereItems?.length)) && saved.price <= 0) {
      onNotify("Nhập giá bán lớn hơn 0 trước khi lưu.");
      setActiveTab("basic");
      return;
    }
    setSaving(true);
    try {
      const savedProduct = await onSave({ ...saved, gallery: saved.gallery ?? [], image: saved.gallery?.[0] ?? saved.image ?? "" });
      refreshProductPage(savedProduct);
      if (hasNewLabelDraft) {
        setDraft(newLabelDraft);
        try {
          const labeled = await saveLabel(savedProduct);
          setDraft({});
          onNotify(`Đã lưu sản phẩm và nhãn “Mới” cho ${labeled.id}.`);
        } catch (error) {
          onNotify(`Đã lưu sản phẩm, nhưng chưa cập nhật được nhãn: ${error instanceof Error ? error.message : "Lỗi không xác định."}`);
        }
      } else {
        onNotify(`Đã lưu ${saved.id} vào database.`);
        setDraft({});
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Không thể lưu sản phẩm.");
    } finally {
      setSaving(false);
    }
  };

  const toggleVisibility = async (item: AdminProduct) => {
    if (busyActionId) return;
    const nextStatus = item.status === "Đang hoạt động" ? "Tạm ẩn" : "Đang hoạt động";
    const reason = nextStatus === "Tạm ẩn" ? "Ẩn từ Admin" : "Đăng bán từ Admin";
    setBusyActionId(item.id);
    try {
      const saved = await onSetPublication(item, nextStatus === "Đang hoạt động" ? "ACTIVE" : "HIDDEN", reason);
      refreshProductPage(saved);
      if (selectedId === item.id) setDraft((current) => ({ ...current, status: saved.status }));
      onNotify(nextStatus === "Tạm ẩn" ? "Đã ẩn sản phẩm “" + item.name + "” khỏi website." : "Đã hiện sản phẩm “" + item.name + "” trên website.");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Không thể cập nhật trạng thái sản phẩm.");
    } finally {
      setBusyActionId("");
    }
  };

  const deleteProduct = async (item: AdminProduct) => {
    if (busyActionId) return;
    if (!item.apiId) { onNotify("Không tìm thấy mã sản phẩm trong database."); return; }
    const confirmed = window.confirm(`Xóa vĩnh viễn “${item.name}” (SKU ${item.id}) khỏi GEME và SKU tương ứng khỏi POS365? Lịch sử đơn/phiếu nhập sẽ giữ tên và mã hàng đã ghi nhận.`);
    if (!confirmed) return;
    setBusyActionId(item.id);
    try {
      await onDelete(item);
      refreshProductPage();
      setCheckedIds((current) => current.filter((id) => id !== item.id));
      if (selectedId === item.id) {
        setSelectedId(products.find((candidate) => candidate.id !== item.id)?.id ?? "");
        setDraft({});
      }
      onNotify(`Đã xóa ${item.name} khỏi GEME và các SKU khớp trên POS365.`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Không thể xóa sản phẩm.");
    } finally {
      setBusyActionId("");
    }
  };

  const uploadProductImages = async (fileList?: FileList | File[]) => {
    if (!fileList?.length || !product) return;
    const currentGallery = gallery;
    const capacity = MAX_PRODUCT_IMAGES - currentGallery.length;
    if (capacity <= 0) { onNotify(`Sản phẩm đã đủ ${MAX_PRODUCT_IMAGES} ảnh.`); return; }
    const files = Array.from(fileList).slice(0, capacity);
    setUploadingImages(true);
    const added: string[] = [];
    let failure = "";
    try {
      for (const file of files) {
        try { added.push(await uploadProductImage(file, `product-${product.id}-${currentGallery.length + added.length + 1}.webp`, product.name)); }
        catch (error) { failure = error instanceof Error ? error.message : "Không thể xử lý ảnh."; }
      }
      if (added.length) {
        const next = [...currentGallery, ...added].slice(0, MAX_PRODUCT_IMAGES);
        update("gallery", next);
        update("image", next[0] ?? "");
        setImageIndex(0);
        onNotify(`Đã tải ${added.length} ảnh lên. Ảnh đầu tiên là ảnh bìa; bấm Lưu thay đổi để hoàn tất.`);
      }
      if (files.length < fileList.length) onNotify(`Mỗi sản phẩm tối đa ${MAX_PRODUCT_IMAGES} ảnh; các ảnh vượt giới hạn chưa được thêm.`);
      else if (failure) onNotify(failure);
    } finally {
      setUploadingImages(false);
    }
  };
  const uploadCoverVideo = async (file?: File) => {
    if (!product || !file) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension !== "mp4" && extension !== "webm") { onNotify("Chỉ nhận video MP4 hoặc WebM."); return; }
    setUploadingCoverVideo(true);
    try {
      const url = await uploadProductVideo(file, `product-${product.id}-cover.${extension}`, `${product.name} · video bìa`);
      update("coverVideoUrl", url);
      onNotify("Đã tải video bìa lên. Video sẽ tự chạy, tắt tiếng và lặp trên website.");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Không thể tải video bìa.");
    } finally {
      setUploadingCoverVideo(false);
    }
  };
  const uploadTechnicalImage = async (file: File) => {
    if (!product) return;
    setUploadingTechnicalImage(true);
    try {
      update("technicalImage", await uploadProductImage(file, `product-${product.id}-technical.webp`, `${product.name} · ảnh kỹ thuật`));
      update("technicalVideo", "");
      onNotify("Đã tải ảnh kỹ thuật lên. Bấm Lưu thay đổi để hoàn tất.");
    } catch (error) {
      onNotify(error instanceof Error ? error.message : "Không thể xử lý ảnh kỹ thuật.");
    } finally {
      setUploadingTechnicalImage(false);
    }
  };
  const uploadTechnicalVideo = async (file: File) => {
    if (!product) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    if (extension !== "mp4" && extension !== "webm") { onNotify("Chỉ nhận video MP4 hoặc WebM."); return; }
    setUploadingTechnicalVideo(true);
    try {
      update("technicalVideo", await uploadProductVideo(file, `product-${product.id}-technical.${extension}`, `${product.name} · video kỹ thuật`));
      update("technicalImage", "");
      onNotify("Đã tải video kỹ thuật lên. Bấm Lưu thay đổi để hoàn tất.");
    } catch (error) { onNotify(error instanceof Error ? error.message : "Không thể tải video kỹ thuật."); }
    finally { setUploadingTechnicalVideo(false); }
  };
  const removeProductImage = (index: number) => {
    const next = gallery.filter((_, imageIndex) => imageIndex !== index);
    update("gallery", next);
    update("image", next[0] ?? "");
    setImageIndex(Math.max(0, Math.min(imageIndex, next.length - 1)));
  };
  const exportExcel=async()=>{
    if(exporting)return;
    cancelExport.current=false;setExporting(true);
    try{
      const params=new URLSearchParams({kind:kinds[catalogKind],pageSize:"100",view:"export"});
      if(search.trim())params.set("search",search.trim());
      if(categoryFilter.startsWith("id:"))params.set("categoryId",categoryFilter.slice(3));
      if(typeFilter.startsWith("sphere:"))params.set("sphereStoneTypeId",typeFilter.slice(7));
      if(typeFilter.startsWith("material:"))params.set("materialOptionId",typeFilter.slice(9));
      if(statusFilter==="Hết hàng")params.set("stock","out");
      else if(statusFilter)params.set("status",statusFilter==="Đang hoạt động"?"ACTIVE":statusFilter==="Tạm ẩn"?"HIDDEN":"DRAFT");
      if(contentFilter)params.set("content",contentFilter);
      const result:AdminProduct[]=[];
      const {fromApiProduct}=await import("./product-api-mapper");
      for(let page=1;!cancelExport.current;page++){
        params.set("page",String(page));
        const response=await request(`admin/products/page?${params}`);
        if(!Array.isArray(response?.items)||response.total>50000)throw new Error("Hãy thu hẹp bộ lọc trước khi xuất.");
        result.push(...response.items.map(fromApiProduct));
        if(page>=response.totalPages)break;
      }
      if(!cancelExport.current){const {exportProductsExcel}=await import("./order-excel-export");
        exportProductsExcel(result,{catalogKind,category:categories.find(x=>x.key===categoryFilter)?.label||"",stoneType:types.find(x=>x.key===typeFilter)?.label||"",status:statusFilter,search});}
    }catch(error){onNotify(error instanceof Error?error.message:"Không xuất được sản phẩm.");}
    finally{setExporting(false);}
  };
  const clearFilters = () => { setSearch(""); setCategoryFilter(""); setTypeFilter(""); setStatusFilter(""); setContentFilter(""); setPage(0); };
  const changeCatalogKind = (kind: "Trang sức" | "Đá quý" | "Vật phẩm") => {
    if (Object.keys(draft).length && !window.confirm("Bạn có thay đổi chưa lưu. Bỏ thay đổi để chuyển nhóm?")) return;
    setCatalogKind(kind);
    setPage(0);
    setCategoryFilter("");
    setTypeFilter("");
    setContentFilter("");
    setDraft({});
    setActiveTab("basic");
    setImageIndex(0);
    setSelectedId(products.find((item) => item.productType === kind)?.id ?? "");
  };

  return <div className="products-workspace">
    <main className="products-main">
      <div className="products-heading">
        <div><h1>{catalogKind === "Vật phẩm" ? "Vật phẩm" : "Sản phẩm"}</h1><p>Quản lý bài đăng trên website. SKU, biến thể và số lượng lấy từ mục Quản lý tồn kho.</p></div>
        <div className="products-actions">
          {canManageNewArrivals && <button className="button button-quiet" type="button" onClick={() => setStoneGroupWorkspaceOpen(true)}>Nhóm đá / New Arrivals</button>}
          {canFullCatalog && <button className="button button-quiet" onClick={() => onNotify("Nhập Excel sẽ được kết nối ở bước backend.")}><Icon name="upload"/>Nhập Excel</button>}
          <button className="button button-quiet" disabled={exporting} onClick={()=>void exportExcel()}><Icon name="download"/>Xuất Excel</button>{exporting&&<button onClick={()=>{cancelExport.current=true;}}>Hủy xuất</button>}
          {canFullCatalog && <button className="button button-primary" onClick={onAdd}><Icon name="plus"/>Thêm bài đăng</button>}
        </div>
      </div>

      <section className="product-summary">
        <button className="product-metric" onClick={() => { setStatusFilter(""); setPage(0); }}><span className="metric-icon green"><Icon name="cart"/></span><span><small>Tổng sản phẩm</small><strong>{catalogCounts.total}</strong></span></button>
        <button className="product-metric" onClick={() => { setStatusFilter("Đang hoạt động"); setPage(0); }}><span className="metric-icon mint"><Icon name="gem"/></span><span><small>Đang hoạt động</small><strong>{catalogCounts.active}</strong></span></button>
        <button className="product-metric" onClick={() => { setStatusFilter("Tạm ẩn"); setPage(0); }}><span className="metric-icon amber"><Icon name="eye"/></span><span><small>Tạm ẩn</small><strong>{catalogCounts.hidden}</strong></span></button>
        <button className="product-metric" onClick={() => { setStatusFilter("Hết hàng"); setPage(0); }}><span className="metric-icon rose"><Icon name="bag"/></span><span><small>Hết hàng</small><strong>{catalogCounts.outOfStock}</strong></span></button>
      </section>

      <section className="products-table-panel">
        <div className="product-kind-tabs" role="tablist" aria-label="Nhóm hồ sơ sản phẩm">
          {(["Trang sức", "Vật phẩm", "Đá quý"] as const).map((kind) => <button key={kind} type="button" role="tab" aria-selected={catalogKind === kind} className={catalogKind === kind ? "active" : ""} onClick={() => changeCatalogKind(kind)}>{kind}<span>{kind === "Trang sức" ? productCounts.jewelry : kind === "Đá quý" ? productCounts.gemstone : productCounts.accessories}</span></button>)}
        </div>
        <div className="product-filterbar">
          <label className="product-search"><Icon name="search"/><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Tìm kiếm sản phẩm, mã SKU, tên sản phẩm..." aria-label="Tìm sản phẩm"/></label>
          <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setTypeFilter(""); setPage(0); }} aria-label="Lọc danh mục"><option value="">Tất cả danh mục</option>{categories.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
          <select value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setPage(0); }} aria-label="Lọc loại đá"><option value="">Tất cả loại đá</option>{types.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}</select>
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(0); }} aria-label="Lọc trạng thái"><option value="">Tất cả trạng thái</option><option>Đang hoạt động</option><option>Tạm ẩn</option><option>Bản nháp</option><option>Hết hàng</option></select>
          <select value={contentFilter} onChange={(event) => { setContentFilter(event.target.value as typeof contentFilter); setPage(0); }} aria-label="Lọc thông tin còn thiếu"><option value="">Thông tin sản phẩm</option><option value="image">Thiếu ảnh</option><option value="price">Thiếu giá</option><option value="description">Thiếu mô tả</option></select>
          <button className="filter-reset" onClick={clearFilters}><Icon name="reset"/>Đặt lại</button>
        </div>
        <div className="page-table-wrap product-table-scroll">
          <table className="data-table product-table">
            <thead><tr><th className="product-check-col"><input type="checkbox" aria-label="Chọn sản phẩm trên trang này" checked={rows.length > 0 && rows.every((item) => checkedIdSet.has(item.id))} onChange={(event) => setCheckedIds(event.target.checked ? rows.map((item) => item.id) : [])}/></th><th>Ảnh</th><th>Tên sản phẩm</th><th>Danh mục</th><th>Giá bán</th><th>Tồn kho</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>{visibleRows.length ? visibleRows.map((item) => <tr key={item.id} onClick={() => selectProduct(item.id)} className={selectedId === item.id ? "selected" : ""}>
              <td onClick={(event) => event.stopPropagation()}><input type="checkbox" aria-label={`Chọn ${item.name}`} checked={checkedIdSet.has(item.id)} onChange={(event) => setCheckedIds((old) => event.target.checked ? [...old, item.id] : old.filter((id) => id !== item.id))}/></td>
              <td>{item.image ? <img className="product-row-image" src={item.image} alt="" loading="lazy" decoding="async"/> : <span className="product-row-image product-image-placeholder">◇</span>}</td>
              <td><span className="product-name-cell">{item.name}</span><small>SKU: {item.id}</small></td>
              <td><span className="category-cell">{item.category ?? "Chưa phân loại"}</span><small>{item.productType ?? "Trang sức"} · {item.subcategory ?? "—"}</small></td>
              <td className="product-price-cell" title={item.sphereItems?.length ? "Giá bán được đặt riêng cho từng món trong Hồ sơ giá." : undefined}>{productPriceLabel(item)}{item.sphereItems?.length ? <small>Giá riêng từng món</small> : null}</td><td>{item.stock}</td><td><span className="product-row-status"><Status>{item.status}</Status>{(item.newLabelActive ?? item.isNew) && <span className="new-product-badge">Mới</span>}{item.isPremiumGemstone && <span className="premium-product-badge">Cao cấp</span>}</span></td>
              <td className="product-row-actions" onClick={(event) => event.stopPropagation()}>{canPublish && <button disabled={busyActionId === item.id} aria-label={(item.status === "Đang hoạt động" ? "Ẩn " : "Hiện ") + item.name} title={(item.status === "Đang hoạt động" ? "Ẩn" : "Hiện") + " sản phẩm trên website"} onClick={() => void toggleVisibility(item)}><Icon name={item.status === "Đang hoạt động" ? "eye" : "eyeOff"}/></button>}{canDelete && <button className="danger" disabled={busyActionId === item.id} aria-label={`Xóa ${item.name}`} title="Xóa sản phẩm khỏi GEME và POS365" onClick={() => void deleteProduct(item)}><Icon name="trash"/></button>}</td>
            </tr>) : <tr><td className="table-empty" colSpan={8}>{products.length ? "Không tìm thấy sản phẩm phù hợp." : "Chưa có sản phẩm."}</td></tr>}</tbody>
          </table>
        </div>
        <div className="product-pagination"><span>Hiển thị {pageLoading?"Đang tải…":pageError||`${visibleStart} - ${visibleEnd} / ${pageTotal} sản phẩm`}{checkedIds.length > 0 && ` · Đã chọn ${checkedIds.length}`}</span><div><button type="button" aria-label="Trang trước" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>‹</button><span>Trang {currentPage + 1} / {pageCount}</span><button type="button" aria-label="Trang sau" disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}>›</button></div></div>
      </section>
    </main>

    {previewVariantImage && <div className="variant-image-lightbox" role="presentation" onClick={() => setPreviewVariantImage(null)}><div className="variant-image-lightbox-dialog" role="dialog" aria-modal="true" aria-label="Xem ảnh biến thể" onClick={(event) => event.stopPropagation()}><button type="button" className="variant-image-lightbox-close" aria-label="Đóng ảnh lớn" onClick={() => setPreviewVariantImage(null)}><Icon name="close"/></button><img src={previewVariantImage.src} alt={previewVariantImage.alt}/><span>{previewVariantImage.alt}</span></div></div>}

    {product && (product.detailsLoaded ? <aside className="product-detail-panel">
      <div className="product-detail-title"><h2>Chi tiết sản phẩm</h2><button className="product-close" aria-label="Đóng chi tiết" onClick={() => selectProduct("")}><Icon name="close"/></button></div>
      <div className="product-overview">
        <div className="product-gallery-preview">{product.coverVideoUrl ? <video className="product-large-image" src={product.coverVideoUrl} muted autoPlay loop playsInline preload="metadata" aria-label={`${product.name} · video bìa`}/> : gallery.length ? <img className="product-large-image" src={gallery[imageIndex % gallery.length]} alt={product.name || "Ảnh sản phẩm"}/> : <div className="product-image-placeholder product-large-image">Chưa có ảnh sản phẩm</div>}<div className="product-gallery-thumbs">{gallery.slice(0, 4).map((src, index) => <button key={`${src}-${index}`} className={!product.coverVideoUrl && index === imageIndex ? "active" : ""} onClick={() => setImageIndex(index)} aria-label={`Xem ảnh ${index + 1}`}><img src={src} alt=""/></button>)}</div></div>
        <div className="product-overview-copy"><h3>{product.name}</h3><small>SKU: {product.id}</small><div className="product-overview-price"><strong>{productPriceLabel(product)}</strong>{product.sphereItems?.length ? <small>Giá riêng từng món</small> : null}<Status>{product.status}</Status>{(product.newLabelActive ?? product.isNew) && <span className="new-product-badge">Mới</span>}{product.isPremiumGemstone && <span className="premium-product-badge">Cao cấp</span>}</div><p className="product-crumb">{product.productType ?? "Trang sức"}{product.category ? `　›　${product.category}` : "　›　Chưa chọn danh mục"}{product.subcategory ? `　›　${product.subcategory}` : ""}</p><div className="product-meta-line"><span>Tồn kho · quản lý riêng</span><strong>{product.stock}</strong></div><div className="product-meta-line"><span>Đã bán</span><strong>{product.sold}</strong></div><div className="product-rating"><span>Đánh giá</span><b>{product.reviews ? `${product.rating ?? ""} (${product.reviews})` : "Chưa có đánh giá"}</b></div></div>
      </div>

      <div className="product-tabs" role="tablist" aria-label="Chi tiết sản phẩm">{tabs.filter((tab)=>tab.key!=="variants"||canEditPrice).map((tab) => <button key={tab.key} role="tab" aria-selected={activeTab === tab.key} className={activeTab === tab.key ? "active" : ""} onClick={() => setActiveTab(tab.key)}>{tab.label}</button>)}</div>

      {activeTab === "basic" && <section className="product-editor" aria-label="Thông tin cơ bản">
        <label className="product-field"><span>Tên sản phẩm <b>*</b></span><input value={product.name} disabled={!canEditContent} onChange={(event) => update("name", event.target.value)} /></label>
        <div className="product-basic-classification">
          <div className="product-field-grid product-catalog-grid"><label className="product-field"><span>Nhóm sản phẩm <b>*</b></span><select disabled={!canFullCatalog} value={product.productType ?? "Trang sức"} onChange={(event) => categoryTypeChanged(event.target.value as "Trang sức" | "Đá quý" | "Vật phẩm")}><option>Trang sức</option><option>Vật phẩm</option><option>Đá quý</option></select></label><label className="product-field"><span>{isGemstone ? "Loại đá / danh mục cấp 2" : "Danh mục sản phẩm"} <b>*</b></span><select disabled={!canFullCatalog} value={isGemstone ? product.gemstoneTypeId ?? product.categoryId ?? "" : product.categoryId ?? selectedCategory?.id ?? ""} onChange={(event) => categoryChanged(event.target.value)}><option value="">{isGemstone ? "Chọn loại đá" : "Chọn danh mục"}</option>{productCategories.map((category) => {const parent = categoryRecords.find((item) => item.id === category.parentId);return <option key={category.id} value={category.id}>{!isGemstone && parent && parent.id !== productRoot?.id ? parent.name + " / " + category.name : category.name}</option>;})}</select></label></div>
          {isGemstone ? <div className="product-category-guidance" role="note"><span className="product-category-guidance-icon" aria-hidden="true">◇</span><div className="product-category-guidance-copy"><strong>Quản lý theo danh mục đá</strong><span>Dạng cắt, kích thước hoặc carat/chất lượng được cấu hình trong tab <b>Biến thể &amp; Giá</b>.</span></div></div> : <label className="product-field product-material-field"><span>Đá gắn / Chất liệu</span><select disabled={!canFullCatalog} value={product.materialOptionId ?? ""} onChange={(event) => { const option = materials.find((item) => item.id === event.target.value); update("materialOptionId", option?.id ?? ""); update("subcategory", option?.name ?? ""); if (!option) { update("stoneShape", null); setInvalidDimensions({}); } }}><option value="">Chọn đá gắn hoặc chất liệu</option>{materialOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}</select></label>}
        </div>
        {product.productType === "Trang sức" && <JewelryProductMetadata metalMaterial={product.metalMaterial} stoneShape={product.stoneShape} hasStone={Boolean(product.materialOptionId)} disabled={!canFullCatalog} onChange={(field, value) => update(field, value)}/>}
        {!isGemstone && <section className="new-arrivals-product-metadata" aria-label="Dữ liệu New Arrivals"><div className="product-field"><span>Nhóm đá chính</span><select disabled={!canFullCatalog || savingStoneGroup} value={product.jewelryStoneGroupId ?? ""} onChange={async (event) => { setSavingStoneGroup(true); try { await onAssignProductGroup(product, event.target.value || null); onNotify("Đã cập nhật nhóm đá chính cho sản phẩm."); } catch (error) { onNotify(error instanceof Error ? error.message : "Không cập nhật được nhóm đá."); } finally { setSavingStoneGroup(false); } }}><option value="">Chưa gán trực tiếp · dùng mapping đã xác nhận</option>{stoneGroups.filter((group) => group.active || group.id === product.jewelryStoneGroupId).map((group) => <option key={group.id} value={group.id}>{group.name}{group.active ? "" : " (tạm dừng)"}</option>)}</select><small>{product.jewelryStoneGroup?.name ? `Đang gán trực tiếp: ${product.jewelryStoneGroup.name}` : "Chưa xác định nhóm đá chính; hệ thống chỉ dùng mapping đã quản lý."}</small></div><div className="product-field"><span>Ngày đăng lần đầu</span><div className="new-arrivals-readonly-date">{product.firstPublishedAt ? new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(product.firstPublishedAt)) : product.publicationHistoryKnown ? "Chưa đăng lần nào" : "Chưa xác định · dữ liệu lịch sử cũ"}</div></div></section>}
        {isGemstone && canPublish && <div className="product-new-flag"><div><strong>Hàng cao cấp</strong><small>Website luôn hiển thị “Liên hệ” và không nhận đặt hàng trực tiếp. Giá lưu nội bộ không bị thay đổi.</small></div><label className="product-switch"><input type="checkbox" checked={Boolean(product.isPremiumGemstone)} onChange={(event) => update("isPremiumGemstone", event.target.checked)}/><span/><small>{product.isPremiumGemstone ? "Đang gắn nhãn" : "Chưa gắn nhãn"}</small></label></div>}
        <label className="product-field"><span>Khối lượng</span><div className="price-input"><input disabled={!canFullCatalog} aria-label="Khối lượng (gram)" type="number" min="0" step="0.01" value={product.weightGrams ?? ""} onChange={(event) => update("weightGrams", event.target.value === "" ? undefined : Number(event.target.value))}/><i>g</i></div></label>
        {product.productType === "Trang sức" ? <JewelryDimensions widthCm={product.widthCm} lengthCm={product.lengthCm} onChange={update} disabled={!canFullCatalog} unit="mm" onValidationChange={(key, valid) => setInvalidDimensions((current) => ({ ...current, [key]: !valid }))}/> : <div className="product-field"><span>Kích thước (dài × rộng × cao, cm)</span><div className="product-dimension-fields"><input disabled={!canFullCatalog} aria-label="Dài (cm)" type="number" min="0" step="0.01" value={product.lengthCm ?? ""} onChange={(event) => update("lengthCm", event.target.value === "" ? undefined : Number(event.target.value))}/><b>×</b><input disabled={!canFullCatalog} aria-label="Rộng (cm)" type="number" min="0" step="0.01" value={product.widthCm ?? ""} onChange={(event) => update("widthCm", event.target.value === "" ? undefined : Number(event.target.value))}/><b>×</b><input disabled={!canFullCatalog} aria-label="Cao (cm)" type="number" min="0" step="0.01" value={product.heightCm ?? ""} onChange={(event) => update("heightCm", event.target.value === "" ? undefined : Number(event.target.value))}/></div></div>}
        <label className="product-field"><span>Mô tả ngắn</span><textarea disabled={!canEditContent} rows={2} maxLength={160} value={product.description ?? ""} onChange={(event) => update("description", event.target.value)}/><small className="field-counter">{(product.description ?? "").length}/160</small></label>
        <div className="product-field"><span>Mô tả chi tiết</span><div className="rich-toolbar"><button type="button"><b>B</b></button><button type="button"><i>I</i></button><button type="button"><u>U</u></button><button type="button">☷</button><button type="button">☰</button><button type="button">↔</button><button type="button">↗</button><button type="button"><Icon name="image"/></button><button type="button">ⓘ</button></div><textarea disabled={!canEditContent} className="detail-description" rows={4} maxLength={1000} value={product.fullDescription ?? ""} onChange={(event) => update("fullDescription", event.target.value)}/><small className="field-counter">{(product.fullDescription ?? "").length}/1000</small></div>
        <div className="product-section-caption">Giá bán</div>{product.sphereItems?.length ? <div className="variant-price-note"><b>Giá cha: 0 ₫.</b> Giá, khối lượng và ảnh được quản lý riêng theo từng món trong Hồ sơ giá.</div> : <>{product.isPremiumGemstone && <div className="variant-price-note">Website luôn hiển thị “Liên hệ”; giá trong hồ sơ Admin được giữ làm dữ liệu nội bộ và không hiện cho khách.</div>}{product.priceVariants?.length || usesQualityPricing ? <div className="variant-price-note">Giá bán được nhập cho từng biến thể trong tab <b>Biến thể &amp; Giá</b>. Các lựa chọn và số lượng chỉ được tạo/cập nhật tại Quản lý tồn kho.</div> : <div className="product-field-grid price-stock-grid"><label className="product-field"><span>Giá bán <b>*</b></span><div className="price-input"><input disabled={!canEditPrice} type="text" inputMode="numeric" value={product.price || ""} onChange={(event) => update("price", parsePriceInput(event.target.value))}/><i>₫</i></div></label><label className="product-field"><span>Giá gốc</span><div className="price-input"><input disabled={!canEditPrice} type="text" inputMode="numeric" value={product.originalPrice || ""} onChange={(event) => update("originalPrice", parsePriceInput(event.target.value))}/><i>₫</i></div></label></div>}{!product.priceVariants?.length && !usesQualityPricing && <small className="inventory-management-hint">Số lượng tồn kho được quản lý riêng trong mục Quản lý tồn kho.</small>}</>}
        <div className="product-publish"><div><strong>Trạng thái</strong><small>{canPublish ? "Thay đổi trạng thái tại thao tác đăng/ẩn ở danh sách sản phẩm." : "Tài khoản chỉ có thể chỉnh sửa nội dung được cấp."}</small></div><strong>{product.status}</strong></div>
        {canPublish && <div className="product-new-flag"><div><strong>Sản phẩm mới</strong><small>Hiện nhãn “Mới” độc lập với ngày đăng. Nhãn hết hạn tự động mà không cần tắt cờ.</small></div><label className="product-switch"><input type="checkbox" checked={Boolean(product.isNew)} onChange={(event) => update("isNew", event.target.checked)}/><span/><small>{product.newLabelActive ? "Nhãn đang hiển thị" : product.isNew ? "Đã hết hạn" : "Không gắn nhãn"}</small></label><label className="new-arrivals-until-field"><span>Hạn nhãn (giờ Việt Nam)</span><input type="datetime-local" value={Object.prototype.hasOwnProperty.call(draft, "newUntil") ? String(draft.newUntil ?? "") : toHcmDateTimeLocal(product.newUntil)} onChange={(event) => update("newUntil", event.target.value)}/><small>Để trống để giữ nhãn không thời hạn. Bấm “Lưu thay đổi” để áp dụng.</small></label></div>}
      </section>}

      {activeTab === "variants" && canEditPrice && <section className="product-tab-content">
        <div className="product-tab-title"><div><h3>Biến thể, giá &amp; hình ảnh</h3><p>{isBangleProduct ? "Biến thể và tồn kho lấy từ kho. Ảnh được gắn theo dáng + chất lượng; mọi size trong cùng nhóm dùng chung một bộ ảnh." : "Biến thể và tồn kho lấy từ kho; tại đây chỉnh giá cùng ảnh/video theo từng SKU con, không tạo hoặc xóa biến thể."}</p></div></div>
        {combinationRows(product).length ? <div className="variant-table product-variant-edit-list">
          {combinationRows(product).map((variant) => { const uploadKey = variant.sku || `${variant.shape || ""}-${variant.quality}-${variant.beadSize || ""}`; const mediaCount = (variant.imageUrls?.length || 0) + (variant.videoUrl ? 1 : 0); const shapeName = ({ ROUND: "Tròn", OVAL: "Oval", SQUARE: "Vuông" } as Record<string, string>)[String(variant.shape || "").toUpperCase()] || ""; return <div className="variant-edit-card" key={`${variant.sku || variant.shape || variant.quality}-${variant.beadSize ?? "standard"}`}><div className="variant-edit-card-heading"><div><strong>{isGemstone ? [`Dạng cắt ${variant.quality}`, variant.beadSize, variant.carat != null ? `${variant.carat} ct` : "", variant.gemstoneQuality ? `Chất lượng ${variant.gemstoneQuality}` : ""].filter(Boolean).join(" · ") : [shapeName, variant.quality, variant.beadSize].filter(Boolean).join(" · ")}</strong><small>{variant.sku || "SKU chưa có"} · Tồn {Number(variant.stock) || 0}</small></div><label className="variant-number-field"><span>{isGemstone && ["GEMSTONE_CARAT", "GEMSTONE_CARAT_AND_QUALITY"].includes(String(pricingMode)) ? "Giá bán / 1 ct" : "Giá bán"}</span><div><input aria-label={`Giá ${shapeName} ${variant.quality} ${variant.beadSize ?? ""}`} type="text" inputMode="numeric" disabled={!canEditPrice} value={variant.price || ""} onChange={(event) => updatePriceVariant(variant, "price", parsePriceInput(event.target.value))}/><small>₫</small></div></label></div><div className="variant-edit-media"><div className="variant-edit-media-heading"><strong>{isBangleProduct ? "Bộ ảnh của dáng &amp; chất lượng" : "Ảnh &amp; video biến thể"}</strong><span>{mediaCount}/{MAX_VARIANT_MEDIA_ITEMS} tệp · {isBangleProduct ? "dùng chung cho mọi size trong nhóm" : "lưu riêng theo SKU con"}</span></div><div className="variant-edit-media-images">{(variant.imageUrls || []).map((url, index) => { const alt = `Ảnh ${variant.sku || variant.quality} ${index + 1}`; return <span key={`${url.slice(0, 40)}-${index}`}><button type="button" className="variant-edit-image-preview" aria-label={`Phóng to ${alt}`} title="Bấm để xem ảnh lớn" onClick={() => setPreviewVariantImage({ src: url, alt })}><img src={url} alt={alt}/></button>{canEditContent && <button type="button" className="variant-edit-image-remove" aria-label={`Xóa ảnh biến thể ${index + 1}`} onClick={() => updateVariantMedia(variant, { imageUrls: (variant.imageUrls || []).filter((_, imageIndex) => imageIndex !== index) })}>×</button>}</span>; })}</div>{canEditContent && <><div className="create-variant-media-actions"><label className="create-variant-media-picker"><input type="file" accept="image/*" multiple disabled={Boolean(uploadingVariantMedia[uploadKey]) || mediaCount >= MAX_VARIANT_MEDIA_ITEMS} onChange={(event) => { void handleVariantImages(variant, event.target.files ?? undefined); event.currentTarget.value = ""; }}/><span>{uploadingVariantMedia[uploadKey] ? "Đang xử lý ảnh…" : "＋ Thêm ảnh"}</span></label><label className="create-variant-media-picker"><input type="file" accept="video/mp4,video/webm,.mp4,.webm" disabled={Boolean(uploadingVariantMedia[uploadKey]) || (!variant.videoUrl && mediaCount >= MAX_VARIANT_MEDIA_ITEMS)} onChange={(event) => { void handleVariantVideo(variant, event.target.files?.[0]); event.currentTarget.value = ""; }}/><span>{uploadingVariantMedia[uploadKey] ? "Đang tải video…" : variant.videoUrl ? "＋ Đổi video" : "＋ Tải video"}</span></label></div><label className="variant-edit-video-url"><span>Đường dẫn video</span><input type="url" value={variant.videoUrl || ""} onChange={(event) => { const value = event.target.value || null; if (value && !variant.videoUrl && (variant.imageUrls?.length || 0) >= MAX_VARIANT_MEDIA_ITEMS) { onNotify(`Mỗi biến thể tối đa ${MAX_VARIANT_MEDIA_ITEMS} tệp, tính cả video.`); return; } updateVariantMedia(variant, { videoUrl: value }); }} placeholder="https://… hoặc /media/…"/></label></>}{variant.videoUrl && <video className="create-variant-video-preview" src={variant.videoUrl} controls playsInline preload="metadata" aria-label={`Video ${variant.sku || variant.quality}`}/>}</div></div>; })}
        </div> : <div className="jewelry-variant-note"><strong>{product.sphereItems?.length ? "Giá của vật phẩm được gắn riêng từng món." : usesQualityPricing ? "Chưa có biến thể trong kho." : "Sản phẩm đang dùng một giá chung."}</strong><span>{product.sphereItems?.length ? "Giá cha giữ bằng 0; cập nhật giá và ảnh từng quả trong Hồ sơ giá." : usesQualityPricing ? "Tạo các phân loại và số lượng trong phiếu nhập kho trước. Sau đó nhập giá bán tại đây." : "Số lượng tồn kho được quản lý riêng trong mục Quản lý tồn kho."}</span></div>}
      </section>}

      {activeTab === "images" && <section className="product-tab-content"><div className="product-tab-title"><div><h3>Ảnh &amp; video bìa</h3><p>Video tự chạy khi khách nhìn thấy sản phẩm, tắt tiếng và lặp liên tục.</p></div><span>{gallery.length}/{MAX_PRODUCT_IMAGES} ảnh</span></div><div className="product-cover-video-field"><div><strong>Video bìa (không bắt buộc)</strong><small>MP4 hoặc WebM, tối đa 8 MB. Nếu có video, website ưu tiên hiển thị video thay ảnh bìa.</small></div>{product.coverVideoUrl && <video className="product-cover-video-preview" src={product.coverVideoUrl} muted autoPlay loop playsInline preload="metadata" aria-label={`${product.name} · video bìa`}/>}<label className="product-cover-video-picker"><input type="file" accept="video/mp4,video/webm,.mp4,.webm" disabled={!canEditContent || uploadingCoverVideo} onChange={(event) => { void uploadCoverVideo(event.target.files?.[0]); event.currentTarget.value = ""; }}/><span>{uploadingCoverVideo ? "Đang tải video…" : product.coverVideoUrl ? "Đổi video bìa" : "Chọn video bìa"}</span></label>{product.coverVideoUrl && canEditContent && <button type="button" className="product-cover-video-remove" onClick={() => update("coverVideoUrl", "")}>Gỡ video</button>}<label className="product-cover-video-url"><span>Hoặc dán đường dẫn video</span><input type="url" disabled={!canEditContent} value={product.coverVideoUrl || ""} onChange={(event) => update("coverVideoUrl", event.target.value)} placeholder="https://… hoặc /media/…"/></label></div><div className="product-tab-title product-gallery-heading"><div><h3>Thư viện ảnh</h3><p>Ảnh đầu tiên làm ảnh bìa nếu chưa chọn video. Ảnh tải lên ngay sau khi chọn.</p></div></div><div className="product-image-grid">{gallery.map((src, index) => <div className="product-image-item" key={`${src}-${index}`}><button type="button" className={index === imageIndex ? "active" : ""} onClick={() => setImageIndex(index)}><img src={src} alt={`Ảnh sản phẩm ${index + 1}`}/><small>{index === 0 && !product.coverVideoUrl ? "Ảnh bìa dự phòng" : `Ảnh ${index + 1}`}</small></button>{canEditContent && <button type="button" className="product-image-remove" aria-label={`Xóa ảnh ${index + 1}`} onClick={() => removeProductImage(index)}>×</button>}</div>)}</div><label className="image-dropzone"><input className="product-image-file-input" type="file" accept="image/*" multiple disabled={!canEditContent || uploadingImages || gallery.length >= MAX_PRODUCT_IMAGES} onChange={(event) => { void uploadProductImages(event.target.files ?? undefined); event.currentTarget.value = ""; }}/><Icon name="image"/><strong>{uploadingImages ? "Đang tải ảnh lên…" : "Chọn một hoặc nhiều ảnh"}</strong><span>{uploadingImages ? "Đang tối ưu và lưu ảnh; không cần chờ đến lúc bấm lưu sản phẩm." : "Ảnh được tối ưu và tải lên ngay khi chọn. Bấm Lưu thay đổi để cập nhật thông tin sản phẩm."}</span></label><TechnicalImagePicker image={product.technicalImage} video={product.technicalVideo} uploading={uploadingTechnicalImage} uploadingVideo={uploadingTechnicalVideo} onSelect={(file) => void uploadTechnicalImage(file)} onSelectVideo={(file) => void uploadTechnicalVideo(file)} onRemove={() => update("technicalImage", "")} onRemoveVideo={() => update("technicalVideo", "")} disabled={!canEditContent}/></section>}

      {activeTab === "seo" && <section className="product-tab-content"><div className="product-tab-title"><div><h3>Tối ưu tìm kiếm</h3><p>Xem trước cách sản phẩm xuất hiện trên công cụ tìm kiếm.</p></div></div><label className="product-field"><span>Tiêu đề SEO</span><input disabled={!canEditContent} value={product.seoTitle ?? product.name} onChange={(event) => update("seoTitle", event.target.value)}/><small className="field-counter">{(product.seoTitle ?? product.name).length}/70</small></label><label className="product-field"><span>Mô tả SEO</span><textarea disabled={!canEditContent} rows={4} maxLength={160} value={product.seoDescription ?? product.description ?? ""} onChange={(event) => update("seoDescription", event.target.value)}/><small className="field-counter">{(product.seoDescription ?? product.description ?? "").length}/160</small></label><div className="seo-preview"><small>geme.vn › san-pham › {product.id.toLowerCase()}</small><strong>{product.seoTitle ?? product.name}</strong><span>{product.seoDescription ?? product.description ?? "Khám phá trang sức đá quý thiên nhiên tinh tế tại GEME."}</span></div></section>}

      {activeTab === "history" && <section className="product-tab-content"><div className="product-tab-title"><div><h3>Lịch sử cập nhật</h3><p>Các hoạt động gần đây của sản phẩm này.</p></div></div><div className="product-history product-history-empty">Chưa có lịch sử cập nhật.</div></section>}

      <div className="product-editor-actions"><button className="button button-quiet" disabled={saving || uploadingImages || uploadingCoverVideo || uploadingTechnicalImage || uploadingTechnicalVideo || Object.values(uploadingVariantMedia).some(Boolean)} onClick={cancelChanges}>Hủy</button><button className="button button-primary" disabled={(!canFullCatalog && !canEditContent && !canEditPrice) || saving || uploadingImages || uploadingCoverVideo || uploadingTechnicalImage || uploadingTechnicalVideo || Object.values(uploadingVariantMedia).some(Boolean)} onClick={() => void save()}>{saving ? "Đang lưu…" : uploadingImages || uploadingCoverVideo || uploadingTechnicalVideo ? "Đang tải media…" : "Lưu thay đổi"}</button></div>
    </aside> : <aside className="product-detail-panel product-detail-loading" aria-live="polite">
      <div className="product-detail-title"><h2>Chi tiết sản phẩm</h2><button className="product-close" aria-label="Đóng chi tiết" onClick={() => selectProduct("")}><Icon name="close"/></button></div>
      <div className="workspace-loading">{detailsLoading ? "Đang tải chi tiết sản phẩm…" : detailsError || "Đang chuẩn bị dữ liệu sản phẩm…"}</div>
      {!detailsLoading && detailsError && <button type="button" className="button button-quiet" onClick={() => setDetailsRetry((value) => value + 1)}>Thử tải lại</button>}
    </aside>)}
    {stoneGroupWorkspaceOpen && canManageNewArrivals && <NewArrivalsAdminWorkspace request={request} categories={categoryRecords} materials={materials} canReadCatalog={isAdmin || permissions.includes("catalog.read") || canFullCatalog} canWriteCatalog={canFullCatalog} onClose={() => setStoneGroupWorkspaceOpen(false)} onNotify={onNotify} onGroupsLoaded={setStoneGroups}/>}
  </div>;
}


