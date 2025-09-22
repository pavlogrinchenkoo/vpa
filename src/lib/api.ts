"use client";

// Simple client-side API helper for auth endpoints exposed under Cloud Functions `/api`.
// Manages access/refresh tokens with rotation on 401.

export type UserPayload = {
  uid: string;
  email?: string;
  name?: string;
  roleDefault?: "host" | "judge";
};

export type ApiUserDoc = {
  uid: string;
  email: string | null;
  name: string | null;
  photoURL?: string | null;
  status: "active" | "suspended";
  roleDefault: "host" | "judge";
  prefs: { locale?: string; theme?: string };
  createdAt: number;
  updatedAt: number;
};

const ACCESS_KEY = "vpa_access_token";
const REFRESH_KEY = "vpa_refresh_token";

let accessTokenMemo: string | null = null;
let refreshTokenMemo: string | null = null;

function loadTokens() {
  if (typeof window === "undefined") return;
  accessTokenMemo = localStorage.getItem(ACCESS_KEY);
  refreshTokenMemo = localStorage.getItem(REFRESH_KEY);
}

function saveTokens(access?: string | null, refresh?: string | null) {
  if (typeof window === "undefined") return;
  if (typeof access !== "undefined") {
    accessTokenMemo = access;
    if (access) localStorage.setItem(ACCESS_KEY, access);
    else localStorage.removeItem(ACCESS_KEY);
  }
  if (typeof refresh !== "undefined") {
    refreshTokenMemo = refresh;
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
    else localStorage.removeItem(REFRESH_KEY);
  }
}

export function getTokens() {
  if (typeof window !== "undefined" && accessTokenMemo === null && refreshTokenMemo === null) {
    loadTokens();
  }
  return { accessToken: accessTokenMemo, refreshToken: refreshTokenMemo };
}

export function clearTokens() {
  saveTokens(null, null);
}

function getFunctionsBase() {
  const projectId = process.env.NEXT_PUBLIC_FB_PROJECT_ID || "";
  const defaultBase = "http://localhost:4000";
  // const defaultBase = projectId ? `https://us-central1-${projectId}.cloudfunctions.net` : "";
  const base = process.env.NEXT_PUBLIC_FUNCTIONS_BASE_URL || defaultBase;
  return base ? `${base}/api` : "/api";
}

async function refreshIfNeeded(): Promise<boolean> {
  const { refreshToken } = getTokens();
  if (!refreshToken) return false;
  const resp = await fetch(`${getFunctionsBase()}/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken }),
  });
  if (!resp.ok) {
    clearTokens();
    return false;
  }
  const data = (await resp.json()) as { accessToken: string; refreshToken: string };
  saveTokens(data.accessToken, data.refreshToken);
  return true;
}

async function fetchWithAuth(path: string, init?: RequestInit): Promise<Response> {
  const { accessToken } = getTokens();
  const headers = new Headers(init?.headers || {});
  if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("Content-Type", headers.get("Content-Type") || "application/json");
  const resp = await fetch(`${getFunctionsBase()}${path}`, { ...(init || {}), headers });
  if (resp.status !== 401) return resp;
  // try refresh once
  const refreshed = await refreshIfNeeded();
  if (!refreshed) return resp;
  const { accessToken: newAccess } = getTokens();
  const retryHeaders = new Headers(init?.headers || {});
  if (newAccess) retryHeaders.set("Authorization", `Bearer ${newAccess}`);
  retryHeaders.set("Content-Type", retryHeaders.get("Content-Type") || "application/json");
  return fetch(`${getFunctionsBase()}${path}`, { ...(init || {}), headers: retryHeaders });
}

export async function authSignup(firebaseIdToken: string) {
  const resp = await fetch(`${getFunctionsBase()}/auth/signup`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ firebaseIdToken }),
  });
  if (!resp.ok) throw new Error((await resp.text()) || "Signup failed");
  const data = (await resp.json()) as { user: ApiUserDoc; accessToken: string; refreshToken: string };
  saveTokens(data.accessToken, data.refreshToken);
  return data.user;
}

export async function authSignin(firebaseIdToken: string) {
  const resp = await fetch(`${getFunctionsBase()}/auth/signin`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ firebaseIdToken }),
  });
  if (!resp.ok) throw new Error((await resp.text()) || "Signin failed");
  const data = (await resp.json()) as { user: ApiUserDoc; accessToken: string; refreshToken: string };
  saveTokens(data.accessToken, data.refreshToken);
  return data.user;
}

export async function authLogout() {
  const { refreshToken } = getTokens();
  if (refreshToken) {
    await fetch(`${getFunctionsBase()}/auth/logout`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    }).catch(() => {});
  }
  clearTokens();
}

export async function authMe() {
  const resp = await fetchWithAuth(`/auth/me`, { method: "GET" });
  if (!resp.ok) {
    if (resp.status === 401) return null;
    throw new Error((await resp.text()) || "Me failed");
  }
  const data = (await resp.json()) as { user: UserPayload | null };
  return data.user;
}
