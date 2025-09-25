import { request } from "@/api/request";

export type UserProfile = {
  uid: string;
  email: string;
  name?: string | null;
  role?: "host" | "judge" | "participant" | null;
};

export async function getMe(): Promise<UserProfile | null> {
  try {
    return await request.get<UserProfile>("/auth/me");
  } catch (e) {
    // Treat 401 as null
    if (e && typeof e === "object" && "status" in (e as Record<string, unknown>) && (e as { status?: number }).status === 401) {
      return null;
    }
    throw e;
  }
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
