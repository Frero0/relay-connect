export class ApiError extends Error {
  constructor(
    public code: string,
    public status = 400,
  ) {
    super(code);
  }
}
export function string(value: unknown, min: number, max: number) {
  if (
    typeof value !== "string" ||
    value.trim().length < min ||
    value.length > max
  )
    throw new ApiError("INVALID_INPUT");
  return value.trim();
}
export function identifier(value: unknown) {
  const s = string(value, 1, 150);
  if (!/^[a-zA-Z0-9_-]+$/.test(s)) throw new ApiError("INVALID_INPUT");
  return s;
}
export function integer(
  value: string | null,
  fallback: number,
  min = 1,
  max = Number.MAX_SAFE_INTEGER,
) {
  if (value === null) return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min || n > max)
    throw new ApiError("INVALID_INPUT");
  return n;
}
