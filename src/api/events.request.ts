import { request } from "@/api/request";
import { DEFAULT_COLOR } from "@/lib/colorPalette";

// Types
export type CreateEventRequest = {
  title: string;
  date: string | number; // ISO string or numeric timestamp
  public: boolean;
};

export type UpdateEventRequest = {
  title?: string;
  date?: string | number;
  public?: boolean;
  settings?: { blocksEnabled?: boolean; tieBreakBlockId?: string | null };
};

export type CreateEventResponse = { eventId: string };

export type EventSummary = {
  id: string;
  title: string;
  date: string; // ISO string
  public: boolean;
};

export type EventDetails = EventSummary & {
  categories?: Category[];
  performances?: Performance[];
};

export type Category = {
  id: string;
  name: string;
  color: string;
  weight: number; // normalized 0..1
  judgeId?: string | null;
  judge?: JudgeModel;
  judgeEmail?: string | null;
  blockId?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type JudgeModel = {
  uid: string;
  email: string;
};

export type UpsertCategoryRequest = {
  categoryId?: string;
  name: string;
  color: string;
  weight: number; // normalized 0..1
  judgeEmail?: string | null;
  blockId: string;
};

// Blocks
export type Block = {
  id: string;
  name: string;
  key: string;
  order: number;
  color?: string | null;
};

export type CreateBlockRequest = {
  name: string;
  key: string;
  order?: number;
  color?: string | null;
};

export type UpdateBlockRequest = {
  blockId: string;
  name?: string;
  key?: string;
  order?: number;
  color?: string | null;
};

export async function listBlocks(eventId: string): Promise<Block[]> {
  return request.get<Block[]>(`/events/${encodeURIComponent(eventId)}/blocks`);
}

export async function createBlock(eventId: string, body: CreateBlockRequest): Promise<Block> {
  return request.post<Block, CreateBlockRequest>(`/events/${encodeURIComponent(eventId)}/blocks`, body);
}

export async function updateBlock(eventId: string, body: UpdateBlockRequest): Promise<Block> {
  return request.patch<Block, UpdateBlockRequest>(`/events/${encodeURIComponent(eventId)}/blocks`, body);
}

export async function deleteBlock(eventId: string, blockId: string): Promise<{ success: boolean }> {
  return request.delete<{ success: boolean }>(`/events/${encodeURIComponent(eventId)}/blocks`, { blockId });
}

export type Performance = {
  id: string;
  name: string;
  status: "Pending" | "In Progress" | "Evaluated";
  videoUrl?: string | null;
  videoStartTs?: number | null;
  scheduledAt?: string | null;
  startedAt?: string | null;
  evaluatedAt?: string | null;
  released?: boolean;
  classification?: string | null;
  location?: string | null;
  // When status is In Progress, whether scoring (graph samples) is enabled.
  // If false, judges can continue recording audio comments but cannot change the slider.
  scoringEnabled?: boolean;
};

export type AddPerformanceRequest = {
  name: string;
  groupPasswordPlain: string;
  videoUrl?: string | null;
  videoStartTs?: number | null;
  classification?: string | null;
  location?: string | null;
  scheduledAt?: string | number | null;
};

export type UpdatePerformanceRequest = {
  name?: string;
  videoUrl?: string | null;
  videoStartTs?: number | null;
  classification?: string | null;
  location?: string | null;
  scheduledAt?: string | number | null;
};

export type SamplePoint = { t: number; v: number };

export type SamplesSeries = {
  categoryId: string;
  label: string;
  color: string;
  points: SamplePoint[];
};

export type PerformanceSamplesResponse = {
  startedAtMs: number | null;
  serverNowMs: number;
  series: SamplesSeries[];
};

// Endpoints
export async function createEvent(input: CreateEventRequest): Promise<CreateEventResponse> {
  return request.post<CreateEventResponse, CreateEventRequest>(`/events`, input);
}

export async function listEvents(): Promise<EventSummary[]> {
  return request.get<EventSummary[]>(`/events`);
}

export async function getEvent(eventId: string): Promise<EventDetails> {
  const wire = await request.get<unknown>(`/events/${encodeURIComponent(eventId)}`);
  const obj = wire as Record<string, unknown> | unknown;
  const base = (obj && typeof obj === "object" && obj !== null && "event" in obj)
    ? (obj as Record<string, unknown>).event as Record<string, unknown>
    : (obj as Record<string, unknown>);

  const rawCategories = (obj as Record<string, unknown>)?.categories
    ?? base?.categories
    ?? [];
  const rawPerformances = (obj as Record<string, unknown>)?.performances
    ?? base?.performances
    ?? [];

  const categories: Category[] = Array.isArray(rawCategories) ? rawCategories.map((c) => {
    const rc = c as Record<string, unknown>;
    const judge = (rc.judge && typeof rc.judge === "object" && rc.judge !== null)
      ? rc.judge as Record<string, unknown>
      : undefined;
    return {
      id: String(rc.id),
      name: String(rc.name ?? ""),
      color: String(rc.color ?? DEFAULT_COLOR),
      weight: typeof rc.weight === "number" ? rc.weight : 0,
      judgeId: typeof rc.judgeId === "string" ? rc.judgeId : (rc.judgeId ?? null),
      judge: judge && typeof judge.uid === "string" && typeof judge.email === "string"
        ? { uid: judge.uid, email: judge.email }
        : undefined,
      judgeEmail: typeof rc.judgeEmail === "string"
        ? rc.judgeEmail
        : (judge && typeof judge.email === "string" ? judge.email : null),
      blockId: typeof rc.blockId === "string" ? (rc.blockId as string) : (rc.blockId === null ? null : undefined),
    } as Category;
  }) : [];

  const performances: Performance[] = Array.isArray(rawPerformances) ? rawPerformances.map((p) => {
    const rp = p as Record<string, unknown>;
    const rawStatus = String(rp.status ?? "Pending");
    const status: Performance["status"] = rawStatus === "In Progress"
      ? "In Progress"
      : (rawStatus === "Evaluated" ? "Evaluated" : "Pending");
    const scoringEnabledRaw = (rp as Record<string, unknown>).scoringEnabled;
    const scoringEnabled: boolean | undefined = typeof scoringEnabledRaw === "boolean"
      ? scoringEnabledRaw
      : (status === "In Progress" ? true : undefined);
    const toIso = (v: unknown): string | null => {
      if (typeof v === "string") return v;
      if (v && typeof v === "object") {
        const rec = v as Record<string, unknown>;
        const sec =
          typeof rec._seconds === "number" && isFinite(rec._seconds)
            ? rec._seconds
            : typeof rec.seconds === "number" && isFinite(rec.seconds)
              ? rec.seconds
              : undefined;
        if (typeof sec === "number") return new Date(sec * 1000).toISOString();
      }
      return null;
    };
    return {
      id: String(rp.id),
      name: String(rp.name ?? ""),
      status,
      videoUrl: (typeof rp.videoUrl === "string" || rp.videoUrl === null) ? (rp.videoUrl as string | null) : null,
      videoStartTs: typeof rp.videoStartTs === "number" ? rp.videoStartTs : (rp.videoStartTs === null ? null : undefined),
      scheduledAt: toIso(rp.scheduledAt),
      startedAt: (typeof rp.startedAt === "string" || rp.startedAt === null) ? (rp.startedAt as string | null) : null,
      evaluatedAt: (typeof rp.evaluatedAt === "string" || rp.evaluatedAt === null) ? (rp.evaluatedAt as string | null) : null,
      released: typeof rp.released === "boolean" ? rp.released : undefined,
      classification: typeof rp.classification === "string" ? (rp.classification as string) : (rp.classification === null ? null : undefined),
      location: typeof rp.location === "string" ? (rp.location as string) : (rp.location === null ? null : undefined),
      scoringEnabled,
    } as Performance;
  }) : [];

  const details: EventDetails = {
    id: String(base?.id),
    title: String((base?.title ?? "") as string),
    date: String((base?.date ?? "") as string),
    public: Boolean(base?.public),
    categories,
    performances,
  };
  return details;
}

export async function updateEvent(eventId: string, input: UpdateEventRequest): Promise<EventDetails> {
  return request.patch<EventDetails, UpdateEventRequest>(`/events/${encodeURIComponent(eventId)}`, input);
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

export async function getPerformanceSamples(
  eventId: string,
  performanceId: string
): Promise<PerformanceSamplesResponse> {
  return request.get<PerformanceSamplesResponse>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/samples`
  );
}

// Judge realtime status update (evaluating/micEnabled)
export type PostJudgeStatusRequest = { evaluating: boolean; micEnabled: boolean };
export async function postJudgeStatus(
  eventId: string,
  performanceId: string,
  body: PostJudgeStatusRequest
): Promise<{ success: boolean }> {
  return request.post<{ success: boolean }, PostJudgeStatusRequest>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/judge-status`,
    body
  );
}

// Judge ping host (no body)
export async function postJudgePing(
  eventId: string,
  performanceId: string,
): Promise<{ success: boolean }> {
  return request.post<{ success: boolean }, void>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/judge-ping`,
    undefined as unknown as void
  );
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
export async function startPerformance(eventId: string, performanceId: string, opts?: { delayMs?: number }) {
  const params = typeof opts?.delayMs === "number" && isFinite(opts.delayMs) ? { delayMs: Math.max(0, Math.floor(opts.delayMs)) } : undefined;
  return request.post<Performance, undefined>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/start`,
    undefined,
    params ? { params } : undefined
  );
}

export async function endPerformance(eventId: string, performanceId: string) {
  return request.post<Performance, undefined>(`/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/end`);
}

// Host action: end scoring but keep audio commenting (does not change status)
export async function endEvaluation(eventId: string, performanceId: string) {
  return request.post<Performance, undefined>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/end-evaluation`
  );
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

// --- Samples (judge-only) ---
export type PostSamplesResponse = {
  success: boolean;
  count: number;
  id: string; // created chunk id
};

export async function postSamples(
  eventId: string,
  performanceId: string,
  samples: SamplePoint[] | SamplePoint
): Promise<PostSamplesResponse> {
  const body = Array.isArray(samples) ? { samples } : samples;
  return request.post<PostSamplesResponse, typeof body>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/samples`,
    body
  );
}

// --- Scores submit (judge) ---
export type ScoreSubmitItem = { categoryId: string; score: number; comment?: string };
export type ScoreSubmitRequest = {
  // Deprecated: numeric scores are computed from per-second samples
  items?: ScoreSubmitItem[];
  comment?: string;
  audio?: { path: string; durationSec?: number; offsetMs?: number; mime?: string; size?: number };
};

export async function submitPerformanceScores(
  eventId: string,
  performanceId: string,
  body: ScoreSubmitRequest
): Promise<unknown> {
  return request.post<unknown, ScoreSubmitRequest>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/scores`,
    body
  );
}

// --- Audio via backend (signed URL) ---
export type AudioUploadUrlResponse = { url: string; path: string; expiresIn: number };

// In-flight dedupe for upload-url by (eventId, performanceId)
const audioUrlInflight = new Map<string, Promise<AudioUploadUrlResponse>>();

export async function getAudioUploadUrl(
  eventId: string,
  performanceId: string,
  mime: string = "audio/webm"
): Promise<AudioUploadUrlResponse> {
  const key = `${eventId}:${performanceId}:${mime}`;
  const existing = audioUrlInflight.get(key);
  if (existing) return existing;

  const p = (async () => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000); // 15s safety timeout
    try {
      return await request.post<AudioUploadUrlResponse, { mime: string }>(
        `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/audio/upload-url`,
        { mime },
        { signal: ctrl.signal }
      );
    } catch (e) {
      if (e instanceof Error && (e.name === "AbortError" || /aborted/i.test(e.message))) {
        throw new Error("Audio upload URL request timed out. Please retry.");
      }
      throw e;
    } finally {
      clearTimeout(t);
      audioUrlInflight.delete(key);
    }
  })();

  audioUrlInflight.set(key, p);
  return p;
}

export async function deleteAudio(
  eventId: string,
  performanceId: string,
  path: string
): Promise<{ success: boolean }>{
  return request.post<{ success: boolean }, { path: string }>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/audio/delete`,
    { path }
  );
}

// List judge audio files and issue read URLs
export type ListFilesResponse = { files: Array<{ path: string; size?: number; updatedAt?: string }> };
export type ReadUrlResponse = { url: string; expiresIn: number };

export async function listAudioFiles(
  eventId: string,
  performanceId: string,
): Promise<ListFilesResponse> {
  return request.get<ListFilesResponse>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/audio`
  );
}

export async function getAudioReadUrl(
  eventId: string,
  performanceId: string,
  path: string,
): Promise<ReadUrlResponse> {
  return request.post<ReadUrlResponse, { path: string }>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/audio/read-url`,
    { path }
  );
}

// --- Video via backend (signed URL) ---
export type VideoUploadUrlResponse = { url: string; path: string; expiresIn: number; downloadUrl: string; token: string };

export async function getVideoUploadUrl(
  eventId: string,
  performanceId: string,
  mime: string = "video/mp4",
  size?: number,
): Promise<VideoUploadUrlResponse> {
  const body = typeof size === "number" ? { mime, size } : { mime };
  return request.post<VideoUploadUrlResponse, typeof body>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/video/upload-url`,
    body
  );
}

export async function deleteVideo(
  eventId: string,
  performanceId: string,
  path: string
): Promise<{ success: boolean }>{
  return request.post<{ success: boolean }, { path: string }>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/video/delete`,
    { path }
  );
}

export async function listVideoFiles(
  eventId: string,
  performanceId: string,
): Promise<ListFilesResponse> {
  return request.get<ListFilesResponse>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/video`
  );
}

export async function getVideoReadUrl(
  eventId: string,
  performanceId: string,
  path: string,
): Promise<ReadUrlResponse> {
  return request.post<ReadUrlResponse, { path: string }>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/video/read-url`,
    { path }
  );
}

// --- Results & Leaderboard (admin views) ---

// Result row per judge-category
export type ResultCategoryEntry = {
  categoryId: string;
  categoryName: string;
  color: string;
  weight: number; // normalized 0..1
  judgeId: string;
  judgeName?: string | null;
  // Stage 5 additions for display in UI
  judgeDisplayName?: string | null;
  weightDisplay?: string;
  score: number; // 0..100
};

// Materialized performance result document
export type PerformanceResultDoc = {
  performanceId: string;
  performanceName?: string;
  classification?: string | null;
  categories: ResultCategoryEntry[];
  // Totals per block (keyed by blockId)
  blocks?: Record<string, number>;
  total: number; // 0..100
  computedAt: string; // ISO
};

// Leaderboard row
export type LeaderboardRow = {
  performanceId: string;
  performanceName: string;
  classification: string | null;
  total: number;
  // Totals per block (keyed by blockId)
  blocks?: Record<string, number>;
  // Placements per block (1-based ranks within each block)
  blockPlaces?: Record<string, number>;
  placeOverall: number;
  placeInClass?: number;
  released?: boolean;
  updatedAt?: string;
};

export type ExportExcelResponse = { url: string; path: string; expiresIn: number };

export async function getPerformanceResult(
  eventId: string,
  performanceId: string
): Promise<PerformanceResultDoc> {
  // Prefer v=2 shape: { event, result }, but support legacy direct doc
  const wire = await request.get<unknown>(
    `/events/${encodeURIComponent(eventId)}/results/${encodeURIComponent(performanceId)}`,
    { v: "2" }
  );
  const obj = wire as Record<string, unknown>;
  if (obj && typeof obj === "object" && obj.result && typeof obj.result === "object") {
    const result = obj.result as PerformanceResultDoc;
    return result;
  }
  return wire as PerformanceResultDoc;
}

export async function getLeaderboard(
  eventId: string,
  opts?: { classification?: string; limit?: number }
): Promise<LeaderboardRow[]> {
  return request.get<LeaderboardRow[]>(
    `/events/${encodeURIComponent(eventId)}/leaderboard`,
    opts
  );
}

// --- Stage 5: Rich Leaderboard payload (v2) ---
export type LeaderboardCategoryMeta = {
  categoryId: string;
  categoryName: string;
  color: string;
  weight: number;
  weightDisplay: string;
  judgeId: string | null;
  judgeDisplayName: string | null;
  blockId: string | null;
  // Optional for backward compatibility; derived from blocks list when available
  blockKey?: string | null;
  orderIndex: number;
};

export type LeaderboardSection = { classificationKey: string; classificationTitle: string };

export type LeaderboardRowFull = LeaderboardRow & {
  performanceLocation?: string;
  scoresByCategory?: Record<string, number>;
};

export type LeaderboardFullResponse = {
  event: { id: string; title: string; date: string; settings?: { blocksEnabled: boolean; tieBreakBlockId: string | null } };
  blocks: Block[];
  categories: LeaderboardCategoryMeta[];
  sections: LeaderboardSection[];
  rows: LeaderboardRowFull[];
  updatedAt: string;
};

export async function getLeaderboardFull(
  eventId: string,
  opts?: { classification?: string; limit?: number }
): Promise<LeaderboardFullResponse> {
  const params: Record<string, string | number | boolean | null | undefined> = { ...(opts || {}), v: "2" };
  return request.get<LeaderboardFullResponse>(
    `/events/${encodeURIComponent(eventId)}/leaderboard`,
    params
  );
}

export async function recomputeEventResults(eventId: string): Promise<RecomputeEventResultsResponse> {
  return request.post<RecomputeEventResultsResponse, undefined>(
    `/events/${encodeURIComponent(eventId)}/recompute-results`
  );
}

export async function exportEventExcel(eventId: string): Promise<ExportExcelResponse> {
  return request.post<ExportExcelResponse, undefined>(
    `/events/${encodeURIComponent(eventId)}/export-excel`
  );
}

// --- Participant endpoints ---
export type ParticipantVerifyResponse = {
  performanceId: string;
  token: string;
  released: boolean;
  status: "Pending" | "In Progress" | "Evaluated";
};

export async function verifyGroupCode(eventId: string, code: string): Promise<ParticipantVerifyResponse> {
  return request.post<ParticipantVerifyResponse, { code: string }>(
    `/events/${encodeURIComponent(eventId)}/verify-group-code`,
    { code },
    { skipAuth: true }
  );
}

export type ParticipantSummaryResponse = {
  event: { id: string; title: string; date: string };
  performance: {
    id: string;
    name: string;
    classification: string | null;
    released: boolean;
    videoUrl: string | null;
    videoStartTs: number | null;
  };
  categories: Array<{
    categoryId: string;
    categoryName: string;
    color: string;
    weight: number;
    weightDisplay: string;
    blockId: string | null;
    judgeId: string | null;
    judgeDisplayName: string | null;
    score: number | null;
    weighted: number | null;
  }>;
  blocks?: Record<string, number>;
  total: number;
  computedAt: string;
};

export type ParticipantTimelineResponse = {
  timeline: {
    startedAt: string | null;
    durationMs: number | null;
    videoUrl: string | null;
    videoStartTs: number | null;
  };
  judges: Array<{
    judgeId: string;
    judgeDisplayName: string | null;
    color: string;
    audio: { audioUrl: string | null; offsetMs: number; durationSec: number | null };
    samples: Array<{ t: number; v: number }>;
  }>;
};

export async function getParticipantSummary(
  eventId: string,
  performanceId: string,
  token: string
): Promise<ParticipantSummaryResponse> {
  return request.get<ParticipantSummaryResponse>(
    `/events/${encodeURIComponent(eventId)}/participant/${encodeURIComponent(performanceId)}/summary`,
    undefined,
    { skipAuth: true, headers: { Authorization: `Bearer ${token}` } }
  );
}

export async function getParticipantTimeline(
  eventId: string,
  performanceId: string,
  token: string
): Promise<ParticipantTimelineResponse> {
  return request.get<ParticipantTimelineResponse>(
    `/events/${encodeURIComponent(eventId)}/participant/${encodeURIComponent(performanceId)}/timeline`,
    undefined,
    { skipAuth: true, headers: { Authorization: `Bearer ${token}` } }
  );
}

// --- Participant: per-performance password verification ---
export type VerifyPerformancePasswordResponse = { access: string; tokenType: "group"; expiresIn: number };
export async function verifyPerformancePassword(
  eventId: string,
  performanceId: string,
  groupPasswordPlain: string
): Promise<VerifyPerformancePasswordResponse> {
  return request.post<VerifyPerformancePasswordResponse, { groupPasswordPlain: string }>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/verify-password`,
    { groupPasswordPlain },
    { skipAuth: true }
  );
}

// --- Host: reset performance password (during edit) ---
export type ResetPerformancePasswordResponse = { success: boolean; newGroupPassword: string };
export async function resetPerformancePassword(
  eventId: string,
  performanceId: string,
  body: { newGroupPasswordPlain?: string; length?: number }
): Promise<ResetPerformancePasswordResponse> {
  return request.post<ResetPerformancePasswordResponse, { newGroupPasswordPlain?: string; length?: number }>(
    `/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(performanceId)}/reset-password`,
    body
  );
}

export type RecomputeEventResultsResponse = {
  success: boolean;
  recomputed: number; // number of performances reprocessed
  leaderboard: number; // number of leaderboard entries updated
};