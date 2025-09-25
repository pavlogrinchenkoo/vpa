import { API_BASE } from "./config";
import { setCookie, getCookie, deleteCookie } from "./cookies";

export type AuthResponse = {
  accessToken: string;
  refreshToken: string;
  uid: string;
  email: string;
  expiresIn: number; // seconds
};

const ACCESS_COOKIE = "accessToken";
const REFRESH_COOKIE = "refreshToken";
const EXPIRES_AT_COOKIE = "accessExpiresAt"; // epoch seconds

export function getAccessToken() {
  return getCookie(ACCESS_COOKIE);
}
export function getRefreshToken() {
  return getCookie(REFRESH_COOKIE);
}
export function isAccessExpired(): boolean {
  const raw = getCookie(EXPIRES_AT_COOKIE);
  if (!raw) return true;
  const now = Math.floor(Date.now() / 1000);
  return now >= Number(raw);
}

function persistTokens(res: AuthResponse) {
  setCookie(ACCESS_COOKIE, res.accessToken, res.expiresIn);
  // refresh TTL — if backend doesn't provide it, default to 30 days
  setCookie(REFRESH_COOKIE, res.refreshToken, 30 * 24 * 3600);
  setCookie(EXPIRES_AT_COOKIE, String(Math.floor(Date.now() / 1000) + res.expiresIn), res.expiresIn);
}

export async function signIn(email: string, password: string): Promise<AuthResponse> {
  const r = await fetch(`${API_BASE}/auth/sign-in`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error(`Sign-in failed: ${r.status}`);
  const data = (await r.json()) as AuthResponse;
  persistTokens(data);
  return data;
}

export async function signUp(email: string, password: string): Promise<AuthResponse> {
  const r = await fetch(`${API_BASE}/auth/sign-up`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!r.ok) throw new Error(`Sign-up failed: ${r.status}`);
  const data = (await r.json()) as AuthResponse;
  persistTokens(data);
  return data;
}

export async function refresh(): Promise<AuthResponse> {
  const rt = getRefreshToken();
  if (!rt) throw new Error("Missing refresh token");
  const r = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: rt }),
  });
  if (!r.ok) throw new Error(`Refresh failed: ${r.status}`);
  const data = (await r.json()) as AuthResponse;
  persistTokens(data);
  return data;
}

export function clearAuth() {
  deleteCookie(ACCESS_COOKIE);
  deleteCookie(REFRESH_COOKIE);
  deleteCookie(EXPIRES_AT_COOKIE);
}