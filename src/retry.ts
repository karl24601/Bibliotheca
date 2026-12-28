// Retry-After may be a number of seconds or an HTTP date. Never retry early.
export function retryAfter(response: Response) {
  const value = response.headers.get("Retry-After")?.trim();
  if (!value) return 0;
  const ms = /^\d+$/.test(value)
    ? Number(value) * 1000
    : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}
