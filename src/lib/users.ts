import {API_BASE} from "./config";
import {getAccessToken, isAccessExpired, refresh} from "./authClient";

export type UserProfile = {
  uid: string;
  email: string;
  name?: string | null;
  role?: "host" | "judge" | "participant" | null;
};

async function withAuthFetch(path: string, init?: RequestInit): Promise<Response> {
  const url = `${API_BASE}${path}`;
  const headers = new Headers(init?.headers || {});
  headers.set("Content-Type", headers.get("Content-Type") || "application/json");

  let access = getAccessToken();
  if (access && isAccessExpired()) {
    try {
      await refresh();
      access = getAccessToken();
    } catch {
      // ignore, will proceed without token and likely get 401
    }
  }
  if (access) headers.set("Authorization", `Bearer ${access}`);

  const doFetch = () => fetch(url, {...(init || {}), headers});
  let resp = await doFetch();
  if (resp.status === 401) {
    try {
      await refresh();
      const refreshed = getAccessToken();
      if (refreshed) headers.set("Authorization", `Bearer ${refreshed}`);
      resp = await doFetch();
    } catch {
      // fall through
    }
  }
  return resp;
}

async function parseJSON<T>(resp: Response): Promise<T> {
  const text = await resp.text();
  if (!text) return undefined as unknown as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(text || `Request failed with ${resp.status}`);
  }
}

export async function getMe(): Promise<UserProfile | null> {
  const resp = await withAuthFetch(`/auth/me`, {method: "GET"});
  if (resp.status === 401) return null;
  if (!resp.ok) throw new Error(await resp.text());
  return parseJSON<UserProfile>(resp);
}

export async function getUserById(uid: string): Promise<UserProfile | null> {
  const resp = await withAuthFetch(`/users/${uid}`, {method: "GET"});
  if (resp.status === 404) return null;
  if (!resp.ok) throw new Error(await resp.text());
  return parseJSON<UserProfile>(resp);
}

export async function createUser(input: {
  uid: string;
  email: string;
  name?: string | null;
  role: "host" | "judge" | "participant";
}): Promise<UserProfile> {
  const resp = await withAuthFetch(`/users`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!resp.ok) throw new Error(await resp.text());
  return parseJSON<UserProfile>(resp);
}