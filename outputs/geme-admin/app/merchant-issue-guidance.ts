type Row = Record<string, any>;
export function merchantIssueSummary(status: Row) {
  const issues = Array.isArray(status.itemLevelIssues) ? status.itemLevelIssues : [];
  if (issues.length) return `${issues.length} vấn đề`;
  if (Array.isArray(status.destinationStatuses) && status.destinationStatuses.length) return "Google không trả lỗi chi tiết";
  return Array.isArray(status.itemLevelIssues)
    ? "Không có lỗi được Google trả về"
    : "Chưa có cảnh báo chi tiết";
}
export function merchantDestinationStatus(status: Row, country = "VN") {
  const destinations: Row[] = Array.isArray(status.destinationStatuses) ? status.destinationStatuses : [];
  const labels: Record<string,string> = { SHOPPING_ADS:"Quảng cáo Shopping", FREE_LISTINGS:"Trang miễn phí", FREE_LOCAL_LISTINGS:"Trang địa phương", DEMAND_GEN_ADS:"Demand Gen", VIDEO_ADS:"Quảng cáo video", DEMAND_GEN_ADS_DISCOVER_SURFACE:"Demand Gen Discover" };
  return destinations.map(d => ({
    name: labels[d.reportingContext] || d.reportingContext || "Kênh Google",
    state: d.disapprovedCountries?.includes(country) ? "Bị từ chối" : d.pendingCountries?.includes(country) ? "Đang xét duyệt" : d.approvedCountries?.includes(country) ? "Đã được duyệt" : "Chưa có trạng thái tại Việt Nam",
  }));
}
export function merchantProductState(product: Row): { label: string; tone: 'ok'|'warning'|'neutral'|'error' } {
  if (product.archived === true) return { label: 'Đã lưu trữ', tone: 'neutral' };
  if (product.gemeReportingStatus === 'PENDING') return { label: 'Đang xét duyệt', tone: 'warning' };
  const excluded = Array.isArray(product.productAttributes?.excludedDestinations) ? product.productAttributes.excludedDestinations : [];
  if (excluded.includes('SHOPPING_ADS') && excluded.includes('FREE_LISTINGS')) return { label: 'Đã ẩn khỏi Shopping', tone: 'neutral' };
  const states: Record<string, { label: string; tone: 'ok'|'warning'|'neutral'|'error' }> = {
    ELIGIBLE: { label: 'Đủ điều kiện hiển thị', tone: 'ok' },
    ELIGIBLE_LIMITED: { label: 'Đủ điều kiện có giới hạn', tone: 'warning' },
    NOT_ELIGIBLE_OR_DISAPPROVED: { label: 'Chưa đủ điều kiện hiển thị', tone: 'error' },
    PENDING: { label: 'Đang xét duyệt', tone: 'warning' },
  };
  if (states[product.gemeReportingStatus]) return states[product.gemeReportingStatus];
  // Reports may be unavailable. Use only explicit Vietnam destination results.
  const destinations: Row[] = Array.isArray(product.productStatus?.destinationStatuses) ? product.productStatus.destinationStatuses : [];
  const approved = destinations.some(d => d.approvedCountries?.includes('VN'));
  const rejected = destinations.some(d => d.disapprovedCountries?.includes('VN'));
  const pending = destinations.some(d => d.pendingCountries?.includes('VN'));
  if (approved && rejected) return states.ELIGIBLE_LIMITED;
  if (approved) return states.ELIGIBLE;
  if (pending && !rejected) return states.PENDING;
  if (rejected && !pending) return states.NOT_ELIGIBLE_OR_DISAPPROVED;
  return { label: 'Chưa có trạng thái xác nhận', tone: 'neutral' };
}
export function merchantChannelWarnings(status: Row) {
  return merchantDestinationStatus(status).filter(d => d.state === 'Bị từ chối' || d.state === 'Đang xét duyệt');
}
export function merchantIssueGuidance(issue: Row) {
  const attribute = String(issue.attribute || "").toLowerCase().replace(/[_\s-]/g, "");
  const guidance: Record<string,string> = {
    title:"Kiểm tra tên sản phẩm có đúng loại, chất liệu và đặc điểm thực tế.",
    description:"Kiểm tra mô tả có đầy đủ thông tin và khớp trang sản phẩm.",
    imagelink:"Kiểm tra ảnh chính truy cập được công khai, đúng sản phẩm và không có nội dung chèn lên ảnh.",
    link:"Kiểm tra trang đích mở được và hiển thị đúng sản phẩm.",
    price:"Đối chiếu giá gửi Google với giá trên trang sản phẩm và khi thanh toán.",
    availability:"Đối chiếu tình trạng còn hàng với kho và trang sản phẩm.",
    gtin:"Kiểm tra mã định danh do nhà sản xuất cấp, nếu có. Không tự tạo GTIN.",
    brand:"Kiểm tra tên thương hiệu theo thông tin thực tế của sản phẩm.",
  };
  const severity: Record<string,string> = { DISAPPROVED:"Có thể bị từ chối", DEMOTED:"Có thể giảm hiển thị", NOT_IMPACTED:"Cảnh báo" };
  return { guidance: guidance[attribute] || "Xem chi tiết và hướng dẫn Google để xác định thông tin cần sửa tại nguồn dữ liệu.",
    severity: severity[String(issue.severity)] || "Chưa xác định mức ảnh hưởng" };
}
