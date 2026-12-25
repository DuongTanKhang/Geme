import { normalizeApiBaseUrl } from "./api-base.ts";
import type { CollectionDocument } from "./collection-contract";
import { asStoreProduct, type StoreProduct } from "./store-api.ts";
const base = normalizeApiBaseUrl(process.env.GEME_API_BASE_URL || process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000/api/v1");
export type CollectionSummary = { id: string; slug: string; name: string; summary: string; coverUrl: string; desktopBannerUrl: string; mobileBannerUrl: string; featured: boolean; sortOrder: number; productCount?: number };
export type LookPool = { total: number; loadedCount: number; pageSize: number; hasMore: boolean };
export type LookContext = { kind:"landing" } | { kind:"collection"; slug:string } | { kind:"preview"; token:string };
export type CollectionView = { schemaVersion: 1; revision: number; scope: string; preview: boolean; privateMode?:boolean; document: CollectionDocument; collectionsById: Record<string,CollectionSummary>; productsById: Record<string,StoreProduct>; blockProducts: Record<string,string[]>; blockPages?: Record<string,{page:number;total:number;pageSize:number}>; lookPools?: Record<string,LookPool> };
export async function collectionFetch<T>(path: string, accessHeaders?: Record<string,string>): Promise<T | null> {
  const response = await fetch(base + "/collections/public" + path, { cache: "no-store", headers: accessHeaders, signal: AbortSignal.timeout(10000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Không tải được bộ sưu tập.");
  return response.json() as Promise<T>;
}
export async function collectionView(path: string, accessHeaders?: Record<string,string>) {
  const view=await collectionFetch<CollectionView>(path, accessHeaders);
  if (!view) return null;
  return { ...view, productsById: Object.fromEntries(Object.entries(view.productsById).map(([id,p])=>[id,asStoreProduct(p)])) };
}
