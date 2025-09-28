import { request } from "@/api/request";

// Types
export type CreateEventRequest = {
  title: string;
  date: string | number; // ISO string or numeric timestamp
  public: boolean;
};

export type CreateEventResponse = { eventId: string };

export type EventSummary = {
  id: string;
  title: string;
  date: string; // ISO string
  public: boolean;
};

export type EventDetails = EventSummary & {
  categories?: Array<{
    id: string;
    name: string;
    weight?: number;
    color?: string;
    judgeId?: string | null;
    judgeEmail?: string | null;
  }>;
  performances?: Array<{
    id: string;
    name: string;
    status: string;
    videoUrl?: string | null;
    videoStartTs?: number | null;
  }>;
};

export type Category = {
  id: string;
  name: string;
  color: string;
  weight: number; // normalized 0..1
  judgeId?: string | null;
  judgeEmail?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type UpsertCategoryRequest = {
  categoryId?: string;
  name: string;
  color: string;
  weight: number; // normalized 0..1
  judgeEmail?: string | null;
};

export type Performance = {
  id: string;
  name: string;
  status: "Pending" | "In Progress" | "Evaluated";
  videoUrl?: string | null;
  videoStartTs?: number | null;
  startedAt?: string | null;
  evaluatedAt?: string | null;
  released?: boolean;
};

export type AddPerformanceRequest = {
  name: string;
  groupPasswordPlain: string;
  videoUrl?: string | null;
  videoStartTs?: number | null;
};

export type UpdatePerformanceRequest = {
  name?: string;
  videoUrl?: string | null;
  videoStartTs?: number | null;
};

// Endpoints
export async function createEvent(input: CreateEventRequest): Promise<CreateEventResponse> {
  return request.post<CreateEventResponse, CreateEventRequest>(`/events`, input);
}

export async function listEvents(): Promise<EventSummary[]> {
  return request.get<EventSummary[]>(`/events`);
}

export async function getEvent(eventId: string): Promise<EventDetails> {
  return request.get<EventDetails>(`/events/${encodeURIComponent(eventId)}`);
}

export async function listCategories(eventId: string): Promise<Category[]> {
  return request.get<Category[]>(`/events/${encodeURIComponent(eventId)}/categories`);
}

export async function upsertCategory(eventId: string, input: UpsertCategoryRequest): Promise<Category> {
  return request.post<Category, UpsertCategoryRequest>(`/events/${encodeURIComponent(eventId)}/categories`, input);
}

export async function deleteCategory(eventId: string, categoryId: string): Promise<{ success: boolean }> {
  return request.delete<{ success: boolean }>(`/events/${encodeURIComponent(eventId)}/categories`, { categoryId });
}

export async function listPerformances(eventId: string, status?: Performance["status"]): Promise<Performance[]> {
  const params = status ? { status } : undefined;
  return request.get<Performance[]>(`/events/${encodeURIComponent(eventId)}/performances`, params);
}

export async function addPerformance(eventId: string, input: AddPerformanceRequest): Promise<Performance> {
  return request.post<Performance, AddPerformanceRequest>(`/events/${encodeURIComponent(eventId)}/performances`, input);
}

export async function updatePerformance(eventId: string, performanceId: string, input: UpdatePerformanceRequest): Promise<Performance> {
  return request.patch<Performance, UpdatePerformanceRequest>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}`, input);
}

export async function deletePerformance(eventId: string, performanceId: string): Promise<{ success: boolean }> {
  return request.delete<{ success: boolean }>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}`);
}

// SSE token
export type SseTokenResponse = {
  access: string; // short-lived access token for SSE query param
  expiresIn: number; // seconds (normalized)
};

// Short-lived cache and in-flight dedupe to prevent token request floods
const SSE_TOKEN_TTL_MS = 15000; // 15s to coalesce retries and avoid storms during outages
const sseTokenCache = new Map<string, { data: SseTokenResponse | null; at: number }>();
const sseTokenInflight = new Map<string, Promise<SseTokenResponse>>();

type SseTokenWire = { access: string; expiresIn?: number; exp?: number; jti?: string };

export async function requestSseToken(eventId: string): Promise<SseTokenResponse> {
  const now = Date.now();
  const key = String(eventId);
  const cached = sseTokenCache.get(key);
  if (cached && now - cached.at < SSE_TOKEN_TTL_MS) {
    if (cached.data) return cached.data;
    // Negative cache: recent failure — avoid spamming the server
    throw new Error("SSE token fetch is temporarily blocked due to recent failure");
  }
  const inflight = sseTokenInflight.get(key);
  if (inflight) return inflight;

  const p = (async () => {
    try {
      const wire = await request.post<SseTokenWire, undefined>(`/events/${encodeURIComponent(eventId)}/sse-token`);
      const nowSec = Math.floor(Date.now() / 1000);
      const expiresIn = typeof wire.expiresIn === "number" && isFinite(wire.expiresIn)
        ? wire.expiresIn
        : typeof wire.exp === "number" && isFinite(wire.exp)
        ? Math.max(1, wire.exp - nowSec)
        : 600; // default 10 minutes if backend omitted both
      const normalized: SseTokenResponse = { access: wire.access, expiresIn };
      sseTokenCache.set(key, { data: normalized, at: Date.now() });
      return normalized;
    } catch (e) {
      // Cache negative result briefly to avoid tight retry loops
      sseTokenCache.set(key, { data: null, at: Date.now() });
      throw e;
    } finally {
      sseTokenInflight.delete(key);
    }
  })();

  sseTokenInflight.set(key, p);
  return p;
}

// Performance control
export async function startPerformance(eventId: string, performanceId: string) {
  return request.post<Performance, undefined>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/start`);
}

export async function endPerformance(eventId: string, performanceId: string) {
  return request.post<Performance, undefined>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/end`);
}

export async function releasePerformance(eventId: string, performanceId: string) {
  return request.post<Performance, undefined>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/release`);
}

export async function unreleasePerformance(eventId: string, performanceId: string) {
  return request.post<Performance, undefined>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/unrelease`);
}

// Scores (host-only details or role-aware response; streamed scores are excluded by design)
export type PerformanceScores = unknown; // to be refined when UI is implemented

export async function getPerformanceScores(eventId: string, performanceId: string): Promise<PerformanceScores> {
  return request.get<PerformanceScores>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/scores`);
}
