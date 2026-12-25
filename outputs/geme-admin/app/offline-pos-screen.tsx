"use client";

import { useEffect, useState } from "react";
import { adminPath } from "../lib/api";
import OrderCreateWorkspace from "./order-create-workspace";
import type { AdminProduct } from "./products-workspace";
import type { BankQrSettings } from "./bank-qr";
import { listOfflineOrders, loadOfflinePosGrant, loadOfflinePosSnapshot, type OfflineOrderRecord, type OfflinePosGrant } from "./offline-pos-store";
import { enqueueOfflinePosOrder } from "./offline-pos-queue";

export default function OfflinePosScreen() {
  const [grant,setGrant]=useState<OfflinePosGrant>();
  const [snapshot,setSnapshot]=useState<Awaited<ReturnType<typeof loadOfflinePosSnapshot>>>();
  const [orders,setOrders]=useState<OfflineOrderRecord[]>([]);
  const [ready,setReady]=useState(false);
  useEffect(()=>{
    let active=true;
    const lock=()=>{setGrant(undefined);setSnapshot(undefined);setOrders([]);};
    void (async()=>{
      const saved=await loadOfflinePosGrant();
      const catalog=saved&&await loadOfflinePosSnapshot(saved);
      const queue=saved&&catalog?(await listOfflineOrders()).filter(o=>o.adminId===saved.adminId&&o.deviceId===saved.deviceId&&o.status!=="SYNCED"):[];
      if(active&&saved&&catalog){setGrant(saved);setSnapshot(catalog);setOrders(queue);}
    })().catch(()=>undefined).finally(()=>{if(active)setReady(true);});
    const onStorage=(event:StorageEvent)=>{if(event.key==="geme-pos-lock")lock();};
    window.addEventListener("storage",onStorage);
    const timer=window.setInterval(()=>{void loadOfflinePosGrant().then(saved=>{if(!saved)lock();}).catch(lock);},15000);
    return()=>{active=false;window.clearInterval(timer);window.removeEventListener("storage",onStorage);};
  },[]);
  if(!ready)return <main className="workspace-loading">Đang kiểm tra quyền POS offline…</main>;
  if(!grant||!snapshot)return <main className="offline-pos-blocked"><h1>POS offline đang khóa</h1><p>Kết nối mạng và cấp quyền POS trên thiết bị này trước khi bán hàng.</p><a href={adminPath("/")}>Mở GEME Admin</a></main>;
  return <main className="page-content">
    <section className="offline-pos-banner"><strong>POS offline</strong><p>{orders.length} đơn chờ xử lý. Kết nối mạng và đăng nhập cùng tài khoản để đồng bộ.</p><a href={adminPath("/")}>Mở Admin khi có mạng</a></section>
    <OrderCreateWorkspace products={snapshot.products as AdminProduct[]} customers={[]} offline offlineOrders={orders} offlineStockReserves={snapshot.reserves}
      onBack={()=>window.location.assign(adminPath("/"))}
      onCreateCustomer={async()=>{throw new Error("Cần kết nối mạng để tạo khách hàng.");}}
      onLoadBankQr={async()=>snapshot.bankQr as BankQrSettings}
      onCreateOrder={async order=>{
        const record=await enqueueOfflinePosOrder(order,crypto.randomUUID(),snapshot.products as AdminProduct[],snapshot.reserves,grant);
        setOrders(current=>[...current,record]);
        return {id:record.id,offline:true};
      }}/>
  </main>;
}
