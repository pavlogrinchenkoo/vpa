/* request.ts — unified REST client for JSON APIs
 * - Adds Authorization: Bearer <accessToken> (from cookies)
 * - On 401, performs single-flight refresh using refreshToken and retries once
 * - JSON-only (both request and response)
 * - Dev logging for troubleshooting
 * - Works on client; on server it reads cookies but does not attempt refresh
 */

import { API_BASE } from "@/lib/config";
import { getCookie, setCookie, deleteCookie } from "@/lib/cookies";

// Cookie keys (kept consistent with auth layer)
const ACCESS_COOKIE = "accessToken";
const REFRESH_COOKIE = "refreshToken";
const EXPIRES_AT_COOKIE = "accessExpiresAt"; // epoch seconds

export class ApiError extends Error {
  status: number;
  code?: string;
  details?: unknown;
  url?: string;
  constructor(init: { message: string; status: number; code?: string; details?: unknown; url?: string }) {
    super(init.message);
    this.name = "ApiError";
    this.status = init.status;
    this.code = init.code;
    this.details = init.details;
    this.url = init.url;
  }
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type RequestOptions<TBody = unknown> = {
  path: string; // e.g., "/events"
  method: HttpMethod;
  params?: Record<string, string | number | boolean | undefined | null>;
  body?: TBody;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  skipAuth?: boolean; // do not attach Authorization and do not refresh
};

function isClient(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

function readCookie(name: string): string | null {
  // Client: read from document.cookie; Server: do not attach auth automatically
  if (isClient()) return getCookie(name);
  return null;
}

function buildUrl(path: string, params?: RequestOptions["params"]): string {
  // Resolve base taking into account relative API_BASE like "/api"
  let base = API_BASE.replace(/\/+$/, "");
  if (!path.startsWith("http")) {
    if (API_BASE.startsWith("/")) {
      const origin = isClient()
        ? window.location.origin
        : (process.env.NEXT_PUBLIC_SITE_ORIGIN || "http://localhost:3000");
      base = origin.replace(/\/+$/, "") + API_BASE; // origin + "/api"
    }
    const abs = `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
    const url = new URL(abs);
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v === undefined || v === null) continue;
        url.searchParams.set(k, String(v));
      }
    }
    return url.toString();
  }
  const url = new URL(path);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null) continue;
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

// Single-flight refresh state (client only)
let refreshing: Promise<void> | null = null;

async function performRefreshOnce(): Promise<void> {
  // Only in browser we can safely mutate cookies; on server do nothing
  if (!isClient()) return;
  const rt = readCookie(REFRESH_COOKIE);
  if (!rt) throw new Error("Missing refresh token");
  if (process.env.NODE_ENV !== "production") console.warn("[request] Refreshing access token…");
  const r = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: rt }),
  });
  if (!r.ok) throw new Error(`Refresh failed: ${r.status}`);
  const data: { accessToken: string; refreshToken: string; expiresIn: number } = await r.json();
  // Persist tokens in cookies (same semantics as authClient)
  setCookie(ACCESS_COOKIE, data.accessToken, data.expiresIn);
  // If backend doesn't set refresh TTL, default to 30 days
  setCookie(REFRESH_COOKIE, data.refreshToken, 30 * 24 * 3600);
  setCookie(
    EXPIRES_AT_COOKIE,
    String(Math.floor(Date.now() / 1000) + data.expiresIn),
    data.expiresIn
  );
}

async function ensureRefreshed(): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = performRefreshOnce()
    .catch((e) => {
      // On refresh failure, clear cookies to avoid loops
      if (isClient()) {
        deleteCookie(ACCESS_COOKIE);
        deleteCookie(REFRESH_COOKIE);
        deleteCookie(EXPIRES_AT_COOKIE);
      }
      throw e;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function coreRequest<TResp = unknown, TBody = unknown>(opts: RequestOptions<TBody>): Promise<TResp> {
  const url = buildUrl(opts.path, opts.params);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(opts.headers || {}),
  };
  if (!opts.skipAuth) {
    const at = readCookie(ACCESS_COOKIE);
    if (at) headers["Authorization"] = `Bearer ${at}`;
  }
  const init: RequestInit = {
    method: opts.method,
    headers,
    signal: opts.signal,
  };
  if (opts.body !== undefined) init.body = JSON.stringify(opts.body);

  let resp = await fetch(url, init);

  if (resp.status === 401 && !opts.skipAuth) {
    if (process.env.NODE_ENV !== "production") console.warn(`[request] 401 for ${url}, trying refresh…`);
    try {
      await ensureRefreshed();
      // retry once with new access token
      const retryHeaders = { ...headers };
      const at2 = readCookie(ACCESS_COOKIE);
      if (at2) retryHeaders["Authorization"] = `Bearer ${at2}`;
      resp = await fetch(url, { ...init, headers: retryHeaders });
    } catch (e){
      if (process.env.NODE_ENV !== "production") {
        console.warn(`[request] refresh failed: ${e instanceof Error ? e.message : String(e)}`);
      }
      // ensureRefreshed() already cleared cookies; perform hard redirect client-side
      if (isClient()) {
        window.location.replace("/login");
      }
      // stop further processing for this request
      throw e;
    }
  }

  const contentType = resp.headers.get("Content-Type") || "";
  const isJson = contentType.includes("application/json");
  if (!resp.ok) {
    let payload: unknown = undefined;
    try {
      payload = isJson ? await resp.json() : await resp.text();
    } catch {
      // ignore parse errors
    }
    const message =
      typeof payload === "object" && payload !== null && "message" in payload
        ? String((payload as { message?: unknown }).message ?? `HTTP ${resp.status}`)
        : typeof payload === "string"
          ? payload
          : `HTTP ${resp.status}`;
    const code =
      typeof payload === "object" && payload !== null && "code" in payload
        ? String((payload as { code?: unknown }).code ?? "")
        : undefined;
    const details = payload;
    throw new ApiError({ message, status: resp.status, code, details, url });
  }
  if (!isJson) {
    throw new ApiError({ message: "Expected JSON response", status: 500, url });
  }
  const json = (await resp.json()) as TResp;
  return json;
}

// Convenience helpers
export const request = {
  get: <TResp>(path: string, params?: RequestOptions["params"], opts?: Omit<RequestOptions, "path" | "method" | "params">) =>
    coreRequest<TResp>({ path, method: "GET", params, ...(opts || {}) }),
  post: <TResp, TBody = unknown>(path: string, body?: TBody, opts?: Omit<RequestOptions<TBody>, "path" | "method" | "body">) =>
    coreRequest<TResp, TBody>({ path, method: "POST", body, ...(opts || {}) }),
  put: <TResp, TBody = unknown>(path: string, body?: TBody, opts?: Omit<RequestOptions<TBody>, "path" | "method" | "body">) =>
    coreRequest<TResp, TBody>({ path, method: "PUT", body, ...(opts || {}) }),
  patch: <TResp, TBody = unknown>(path: string, body?: TBody, opts?: Omit<RequestOptions<TBody>, "path" | "method" | "body">) =>
    coreRequest<TResp, TBody>({ path, method: "PATCH", body, ...(opts || {}) }),
  delete: <TResp>(path: string, body?: unknown, opts?: Omit<RequestOptions, "path" | "method" | "body">) =>
    coreRequest<TResp>({ path, method: "DELETE", body, ...(opts || {}) }),
};
