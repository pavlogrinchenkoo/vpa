/* auth.request.ts — Auth API via request.ts */

import { request } from "@/api/request";
import { setCookie, deleteCookie, getCookie } from "@/lib/cookies";

export type AuthResponse = {
  accessToken: string;
  refreshToken: string;
  uid: string;
  email: string;
  expiresIn: number; // seconds
};

export type AuthProfile = {
  uid: string
  phoneNumber: string,
  email: string,
}

const ACCESS_COOKIE = "accessToken";
const REFRESH_COOKIE = "refreshToken";
const EXPIRES_AT_COOKIE = "accessExpiresAt"; // epoch seconds

function persistTokens(res: AuthResponse) {
  // Keep semantics in sync with lib/authClient.ts
  setCookie(ACCESS_COOKIE, res.accessToken, res.expiresIn);
  // refresh TTL — if backend doesn't provide it, default to 30 days
  setCookie(REFRESH_COOKIE, res.refreshToken, 30 * 24 * 3600);
  setCookie(EXPIRES_AT_COOKIE, String(Math.floor(Date.now() / 1000) + res.expiresIn), res.expiresIn);
}

export async function signIn(email: string, password: string): Promise<AuthResponse> {
  const data = await request.post<AuthResponse, { email: string; password: string }>(
    "/auth/sign-in",
    { email, password },
    { skipAuth: true }
  );
  persistTokens(data);
  return data;
}

export async function signUp(email: string, password: string): Promise<AuthResponse> {
  const data = await request.post<AuthResponse, { email: string; password: string }>(
    "/auth/sign-up",
    { email, password },
    { skipAuth: true }
  );
  persistTokens(data);
  return data;
}

export async function refresh(): Promise<AuthResponse> {
  const rt = getCookie(REFRESH_COOKIE);
  if (!rt) throw new Error("Missing refresh token");
  const data = await request.post<AuthResponse, { refreshToken: string }>(
    "/auth/refresh",
    { refreshToken: rt },
    { skipAuth: true }
  );
  persistTokens(data);
  return data;
}

export async function meAuth<T = AuthProfile>(): Promise<T | null> {
  try {
    return await request.get<T>("/auth/me");
  } catch (e) {
    if (e && typeof e === "object" && "status" in (e as Record<string, unknown>) && (e as { status?: number }).status === 401) {
      return null;
    }
    throw e;
  }
}

export function clearAuth() {
  deleteCookie(ACCESS_COOKIE);
  deleteCookie(REFRESH_COOKIE);
  deleteCookie(EXPIRES_AT_COOKIE);
}
