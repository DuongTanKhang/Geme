export type JewelryDimensionUnit = "cm" | "mm";
export type JewelryDimensionParse = { valid: true; value?: number } | { valid: false; message: string };

export function cmToDisplay(value: number | null | undefined, unit: JewelryDimensionUnit): string {
  if (value == null || !Number.isFinite(value)) return "";
  const converted = unit === "mm" ? value * 10 : value;
  return String(Number(converted.toFixed(unit === "mm" ? 1 : 2)));
}

export function displayToCm(raw: string, unit: JewelryDimensionUnit): JewelryDimensionParse {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return { valid: true, value: undefined };
  if (!/^\d+(?:\.\d*)?$/.test(normalized)) return { valid: false, message: "Nhập số dương, không dùng dấu âm." };
  const fraction = normalized.split(".")[1] ?? "";
  const maxDecimals = unit === "mm" ? 1 : 2;
  if (fraction.length > maxDecimals) return { valid: false, message: `Đơn vị ${unit} chỉ nhận tối đa ${maxDecimals} chữ số thập phân.` };
  const displayed = Number(normalized);
  if (!Number.isFinite(displayed) || displayed <= 0) return { valid: false, message: `Giá trị phải lớn hơn 0 ${unit}.` };
  const cm = unit === "mm" ? Math.round((displayed / 10) * 100) / 100 : displayed;
  if (cm > 999999.99) return { valid: false, message: "Kích thước vượt giới hạn lưu trữ." };
  return { valid: true, value: cm };
}
