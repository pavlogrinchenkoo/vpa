"use client";

// Simple client-side API helper for Cloud Functions `/api`.
// Uses Firebase client ID token for Authorization and retries once on 401.
import { auth } from "@/lib/firebase";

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
  roleDefault: "host" | "judge" | "participant";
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

async function fetchWithAuth(path: string, init?: RequestInit): Promise<Response> {
  const headers = new Headers(init?.headers || {});
  const idToken = await auth.currentUser?.getIdToken();
  if (idToken) headers.set("Authorization", `Bearer ${idToken}`);
  headers.set("Content-Type", headers.get("Content-Type") || "application/json");
  const resp = await fetch(`${getFunctionsBase()}${path}`, { ...(init || {}), headers });
  if (resp.status !== 401) return resp;
  // Force refresh and retry once
  const refreshed = await auth.currentUser?.getIdToken(true).catch(() => null);
  if (!refreshed) return resp;
  const retryHeaders = new Headers(init?.headers || {});
  if (refreshed) retryHeaders.set("Authorization", `Bearer ${refreshed}`);
  retryHeaders.set("Content-Type", retryHeaders.get("Content-Type") || "application/json");
  return fetch(`${getFunctionsBase()}${path}`, { ...(init || {}), headers: retryHeaders });
}

// Old token exchange endpoints removed; using Firebase client ID token directly.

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
  // Backend returns the user object directly
  const data = (await resp.json()) as UserPayload;
  return data;
}

// Users API
export async function getUserById(uid: string) {
  const resp = await fetchWithAuth(`/users/${encodeURIComponent(uid)}`, { method: "GET" });
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error((await resp.text()) || "Get user failed");
  const user = (await resp.json()) as ApiUserDoc;
  return user;
}

export async function createUser(input: {
  uid: string;
  name: string;
  email: string;
  role: "host" | "judge" | "participant";
}) {
  const resp = await fetchWithAuth(`/users`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!resp.ok) throw new Error((await resp.text()) || "Create user failed");
  const user = (await resp.json()) as ApiUserDoc;
  return user;
}
