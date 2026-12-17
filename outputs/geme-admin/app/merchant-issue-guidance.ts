type Row = Record<string, any>;
export function merchantDestinationStatus(status: Row, country = "VN") {
  const destinations: Row[] = Array.isArray(status.destinationStatuses) ? status.destinationStatuses : [];
  const labels: Record<string,string> = { SHOPPING_ADS:"Quảng cáo Shopping", FREE_LISTINGS:"Trang miễn phí", FREE_LOCAL_LISTINGS:"Trang địa phương", DEMAND_GEN_ADS:"Demand Gen" };
  return destinations.map(d => ({
    name: labels[d.reportingContext] || d.reportingContext || "Kênh Google",
    state: d.disapprovedCountries?.includes(country) ? "Bị từ chối" : d.pendingCountries?.includes(country) ? "Đang xét duyệt" : d.approvedCountries?.includes(country) ? "Đã được duyệt" : "Chưa có trạng thái tại Việt Nam",
  }));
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
