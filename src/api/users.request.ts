import { request } from "@/api/request";

export type UserProfile = {
  uid: string;
  email: string;
  name?: string | null;
  role?: "host" | "judge" | "participant" | null;
  eventId?: string | null;
};

// Short-lived cache/dedup for getMe()
const ME_TTL_MS = 3000; // 3s is enough to coalesce parallel requests
let meCache: { data: UserProfile | null; at: number } | null = null;
let meInFlight: Promise<UserProfile | null> | null = null;

export async function getMe(): Promise<UserProfile | null> {
  // Short-lived cache & in-flight dedupe to prevent duplicate calls
  // when multiple components (e.g., Protected and EventEntryPage) request /users/me simultaneously
  const now = Date.now();
  if (meCache && now - meCache.at < ME_TTL_MS) {
    return meCache.data;
  }
  if (meInFlight) return meInFlight;

  meInFlight = (async () => {
    try {
      const data = await request.get<UserProfile>("/users/me");
      meCache = { data, at: Date.now() };
      return data;
    } catch (e) {
      // Treat 401 as null (cache briefly to avoid hot loops)
      if (e && typeof e === "object" && "status" in (e as Record<string, unknown>) && (e as { status?: number }).status === 401) {
        meCache = { data: null, at: Date.now() };
        return null;
      }
      meCache = null;
      throw e;
    } finally {
      meInFlight = null;
    }
  })();

  return meInFlight;
}

export async function getUserById(uid: string): Promise<UserProfile | null> {
  try {
    return await request.get<UserProfile>(`/users/${encodeURIComponent(uid)}`);
  } catch (e) {
    if (e && typeof e === "object" && "status" in (e as Record<string, unknown>) && (e as { status?: number }).status === 404) {
      return null;
    }
    throw e;
  }
}

export async function createUser(input: {
  uid: string;
  email: string;
  name?: string | null;
  role: "host" | "judge" | "participant";
}): Promise<UserProfile> {
  return request.post<UserProfile, typeof input>("/users", input);
}
