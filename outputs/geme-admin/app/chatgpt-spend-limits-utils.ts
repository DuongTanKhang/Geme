export function dailyLimitBody(input: { amount: string; start: string; end: string; windowId?: unknown; revision: number }) {
  const amount = Number(input.amount);
  const micros = Math.round(amount * 1_000_000);
  const date = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
  if (!input.amount.trim() || !Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(micros) || micros > 1_000_000_000_000_000 ||
    !Number.isSafeInteger(input.revision) || input.revision < 0 || (input.start && !date(input.start)) || (input.end && !date(input.end)) ||
    (input.start && input.end && input.end <= input.start) || (input.windowId != null && (typeof input.windowId !== "string" || !/^[A-Za-z0-9._~-]{1,200}$/.test(input.windowId))))
    throw new Error("Kiểm tra số tiền, ngày áp dụng và mã giới hạn.");
  return { amount_micros: micros, expected_revision: input.revision, window_id: input.windowId || null,
    ...(!input.windowId && input.start ? { start_date: input.start } : {}), end_date: input.end || null };
}
