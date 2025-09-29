// Types for SSE stream messages
// Note: UI text is Ukrainian, but code comments remain in English per project preference.

import type { EventDetails, Category, Performance } from "@/api/events.request";

export type StreamEventType =
  | "initial_snapshot"
  | "event_updated"
  | "category_upserted"
  | "category_deleted"
  | "performance_added"
  | "performance_updated"
  | "performance_deleted";

export type InitialSnapshotPayload = {
  event: Pick<EventDetails, "id" | "title" | "date" | "public">;
  categories: Category[];
  performances: Performance[];
  // Added by server to compensate client clock drift
  serverNow?: number;
};

export type EventUpdatedPayload = Pick<EventDetails, "id" | "title" | "date" | "public">;

export type CategoryUpsertedPayload = Category;
export type CategoryDeletedPayload = { id: string };

// Server may include serverNow for timing-sensitive UI (e.g., countdown)
export type PerformanceAddedPayload = Performance & { serverNow?: number };
export type PerformanceUpdatedPayload = Performance & { serverNow?: number };
export type PerformanceDeletedPayload = { id: string };

export type StreamMessage =
  | { type: "initial_snapshot"; payload: InitialSnapshotPayload }
  | { type: "event_updated"; payload: EventUpdatedPayload }
  | { type: "category_upserted"; payload: CategoryUpsertedPayload }
  | { type: "category_deleted"; payload: CategoryDeletedPayload }
  | { type: "performance_added"; payload: PerformanceAddedPayload }
  | { type: "performance_updated"; payload: PerformanceUpdatedPayload }
  | { type: "performance_deleted"; payload: PerformanceDeletedPayload };

export type StreamHandlers = Partial<{
  onInitialSnapshot: (p: InitialSnapshotPayload) => void;
  onEventUpdated: (p: EventUpdatedPayload) => void;
  onCategoryUpserted: (p: CategoryUpsertedPayload) => void;
  onCategoryDeleted: (p: CategoryDeletedPayload) => void;
  onPerformanceAdded: (p: PerformanceAddedPayload) => void;
  onPerformanceUpdated: (p: PerformanceUpdatedPayload) => void;
  onPerformanceDeleted: (p: PerformanceDeletedPayload) => void;
  onAny: (m: StreamMessage) => void; // optional tap for debugging
}>;
