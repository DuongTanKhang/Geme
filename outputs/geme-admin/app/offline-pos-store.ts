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
  adminId?: string;
  deviceId?: string;
};

export type OfflinePosGrant = {
  version: 1; adminId: string; deviceId: string; registeredAt: string;
  expiresAt: number; permission: "orders.write"; token: string; publicKey: JsonWebKey;
};
type CatalogSnapshot = {
  version: 1; adminId: string; deviceId: string; generatedAt: string; expiresAt: number;
  permission: "orders.write"; complete: true; products: unknown[];
  reserves: Record<string, number>; bankQr?: unknown;
};
const scopeKey = (grant: Pick<OfflinePosGrant, "adminId" | "deviceId">) => `v1:${grant.adminId}:${grant.deviceId}`;
const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));

export async function verifyLocalOfflineGrant(grant: OfflinePosGrant | undefined, adminId?: string): Promise<boolean> {
  if (!grant || grant.version !== 1 || grant.permission !== "orders.write" || !grant.adminId ||
    (adminId && grant.adminId !== adminId) || !Number.isFinite(grant.expiresAt) || grant.expiresAt <= Date.now()) return false;
  try {
    if (grant.deviceId !== await getOfflinePosDeviceId()) return false;
    const [payload, signature, extra] = grant.token.split(".");
    if (!payload || !signature || extra) return false;
    const signed = JSON.parse(new TextDecoder().decode(decode(payload))) as OfflinePosGrant;
    if (signed.version !== grant.version || signed.adminId !== grant.adminId || signed.deviceId !== grant.deviceId ||
      signed.registeredAt !== grant.registeredAt || signed.expiresAt !== grant.expiresAt || signed.permission !== grant.permission) return false;
    const key = await crypto.subtle.importKey("jwk", grant.publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, decode(signature), new TextEncoder().encode(payload));
  } catch { return false; }
}

export async function saveOfflinePosGrant(grant: OfflinePosGrant) {
  if (!await verifyLocalOfflineGrant(grant)) throw new Error("Quyền POS offline không hợp lệ.");
  await runTransaction([META_STORE], "readwrite", tx => tx.objectStore(META_STORE).put(grant, "activeGrantV1"));
}
export async function loadOfflinePosGrant(adminId?: string): Promise<OfflinePosGrant | undefined> {
  const grant = await runTransaction([META_STORE], "readonly", tx => tx.objectStore(META_STORE).get("activeGrantV1")) as OfflinePosGrant | undefined;
  return await verifyLocalOfflineGrant(grant, adminId) ? grant : undefined;
}
export async function saveOfflinePosSnapshot(grant: OfflinePosGrant, products: unknown[], reserves: Record<string, number>, bankQr?: unknown) {
  if (!await verifyLocalOfflineGrant(grant)) throw new Error("Quyền POS offline đã hết hạn.");
  const snapshot: CatalogSnapshot = { version: 1, adminId: grant.adminId, deviceId: grant.deviceId, generatedAt: new Date().toISOString(),
    expiresAt: grant.expiresAt, permission: "orders.write", complete: true, products, reserves, bankQr };
  await runTransaction([CATALOG_STORE, META_STORE], "readwrite", tx => {
    const request = tx.objectStore(META_STORE).get("activeGrantV1");
    request.onsuccess = () => {
      if ((request.result as OfflinePosGrant | undefined)?.token === grant.token)
        tx.objectStore(CATALOG_STORE).put(snapshot, scopeKey(grant));
    };
    return request;
  });
}
export async function loadOfflinePosSnapshot(grant: OfflinePosGrant): Promise<CatalogSnapshot | undefined> {
  if (!await verifyLocalOfflineGrant(grant)) return undefined;
  const snapshot = await runTransaction([CATALOG_STORE], "readonly", tx => tx.objectStore(CATALOG_STORE).get(scopeKey(grant))) as CatalogSnapshot | undefined;
  return snapshot?.version === 1 && snapshot.complete && snapshot.adminId === grant.adminId && snapshot.deviceId === grant.deviceId &&
    snapshot.permission === "orders.write" && snapshot.expiresAt > Date.now() ? snapshot : undefined;
}
export async function lockOfflinePos() {
  const grant = await runTransaction([META_STORE], "readonly", tx => tx.objectStore(META_STORE).get("activeGrantV1")) as OfflinePosGrant | undefined;
  await runTransaction([META_STORE, CATALOG_STORE], "readwrite", tx => {
    if (grant?.adminId && grant?.deviceId) tx.objectStore(CATALOG_STORE).delete(scopeKey(grant));
    tx.objectStore(CATALOG_STORE).delete("products");
    for (const key of ["activeGrantV1", "deviceAuthorized", "catalogSavedAt", "bankQrSettings", "stockReserves"]) tx.objectStore(META_STORE).delete(key);
    return tx.objectStore(META_STORE).get("activeGrantV1");
  });
  try { localStorage.setItem("geme-pos-lock", crypto.randomUUID()); } catch { /* storage unavailable */ }
}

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

export async function getOfflinePosDeviceId(): Promise<string> {
  const db=await openDatabase();
  try {
    return await new Promise<string>((resolve,reject)=>{
      const tx=db.transaction(META_STORE,"readwrite"), store=tx.objectStore(META_STORE);
      const request=store.get("deviceId");
      let value="";
      request.onsuccess=()=>{value=typeof request.result==="string"?request.result:crypto.randomUUID();if(!request.result)store.put(value,"deviceId");};
      tx.oncomplete=()=>resolve(value);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });
  } finally {db.close();}
}

export async function queueOfflineOrder(record: OfflineOrderRecord, grant: OfflinePosGrant) {
  await runTransaction([ORDER_STORE,META_STORE], "readwrite", transaction=>{
    const request=transaction.objectStore(META_STORE).get("activeGrantV1");
    request.onsuccess=()=>{
      if((request.result as OfflinePosGrant|undefined)?.token!==grant.token||grant.expiresAt<=Date.now())transaction.abort();
      else transaction.objectStore(ORDER_STORE).put(record);
    };
    return request;
  });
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
