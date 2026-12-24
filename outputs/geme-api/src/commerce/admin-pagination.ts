import { BadRequestException } from "@nestjs/common";

export type AdminPageResult<T> = {
  items: T[]; total: number; page: number; pageSize: number; totalPages: number;
};

export function parseAdminPage(query: Record<string, string | undefined>) {
  const positive = (value: string | undefined, fallback: number) => {
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : fallback;
  };
  const page = Math.min(positive(query.page, 1), 100000);
  const pageSize = Math.min(positive(query.pageSize, 25), 100);
  return {
    page, pageSize, skip: (page - 1) * pageSize, take: pageSize,
    search: String(query.search ?? "").normalize("NFKC").trim().slice(0, 120),
  };
}

export function adminPageResult<T>(items: T[], total: number, page: number, pageSize: number): AdminPageResult<T> {
  return { items, total, page, pageSize, totalPages: Math.ceil(total / pageSize) };
}

export function vietnamDayRange(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestException("Ngày không hợp lệ.");
  const start = new Date(day + "T00:00:00+07:00");
  if (!Number.isFinite(start.getTime()) ||
      new Date(start.getTime() + 7 * 3600000).toISOString().slice(0, 10) !== day)
    throw new BadRequestException("Ngày không hợp lệ.");
  return { start, end: new Date(start.getTime() + 86400000) };
}
