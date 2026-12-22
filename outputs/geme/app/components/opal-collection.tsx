"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CatalogEditorialGrid } from "./catalog-editorial-grid";
import { ProductPagination } from "./product-pagination";
import { StoreProductImageWarmQueue } from "./store-product-image-warm-queue";
import { useProductListReturnState } from "./use-product-list-return-state";
import type { StoreCatalogEditorialPromo, StoreCatalogPageFacets, StoreCategory, StoreMaterial, StoreProduct, StorePromotion } from "../lib/store-api";

type CollectionProps = {
  products: StoreProduct[];
  total: number;
  initialFacets: StoreCatalogPageFacets;
  categories: StoreCategory[];
  materials: StoreMaterial[];
  connected: boolean;
  promotions?: StorePromotion[];
  editorialPromos?: StoreCatalogEditorialPromo[];
  initialCategoryId?: string;
  initialCategory?: string;
  initialStoneSlug?: string;
  initialStoneName?: string;
  initialSearch?: string;
  initialSort?: string;
  initialPriceRange?: string;
};

const PRODUCTS_PER_PAGE = 40;
const CATALOG_CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
const CATALOG_CLIENT_CACHE_LIMIT = 8;
type CatalogPageData = { products: StoreProduct[]; total: number; facets: StoreCatalogPageFacets };
const catalogPageClientCache = new Map<string, { expiresAt: number; data: CatalogPageData }>();

function readCatalogPageClientCache(url: string) {
  const cached = catalogPageClientCache.get(url);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    catalogPageClientCache.delete(url);
    return null;
  }
  return cached.data;
}

function writeCatalogPageClientCache(url: string, data: CatalogPageData) {
  catalogPageClientCache.delete(url);
  catalogPageClientCache.set(url, { expiresAt: Date.now() + CATALOG_CLIENT_CACHE_TTL_MS, data });
  while (catalogPageClientCache.size > CATALOG_CLIENT_CACHE_LIMIT) {
    const oldestUrl = catalogPageClientCache.keys().next().value;
    if (!oldestUrl) break;
    catalogPageClientCache.delete(oldestUrl);
  }
}

type CollectionReturnState = {
  selectedTypes: string[];
  selectedStones: string[];
  selectedSizes: string[];
  priceRange: string;
  sort: string;
  page: number;
  search?: string;
};

const priceOptions = [
  ["under1", "Dưới 1.000.000 ₫"],
  ["1to2", "1.000.000 – dưới 2.000.000 ₫"],
  ["2to5", "2.000.000 – 5.000.000 ₫"],
  ["over5", "Trên 5.000.000 ₫"],
] as const;
const validPriceRanges = new Set([...priceOptions.map(([key]) => key), "under2", "5to10", "over10"]);

function resolveProductCategoryContext(categoryIds: string[], categoriesById: Map<string, StoreCategory>) {
  if (!categoryIds.length) return undefined;
  const roots = categoryIds.map((id) => {
    let current = categoriesById.get(id);
    if (!current) return undefined;
    while (current.parentId && current.level > 2) {
      const parent = categoriesById.get(current.parentId);
      if (!parent) break;
      current = parent;
    }
    return current;
  });
  const root = roots[0];
  return root && roots.every((item) => item?.id === root.id) ? root : undefined;
}

function catalogPageUrl(options: { kind: StoreProduct["kind"]; categoryIds: string[]; stoneSlugs: string[]; sizes?: string[]; priceRange?: string; sort: string; search: string; page?: number; facetsOnly?: boolean }) {
  const params = new URLSearchParams({ kind: options.kind, sort: options.sort, search: options.search, page: String(options.page || 1) });
  for (const id of options.categoryIds) params.append("categoryIds", id);
  for (const slug of options.stoneSlugs) params.append("stoneSlugs", slug);
  for (const size of options.sizes || []) params.append("sizes", size);
  if (options.priceRange) params.set("priceRange", options.priceRange);
  if (options.facetsOnly) params.set("facetsOnly", "true");
  return `/api/products/catalog?${params.toString()}`;
}

export function OpalCollection({ products: initialProducts, total: initialTotal, initialFacets, categories, materials, connected: initiallyConnected, promotions, editorialPromos = [], initialCategoryId, initialCategory, initialStoneSlug, initialStoneName, initialSearch = "", initialSort = "newest", initialPriceRange = "" }: CollectionProps) {
  const [products, setProducts] = useState(initialProducts);
  const [total, setTotal] = useState(initialTotal);
  const [prefetchedPage, setPrefetchedPage] = useState<{ url: string; data: CatalogPageData } | null>(null);
  const [catalogCacheRevision, setCatalogCacheRevision] = useState(0);
  const [facets, setFacets] = useState(initialFacets);
  const [draftFacets, setDraftFacets] = useState(initialFacets);
  const [connected, setConnected] = useState(initiallyConnected);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [selectedTypes, setSelectedTypes] = useState<string[]>(initialCategoryId ? [initialCategoryId] : []);
  const [selectedStones, setSelectedStones] = useState<string[]>(initialStoneSlug ? [initialStoneSlug] : []);
  const [selectedSizes, setSelectedSizes] = useState<string[]>([]);
  const [priceRange, setPriceRange] = useState(initialPriceRange);
  const [draftTypes, setDraftTypes] = useState<string[]>(initialCategoryId ? [initialCategoryId] : []);
  const [draftStones, setDraftStones] = useState<string[]>(initialStoneSlug ? [initialStoneSlug] : []);
  const [draftSizes, setDraftSizes] = useState<string[]>([]);
  const [draftPriceRange, setDraftPriceRange] = useState(initialPriceRange);
  const [stoneSearch, setStoneSearch] = useState("");
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState(initialSearch);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const returnState = useMemo<CollectionReturnState>(() => ({ selectedTypes, selectedStones, selectedSizes, priceRange, sort, page, search }), [selectedTypes, selectedStones, selectedSizes, priceRange, sort, page, search]);
  const restoreCollectionState = useCallback((saved: CollectionReturnState) => {
    if (!saved || !Array.isArray(saved.selectedTypes) || !Array.isArray(saved.selectedStones) || !Array.isArray(saved.selectedSizes) || !Number.isFinite(saved.page)) return;
    setSelectedTypes(saved.selectedTypes);
    setSelectedStones(saved.selectedStones);
    setSelectedSizes(saved.selectedSizes);
    setDraftTypes(saved.selectedTypes);
    setDraftStones(saved.selectedStones);
    setDraftSizes(saved.selectedSizes);
    const urlPrice = new URLSearchParams(window.location.search).get("gia") || "";
    const restoredPrice = validPriceRanges.has(urlPrice as typeof priceOptions[number][0]) ? urlPrice : "";
    setPriceRange(restoredPrice);
    setDraftPriceRange(restoredPrice);
    setSort(typeof saved.sort === "string" ? saved.sort : initialSort);
    setPage(Math.max(1, Math.floor(saved.page)));
    setSearch(typeof saved.search === "string" ? saved.search : initialSearch);
  }, [initialSearch, initialSort]);
  const restoringListRef = useProductListReturnState({ listId: `jewelry-catalog:${initialSearch.trim().toLocaleLowerCase("vi")}`, state: returnState, onRestore: restoreCollectionState, readyKey: page });

  const lastUrlPrice = useRef(initialPriceRange);
  useEffect(() => {
    if (lastUrlPrice.current === priceRange) return;
    lastUrlPrice.current = priceRange;
    const url = new URL(window.location.href);
    if (priceRange) url.searchParams.set("gia", priceRange);
    else url.searchParams.delete("gia");
    window.history.pushState(null, "", url.pathname + url.search + url.hash);
  }, [priceRange]);
  useEffect(() => {
    const onPop = () => {
      const value = new URLSearchParams(window.location.search).get("gia") || "";
      const next = validPriceRanges.has(value as typeof priceOptions[number][0]) ? value : "";
      lastUrlPrice.current = next;
      setPriceRange(next); setDraftPriceRange(next); setPage(1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    const clearCatalogPageCache = () => {
      catalogPageClientCache.clear();
      setPrefetchedPage(null);
      setCatalogCacheRevision((revision) => revision + 1);
    };
    window.addEventListener("geme:catalog-changed", clearCatalogPageCache);
    window.addEventListener("geme:catalog-client-cache-clear", clearCatalogPageCache);
    return () => {
      window.removeEventListener("geme:catalog-changed", clearCatalogPageCache);
      window.removeEventListener("geme:catalog-client-cache-clear", clearCatalogPageCache);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!filtersOpen || !isMobile) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const panel = filterPanelRef.current;
    panel?.focus();
    document.body.style.overflow = "hidden";

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setFiltersOpen(false);
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusable = Array.from(panel.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])"))
        .filter((element) => element.offsetParent !== null);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
        panel.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [filtersOpen, isMobile]);

  const selectedCatalogRoot = useMemo(() => {
    let current = categories.find((category) => category.id === (selectedTypes[0] || initialCategoryId));
    while (current?.parentId) current = categories.find((category) => category.id === current?.parentId);
    return current;
  }, [categories, initialCategoryId, selectedTypes]);
  const categoryKind = selectedCatalogRoot?.kind || "JEWELRY";
  const enabledCategories = useMemo(() => categories
    .filter((category) => category.status === "ACTIVE" && category.usage === "PRODUCT_CATEGORY" && category.kind === categoryKind && category.level > 1)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi")), [categories, categoryKind]);
  const activeFacets = filtersOpen ? draftFacets : facets;
  const stoneCounts = useMemo(() => new Map(activeFacets.stones.map((stone) => [stone.slug, stone.count])), [activeFacets]);
  const enabledStones = useMemo(() => materials
    .filter((item) => item.active && item.kind === "STONE" && item.scope === (categoryKind === "OTHER" ? "OTHER" : categoryKind === "GEMSTONE" ? "GEMSTONE" : "JEWELRY"))
    .map((item) => ({ id: item.id, slug: item.slug, name: item.name, sortOrder: item.sortOrder }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "vi")), [materials, categoryKind]);
  const categoryDescendants = useMemo(() => new Map(categories.map((root) => {
    const found = new Set([root.id]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const category of categories) {
        if (category.parentId && found.has(category.parentId) && !found.has(category.id)) {
          found.add(category.id);
          changed = true;
        }
      }
    }
    return [root.id, found];
  })), [categories]);
  const categoryFacetCounts = useMemo(() => new Map(activeFacets.categories.map((category) => [category.id, category.count])), [activeFacets]);
  const categoryOptions = useMemo(() => {
    const ids = new Set(enabledCategories.map((category) => category.id));
    const visited = new Set<string>();
    const options: Array<{ category: StoreCategory; depth: number; count: number }> = [];
    const visit = (category: StoreCategory, depth: number) => {
      if (visited.has(category.id)) return;
      visited.add(category.id);
      options.push({ category, depth, count: categoryFacetCounts.get(category.id) || 0 });
      enabledCategories.filter((child) => child.parentId === category.id).forEach((child) => visit(child, depth + 1));
    };
    enabledCategories.filter((category) => !category.parentId || !ids.has(category.parentId)).forEach((category) => visit(category, 0));
    enabledCategories.forEach((category) => visit(category, 0));
    return options.filter((option) => option.count > 0);
  }, [enabledCategories, categoryFacetCounts]);
  const enabledCategoryMap = useMemo(() => new Map(enabledCategories.map((category) => [category.id, category])), [enabledCategories]);
  const categoryContext = useMemo(() => resolveProductCategoryContext(selectedTypes, enabledCategoryMap), [selectedTypes, enabledCategoryMap]);
  const draftCategoryContext = useMemo(() => resolveProductCategoryContext(filtersOpen ? draftTypes : selectedTypes, enabledCategoryMap), [filtersOpen, draftTypes, selectedTypes, enabledCategoryMap]);
  const mainCategoryOptions = useMemo(() => {
    const roots = categoryOptions.filter(({ depth }) => depth === 0);
    return roots.length ? roots : categoryOptions;
  }, [categoryOptions]);
  const categoryContextChildren = useMemo(() => categoryContext
    ? categoryOptions.filter(({ category }) => category.parentId === categoryContext.id)
    : [], [categoryOptions, categoryContext]);
  const filterCategoryOptions = useMemo(() => draftCategoryContext
    ? categoryOptions.filter(({ category }) => category.parentId === draftCategoryContext.id)
    : categoryOptions, [categoryOptions, draftCategoryContext]);
  const isAllOtherProductsView = categoryKind === "OTHER" && (!draftCategoryContext || draftCategoryContext.level === 1);
  const showCategoryFacet = !isAllOtherProductsView && (!draftCategoryContext || filterCategoryOptions.length > 0);
  const tabs = categoryContext
    ? categoryContext.level > 1 && categoryContext.parentId
      ? categoryOptions.filter(({ category }) => category.parentId === categoryContext.parentId)
      : categoryContextChildren
    : mainCategoryOptions;
  const availableStones = useMemo(() => enabledStones.filter((stone) => (stoneCounts.get(stone.slug) || 0) > 0), [enabledStones, stoneCounts]);
  const normalizedStoneSearch = useMemo(() => stoneSearch.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi").trim(), [stoneSearch]);
  const visibleStones = useMemo(() => availableStones.filter((stone) => {
    const name = stone.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLocaleLowerCase("vi");
    return !normalizedStoneSearch || name.includes(normalizedStoneSearch);
  }), [availableStones, normalizedStoneSearch]);
  const draftStoneOptions = useMemo(() => draftStones.map((slug) => enabledStones.find((stone) => stone.slug === slug) || {
    id: slug,
    slug,
    name: slug === initialStoneSlug && initialStoneName ? initialStoneName : slug,
    sortOrder: 0,
  }), [draftStones, enabledStones, initialStoneName, initialStoneSlug]);
  const sizeOptions = activeFacets.sizes;
  useEffect(() => {
    const available = new Set(sizeOptions.map(({ size }) => size));
    if (filtersOpen) setDraftSizes((current) => current.filter((size) => available.has(size)));
    else setSelectedSizes((current) => current.filter((size) => available.has(size)));
  }, [filtersOpen, sizeOptions]);
  const selectedSizeSet = useMemo(() => new Set(facets.sizes.map(({ size }) => size)), [facets]);
  const appliedSizes = useMemo(() => selectedTypes.length ? selectedSizes.filter((size) => selectedSizeSet.has(size)) : [], [selectedTypes.length, selectedSizes, selectedSizeSet]);
  const pageCount = Math.max(1, Math.ceil(total / PRODUCTS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const visibleProducts = products;
  const catalogRequestOptions = { kind: categoryKind, categoryIds: selectedTypes, stoneSlugs: selectedStones, sizes: appliedSizes, priceRange, sort, search };
  const currentCatalogUrl = catalogPageUrl({ ...catalogRequestOptions, page });
  const nextCatalogUrl = currentPage < pageCount
    ? catalogPageUrl({ ...catalogRequestOptions, page: currentPage + 1 })
    : "";
  const nextPageProducts = prefetchedPage?.url === nextCatalogUrl ? prefetchedPage.data.products : [];

  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const filterStateKey = JSON.stringify([selectedTypes, selectedStones, appliedSizes, priceRange, sort, search]);
  const previousFilterStateKey = useRef(filterStateKey);
  useEffect(() => {
    if (previousFilterStateKey.current === filterStateKey) return;
    previousFilterStateKey.current = filterStateKey;
    if (restoringListRef.current) return;
    setPage(1);
  }, [filterStateKey, restoringListRef]);

  const requestKey = JSON.stringify([selectedTypes, selectedStones, appliedSizes, priceRange, sort, search, page]);
  const initialRequestKey = useRef<string | null>(requestKey);
  useEffect(() => {
    if (initialRequestKey.current !== null) {
      const initialKey = initialRequestKey.current;
      initialRequestKey.current = null;
      if (initialKey === requestKey) return;
    }
    let active = true;
    const controller = new AbortController();
    const cached = readCatalogPageClientCache(currentCatalogUrl);
    if (cached) {
      setProducts(cached.products);
      setTotal(Math.max(0, Number(cached.total) || 0));
      setFacets(cached.facets || { categories: [], stones: [], sizes: [] });
      setDraftFacets(cached.facets || { categories: [], stones: [], sizes: [] });
      setConnected(true);
      setCatalogLoading(false);
      return;
    }
    setCatalogLoading(true);
    void fetch(currentCatalogUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Không thể tải danh sách sản phẩm.");
        return await response.json() as CatalogPageData;
      })
      .then((result) => {
        if (!active) return;
        writeCatalogPageClientCache(currentCatalogUrl, result);
        setProducts(Array.isArray(result.products) ? result.products : []);
        setTotal(Math.max(0, Number(result.total) || 0));
        setFacets(result.facets || { categories: [], stones: [], sizes: [] });
        setDraftFacets(result.facets || { categories: [], stones: [], sizes: [] });
        setConnected(true);
      })
      .catch(() => {
        if (active && !controller.signal.aborted) setConnected(false);
      })
      .finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [requestKey, currentCatalogUrl, selectedTypes, selectedStones, appliedSizes, priceRange, sort, search, page, catalogCacheRevision]);

  useEffect(() => {
    if (!nextCatalogUrl || !connected) {
      setPrefetchedPage(null);
      return;
    }
    const cached = readCatalogPageClientCache(nextCatalogUrl);
    if (cached) {
      setPrefetchedPage({ url: nextCatalogUrl, data: cached });
      return;
    }

    setPrefetchedPage(null);
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(nextCatalogUrl, { signal: controller.signal })
        .then(async (response) => {
          if (!response.ok) throw new Error("Không thể chuẩn bị trang sản phẩm tiếp theo.");
          return await response.json() as CatalogPageData;
        })
        .then((data) => {
          if (!active) return;
          writeCatalogPageClientCache(nextCatalogUrl, data);
          setPrefetchedPage({ url: nextCatalogUrl, data });
        })
        .catch(() => undefined);
    }, 700);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [nextCatalogUrl, connected, catalogCacheRevision]);

  const draftCategoryKey = JSON.stringify(draftTypes);
  const selectedCategoryKey = JSON.stringify(selectedTypes);
  useEffect(() => {
    if (!filtersOpen) {
      setDraftFacets(facets);
      return;
    }
    if (draftCategoryKey === selectedCategoryKey) {
      setDraftFacets(facets);
      return;
    }
    let active = true;
    const controller = new AbortController();
    const url = catalogPageUrl({ kind: categoryKind, categoryIds: draftTypes, stoneSlugs: [], sort, search, facetsOnly: true });
    void fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Không thể tải bộ lọc sản phẩm.");
        return await response.json() as { facets: StoreCatalogPageFacets };
      })
      .then((result) => { if (active && result.facets) setDraftFacets(result.facets); })
      .catch(() => undefined);
    return () => { active = false; controller.abort(); };
  }, [filtersOpen, draftCategoryKey, selectedCategoryKey, draftTypes, sort, search, facets]);

  const toggle = (value: string, current: string[], update: (next: string[]) => void) => update(current.includes(value) ? current.filter((item) => item !== value) : [...current, value]);
  const toggleContextCategory = (categoryId: string) => {
    const context = draftCategoryContext;
    if (!context) {
      toggle(categoryId, draftTypes, setDraftTypes);
      return;
    }
    const childIds = new Set(filterCategoryOptions.map(({ category }) => category.id));
    setDraftTypes((current) => {
      const currentChildren = current.includes(context.id) ? [] : current.filter((id) => childIds.has(id));
      const nextChildren = currentChildren.includes(categoryId)
        ? currentChildren.filter((id) => id !== categoryId)
        : [...currentChildren, categoryId];
      return nextChildren.length ? nextChildren : [context.id];
    });
  };
  const openFilters = () => {
    setDraftTypes(selectedTypes);
    setDraftStones(selectedStones);
    setDraftSizes(selectedSizes);
    setDraftPriceRange(priceRange);
    setDraftFacets(facets);
    setFiltersOpen((open) => !open);
  };
  const applyFilters = () => {
    setSelectedTypes(draftTypes);
    setSelectedStones(draftStones);
    const validSizes = new Set(sizeOptions.map(({ size }) => size));
    setSelectedSizes(draftTypes.length ? draftSizes.filter((size) => validSizes.has(size)) : []);
    setPriceRange(draftPriceRange);
    setPage(1);
    setFiltersOpen(false);
  };
  const reset = () => {
    const defaultTypes = initialCategoryId ? [initialCategoryId] : [];
    setSelectedTypes(defaultTypes); setSelectedStones([]); setSelectedSizes([]); setPriceRange("");
    setDraftTypes(defaultTypes); setDraftStones([]); setDraftSizes([]); setDraftPriceRange("");
    setSearch("");
    const url = new URL(window.location.href);
    url.searchParams.delete("search");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    setPage(1);
  };
  const activeFilterCount = selectedTypes.length + selectedStones.length + appliedSizes.length + Number(Boolean(priceRange)) + Number(Boolean(search));
  const selectedCategoryName = selectedTypes.length === 1 ? categories.find((category) => category.id === selectedTypes[0])?.name || initialCategory : undefined;
  const selectedStoneName = selectedStones.length === 1 ? enabledStones.find((stone) => stone.slug === selectedStones[0])?.name || initialStoneName : undefined;
  const title = search ? `Kết quả tìm kiếm · ${search}` : selectedCategoryName ? selectedCategoryName + (selectedStoneName ? ` · ${selectedStoneName}` : "") : selectedStoneName ? `Trang sức ${selectedStoneName}` : sort === "best-selling" ? "Sản phẩm bán chạy" : "Tất cả sản phẩm";

  return <section className="catalog-shell catalog-jewelry-toolbar" id="san-pham" aria-label="Danh sách sản phẩm" aria-busy={catalogLoading}>
    <StoreProductImageWarmQueue currentProducts={visibleProducts} nextProducts={nextPageProducts} />
    <div className="new-arrivals-toolbar">
      <div className="new-arrivals-heading-row">
        <h2>{title}</h2>
        {!catalogLoading && <p role="status" aria-live="polite">{connected ? `${total} sản phẩm` : "Không thể tải dữ liệu sản phẩm"}</p>}
      </div>
      <div className="new-arrivals-tabs" role="group" aria-label="Lọc theo loại trang sức">
        <button type="button" className={categoryContext ? selectedTypes.length === 1 && selectedTypes[0] === categoryContext.id ? "is-selected" : "" : !selectedTypes.length ? "is-selected" : ""} aria-pressed={categoryContext ? selectedTypes.length === 1 && selectedTypes[0] === categoryContext.id : !selectedTypes.length} onClick={() => {
          const allCategoryTypes = categoryContext ? [categoryContext.id] : [];
          setSelectedTypes(allCategoryTypes); setDraftTypes(allCategoryTypes);
          setSelectedStones([]); setDraftStones([]);
          setSelectedSizes([]); setDraftSizes([]);
          setPriceRange(""); setDraftPriceRange("");
          setPage(1);
        }}>{categoryContext ? "Tất cả sản phẩm" : "Tất cả"}</button>
        {tabs.map(({ category }) => {
          const selected = selectedTypes.includes(category.id) || selectedTypes.some((id) => categoryDescendants.get(category.id)?.has(id));
          return <button type="button" key={category.id} className={selected ? "is-selected" : ""} aria-pressed={selected} onClick={() => {
            setSelectedTypes([category.id]); setDraftTypes([category.id]);
            // Switching from one jewelry category to another must show the
            // complete category, not retain a stone/size/price filter from
            // the previously selected category.
            setSelectedStones([]); setDraftStones([]);
            setSelectedSizes([]); setDraftSizes([]);
            setPriceRange(""); setDraftPriceRange("");
            setPage(1);
          }}>{category.name}</button>;
        })}
      </div>
      {categoryContext && categoryContextChildren.length > 0 && <div className="new-arrivals-tabs catalog-subcategory-tabs" role="group" aria-label={`Danh mục con của ${categoryContext.name}`}>
        <span className="catalog-subcategory-label">Danh mục con</span>
        <button type="button" className={selectedTypes.includes(categoryContext.id) ? "is-selected" : ""} aria-pressed={selectedTypes.includes(categoryContext.id)}
          onClick={() => { setSelectedTypes([categoryContext.id]); setDraftTypes([categoryContext.id]); setSelectedStones([]); setDraftStones([]); setSelectedSizes([]); setDraftSizes([]); setPriceRange(""); setDraftPriceRange(""); setPage(1); }}>Tất cả {categoryContext.name}</button>
        {categoryContextChildren.map(({ category }) => <button type="button" key={category.id}
          className={selectedTypes.includes(category.id) ? "is-selected" : ""} aria-pressed={selectedTypes.includes(category.id)}
          onClick={() => { setSelectedTypes([category.id]); setDraftTypes([category.id]); setSelectedStones([]); setDraftStones([]); setSelectedSizes([]); setDraftSizes([]); setPriceRange(""); setDraftPriceRange(""); setPage(1); }}>{category.name}</button>)}
      </div>}
      <div className="new-arrivals-actions">
        <button type="button" className="new-arrivals-filter-toggle" aria-expanded={filtersOpen} aria-controls="catalog-filter-panel" onClick={openFilters}>
          Bộ lọc{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}<span aria-hidden="true">{filtersOpen ? "−" : "+"}</span>
        </button>
        <label className="new-arrivals-sort"><span>Sắp xếp</span><select value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); }}>
          <option value="newest">Mới nhất ↓</option><option value="best-selling">Bán chạy</option><option value="price-asc">Giá tăng dần</option><option value="price-desc">Giá giảm dần</option>
        </select></label>
      </div>
    </div>

    {filtersOpen && <>
      <button type="button" className="new-arrivals-filter-overlay" aria-hidden={!isMobile} tabIndex={isMobile ? 0 : -1} aria-label="Đóng bộ lọc" onClick={() => setFiltersOpen(false)} />
      <div className="new-arrivals-filter-panel" id="catalog-filter-panel" ref={filterPanelRef} role={isMobile ? "dialog" : undefined} aria-modal={isMobile ? true : undefined} aria-labelledby="catalog-filter-title" tabIndex={isMobile ? -1 : undefined}>
        <div className="new-arrivals-filter-header"><h3 id="catalog-filter-title">Bộ lọc</h3><button type="button" aria-label="Đóng bộ lọc" onClick={() => setFiltersOpen(false)}>×</button></div>
        <div className="new-arrivals-filter-primary">
          {showCategoryFacet && filterCategoryOptions.length > 0 && <fieldset>
            <legend>{draftCategoryContext ? "Danh mục con" : "Loại sản phẩm"}</legend>
            {filterCategoryOptions.map(({ category, depth, count }) => <label key={category.id} style={{ marginInlineStart: draftCategoryContext ? 0 : Math.min(depth, 3) * 12 }}><input type="checkbox" checked={draftTypes.includes(category.id)} onChange={() => toggleContextCategory(category.id)} />{category.name} <span>({count})</span></label>)}
          </fieldset>}
          {availableStones.length > 0 && <fieldset className="new-arrivals-stone-fieldset">
            <legend>Loại đá</legend>
            <label className="new-arrivals-stone-search">
              <span aria-hidden="true">⌕</span>
              <input type="search" aria-label="Tìm kiếm loại đá" placeholder="Tìm kiếm loại đá..." value={stoneSearch} onChange={(event) => setStoneSearch(event.target.value)} />
            </label>
            {draftStoneOptions.length > 0 && <div className="new-arrivals-stone-selected" aria-label={`${draftStoneOptions.length} loại đá đang chọn`}>
              <span className="new-arrivals-stone-selected-count">{draftStoneOptions.length} đang chọn</span>
              {draftStoneOptions.map((stone) => <button type="button" key={stone.slug} aria-label={`Bỏ chọn ${stone.name}`} onClick={() => setDraftStones((current) => current.filter((slug) => slug !== stone.slug))}>{stone.name}<span aria-hidden="true">×</span></button>)}
            </div>}
            <div className="new-arrivals-stone-options" aria-label="Các loại đá">
              {visibleStones.length > 0 ? visibleStones.map((stone) => <label className="new-arrivals-stone-option" key={stone.id}>
                <input type="checkbox" checked={draftStones.includes(stone.slug)} onChange={() => toggle(stone.slug, draftStones, setDraftStones)} />
                <span>{stone.name}<small>({stoneCounts.get(stone.slug) || 0})</small></span>
              </label>) : <p className="new-arrivals-stone-empty">Không tìm thấy loại đá phù hợp.</p>}
            </div>
          </fieldset>}
          {sizeOptions.length > 0 && <fieldset>
            <legend>Kích thước</legend>
            <p className="catalog-size-filter-note">Chỉ áp dụng cho sản phẩm có biến thể kích thước trong danh mục đang chọn.</p>
            {sizeOptions.map(({ size, count }) => <label key={size}><input type="checkbox" checked={draftSizes.includes(size)} onChange={() => toggle(size, draftSizes, setDraftSizes)} />{size} <span>({count})</span></label>)}
          </fieldset>}
        </div>
        <div className="new-arrivals-filter-secondary">
          <fieldset className="new-arrivals-price-fieldset">
            <legend>Khoảng giá</legend>
            <label><input type="radio" name="catalog-price" checked={!draftPriceRange} onChange={() => setDraftPriceRange("")} />Tất cả mức giá</label>
            {priceOptions.map(([value, label]) => <label key={value}><input type="radio" name="catalog-price" checked={draftPriceRange === value} onChange={() => setDraftPriceRange(value)} />{label}</label>)}
          </fieldset>
        </div>
        <div className="new-arrivals-filter-actions">
          <button type="button" className="new-arrivals-reset" onClick={reset}>Xóa bộ lọc</button>
          <button type="button" className="new-arrivals-apply" onClick={applyFilters}>Áp dụng</button>
        </div>
      </div>
    </>}

    <div className="catalog-results">
      {total === 0 && activeFilterCount > 0
        ? <CatalogEditorialGrid products={[]} promotions={promotions} connected={connected} editorialPromos={editorialPromos} activeFilters catalogProductCount={0} showEditorialPromos={currentPage === 1} />
        : <CatalogEditorialGrid products={visibleProducts} promotions={promotions} connected={connected} editorialPromos={editorialPromos} activeFilters={activeFilterCount > 0} catalogProductCount={total} showEditorialPromos={currentPage === 1} />}
    </div>
    <ProductPagination page={currentPage} pageCount={pageCount} onPageChange={(nextPage) => {
      setPage(nextPage);
      document.getElementById("san-pham")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }} />
  </section>;
}
