import type { Key } from "./i18n";
export class Failure extends Error {
  constructor(public code: Key) {
    super(code);
  }
}
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  try {
    const response = await fetch("/api" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal || AbortSignal.timeout(20000),
    });
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith("/auth/"))
        window.dispatchEvent(new Event("session-expired"));
      throw new Failure(data.error?.code || "SERVER_ERROR");
    }
    return data;
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure("NETWORK");
  }
}
