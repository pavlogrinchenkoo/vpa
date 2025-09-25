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
