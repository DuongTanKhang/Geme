import { BadRequestException } from "@nestjs/common";

/** Carat is an inventory unit, distinct from the weight of one sellable piece. */
export function normalizeCaratStock(value: unknown, allowZero = false): number {
  const text = String(value ?? "").trim().replace(",", ".");
  if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(text)) {
    throw new BadRequestException("Tồn carat phải là số hợp lệ, tối đa 3 chữ số thập phân.");
  }
  const scaled = Math.round(Number(text) * 1000);
  if (!Number.isSafeInteger(scaled) || scaled < (allowZero ? 0 : 1) || scaled > 999999999999) {
    throw new BadRequestException("Khối lượng carat nằm ngoài giới hạn cho phép.");
  }
  return scaled / 1000;
}

export function caratLineTotal(carat: number, unitCost: number | null): number | null {
  if (unitCost === null) return null;
  const amount = Math.round(carat * unitCost);
  if (!Number.isSafeInteger(amount)) throw new BadRequestException("Giá trị nhập theo carat vượt giới hạn.");
  return amount;
}
