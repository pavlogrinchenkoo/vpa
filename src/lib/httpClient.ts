import { API_BASE } from "./config";
import { getAccessToken, isAccessExpired, refresh, clearAuth } from "./authClient";

type RequestOptions = RequestInit & { retryOn401?: boolean };

export async function request<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const url = path.startsWith("http") ? path : `${API_BASE}${path}`;
  let token = getAccessToken();

  // Prepare headers
  const headers: Record<string, string> = {
    ...(opts.headers as Record<string, string>),
  };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (!headers["Content-Type"] && !(opts.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const doFetch = async () =>
    fetch(url, { ...opts, headers, cache: "no-store" });

  let res = await doFetch();

  // 401 -> try refresh once, then retry original
  if (res.status === 401 && opts.retryOn401 !== false) {
    try {
      await refresh();
      token = getAccessToken();
      const headers2 = { ...headers, Authorization: token ? `Bearer ${token}` : "" };
      res = await fetch(url, { ...opts, headers: headers2, cache: "no-store" });
    } catch {
      clearAuth();
      throw new Error("Unauthorized");
    }
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(text || `HTTP ${res.status}`);
  }

  // try to parse json
  const ct = res.headers.get("content-type") || "";
  if (ct.includes("application/json")) return (await res.json()) as T;
  // fallback to text
  return (await res.text()) as unknown as T;
}