/** Run at most `limit` tasks concurrently, preserving each caller's result. */
export function createConcurrencyLimiter(limit: number) {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid concurrency limit");
  let active = 0;
  const waiting: Array<() => void> = [];
  const release = () => { active--; waiting.shift()?.(); };
  return async function run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await new Promise<void>((resolve) => {
      const start = () => { active++; resolve(); };
      if (active < limit) start(); else waiting.push(start);
    });
    try {
      if (signal?.aborted) throw new DOMException("Đã hủy tải tệp.", "AbortError");
      return await task();
    } finally { release(); }
  };
}
