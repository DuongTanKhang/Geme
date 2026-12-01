"use client";

const DATABASE_NAME = "geme-pos-offline";
const DATABASE_VERSION = 1;
const CATALOG_STORE = "catalog";
const ORDER_STORE = "orders";
const META_STORE = "meta";

export type OfflineOrderRecord = {
  id: string;
  idempotencyKey: string;
  createdAt: string;
  status: "QUEUED" | "SYNCING" | "SYNCED" | "REVIEW";
  payload: Record<string, unknown>;
  error?: string;
  serverOrder?: Record<string, unknown>;
};

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") return Promise.reject(new Error("Trình duyệt này không hỗ trợ lưu bán hàng offline."));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(CATALOG_STORE)) db.createObjectStore(CATALOG_STORE);
      if (!db.objectStoreNames.contains(ORDER_STORE)) db.createObjectStore(ORDER_STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Không mở được kho offline trên thiết bị."));
    request.onblocked = () => reject(new Error("Kho offline đang được tab khác sử dụng. Đóng các tab GEME Admin rồi thử lại."));
  });
}

async function runTransaction<T>(storeNames: string[], mode: IDBTransactionMode, run: (transaction: IDBTransaction) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(storeNames, mode);
      const request = run(transaction);
      let result = undefined as T;
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error || new Error("Không đọc/ghi được kho offline."));
      transaction.oncomplete = () => resolve(result);
      transaction.onerror = () => reject(transaction.error || new Error("Giao dịch offline thất bại."));
      transaction.onabort = () => reject(transaction.error || new Error("Giao dịch offline bị hủy."));
    });
  } finally {
    db.close();
  }
}

export function saveOfflineCatalog(products: unknown[], savedAt = new Date().toISOString()) {
  return runTransaction([CATALOG_STORE, META_STORE], "readwrite", (transaction) => {
    transaction.objectStore(CATALOG_STORE).put(products, "products");
    return transaction.objectStore(META_STORE).put(savedAt, "catalogSavedAt");
  });
}

export function loadOfflineCatalog(): Promise<unknown[] | undefined> {
  return runTransaction([CATALOG_STORE], "readonly", (transaction) => transaction.objectStore(CATALOG_STORE).get("products"));
}

export function getOfflineCatalogSavedAt(): Promise<string | undefined> {
  return runTransaction([META_STORE], "readonly", (transaction) => transaction.objectStore(META_STORE).get("catalogSavedAt"));
}

export function saveOfflineBankQrSettings(settings: unknown) {
  return runTransaction([META_STORE], "readwrite", (transaction) => transaction.objectStore(META_STORE).put(settings, "bankQrSettings"));
}

export function loadOfflineBankQrSettings<T>(): Promise<T | undefined> {
  return runTransaction([META_STORE], "readonly", (transaction) => transaction.objectStore(META_STORE).get("bankQrSettings"));
}

export function saveOfflineStockReserves(reserves: Record<string, number>) {
  return runTransaction([META_STORE], "readwrite", (transaction) => transaction.objectStore(META_STORE).put(reserves, "stockReserves"));
}

export function loadOfflineStockReserves(): Promise<Record<string, number> | undefined> {
  return runTransaction([META_STORE], "readonly", (transaction) => transaction.objectStore(META_STORE).get("stockReserves"));
}

export async function getOfflinePosDeviceId(): Promise<string> {
  const existing = await runTransaction([META_STORE], "readonly", (transaction) => transaction.objectStore(META_STORE).get("deviceId"));
  if (typeof existing === "string" && existing.length >= 16) return existing;
  const value = crypto.randomUUID();
  await runTransaction([META_STORE], "readwrite", (transaction) => transaction.objectStore(META_STORE).put(value, "deviceId"));
  return value;
}

export function saveOfflinePosAuthorization(authorized: boolean) {
  return runTransaction([META_STORE], "readwrite", (transaction) => transaction.objectStore(META_STORE).put(authorized, "deviceAuthorized"));
}

export function loadOfflinePosAuthorization(): Promise<boolean | undefined> {
  return runTransaction([META_STORE], "readonly", (transaction) => transaction.objectStore(META_STORE).get("deviceAuthorized"));
}

export async function queueOfflineOrder(record: OfflineOrderRecord) {
  await runTransaction([ORDER_STORE], "readwrite", (transaction) => transaction.objectStore(ORDER_STORE).put(record));
  return record;
}

export function listOfflineOrders(): Promise<OfflineOrderRecord[]> {
  return runTransaction([ORDER_STORE], "readonly", (transaction) => transaction.objectStore(ORDER_STORE).getAll());
}

export async function updateOfflineOrder(id: string, patch: Partial<OfflineOrderRecord>) {
  const current = (await runTransaction([ORDER_STORE], "readonly", (transaction) => transaction.objectStore(ORDER_STORE).get(id))) as OfflineOrderRecord | undefined;
  if (!current) return undefined;
  const next = { ...current, ...patch };
  await runTransaction([ORDER_STORE], "readwrite", (transaction) => transaction.objectStore(ORDER_STORE).put(next));
  return next;
}

export function deleteOfflineOrder(id: string) {
  return runTransaction([ORDER_STORE], "readwrite", (transaction) => transaction.objectStore(ORDER_STORE).delete(id));
}
