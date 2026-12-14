// Internal fetch helpers. No logging anywhere: URLs and bodies can carry a phone number.

export type FetchLike = typeof fetch;

/** Request timeout for every service call, unless the call says otherwise. */
export const REQUEST_TIMEOUT_MS = 10_000;

/** Calls the given fetch, or the global one bound correctly (browsers reject an unbound window.fetch). */
export function getFetch(custom?: FetchLike): FetchLike {
  return custom ?? ((input, init) => globalThis.fetch(input, init));
}

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, "")}${path}`;
}

function timeoutSignal(ms: number): AbortSignal | undefined {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(ms)
    : undefined;
}

export type JsonResponse = { status: number; body: unknown; headers: Headers };

/** Sends a JSON request. Resolves to null on a network error or timeout; never throws. */
export async function requestJson(
  fetchImpl: FetchLike,
  url: string,
  init: { method: "GET" | "POST"; body?: unknown; timeoutMs?: number },
): Promise<JsonResponse | null> {
  let res: Response;
  try {
    const signal = timeoutSignal(init.timeoutMs ?? REQUEST_TIMEOUT_MS);
    res = await fetchImpl(url, {
      method: init.method,
      headers:
        init.body === undefined
          ? { accept: "application/json" }
          : { "content-type": "application/json", accept: "application/json" },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      ...(signal ? { signal } : {}),
    });
  } catch {
    return null;
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body, headers: res.headers };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** retryAfter in seconds from the body, else the Retry-After header, else 30. */
export function retryAfterOf(res: JsonResponse): number {
  if (isObject(res.body) && typeof res.body.retryAfter === "number" && res.body.retryAfter >= 0) {
    return res.body.retryAfter;
  }
  const header = Number(res.headers.get("retry-after"));
  return Number.isFinite(header) && header >= 0 ? header : 30;
}

export function errorCodeOf(res: JsonResponse): string | undefined {
  return isObject(res.body) && typeof res.body.error === "string" ? res.body.error : undefined;
}
