export type OrderFilters = { search: string; status: string; payment: string; shipping: string; channel: string; dateFrom: string; dateTo: string };
const statuses: Record<string,string> = { "Chờ thanh toán":"PENDING_PAYMENT", "Chờ xác nhận":"PENDING_CONFIRMATION", "Đang xử lý":"PROCESSING", "Đang giao":"SHIPPING", "Đã giao":"DELIVERED", "Đã hủy":"CANCELLED" };
const methods: Record<string,string> = { "Tiền mặt tại quầy":"COD", "COD (thu khi giao)":"COD", BANK_TRANSFER:"BANK_TRANSFER", MOMO:"MOMO", CREDIT_CARD:"CREDIT_CARD", OTHER:"OTHER" };
export function adminOrderQuery(filters: OrderFilters, page: number, pageSize: number, view?: "export") {
  const query = new URLSearchParams({ page:String(page), pageSize:String(pageSize) });
  if(filters.search.trim())query.set("search",filters.search.trim());
  if(statuses[filters.status])query.set("status",statuses[filters.status]);
  if(methods[filters.payment])query.set("paymentMethod",methods[filters.payment]);
  if(filters.shipping)query.set("shipping",filters.shipping);
  if(filters.channel)query.set("salesChannel",filters.channel);
  if(filters.dateFrom)query.set("dateFrom",filters.dateFrom);
  if(filters.dateTo)query.set("dateTo",filters.dateTo);
  if(view)query.set("view",view);
  return query;
}
