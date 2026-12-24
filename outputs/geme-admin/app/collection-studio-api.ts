import { apiBaseUrl } from "../lib/api";
export async function studioRequest<T>(path: string, method = "GET", body?: unknown, signal?: AbortSignal): Promise<T> {
  const response=await fetch(apiBaseUrl+"/admin/collections"+path,{method,credentials:"include",cache:"no-store",signal,
    headers:{"Content-Type":"application/json"}, ...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(Array.isArray(data.message)?data.message.join(" "):data.message || "Không thể xử lý yêu cầu ("+response.status+").");
  return data as T;
}
export async function catalogRequest<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response=await fetch(apiBaseUrl+"/"+path,{credentials:"include",cache:"no-store",signal});
  if (!response.ok) throw new Error("Không tải được danh mục sản phẩm.");
  return response.json() as Promise<T>;
}
