"use client";

import {useEffect, useReducer, useState} from "react";
import {useParams, useRouter} from "next/navigation";
import Protected from "@/components/Protected";
import HostAdminView from "./HostAdminView";
import { DEFAULT_COLOR } from "@/lib/colorPalette";
import {
  getEvent,
  type EventDetails,
  type Category,
  type Performance,
  startPerformance,
  endPerformance,
  endEvaluation,
  releasePerformance,
  unreleasePerformance,
  listCategories,
  listPerformances
} from "@/api/events.request";
import {useToast} from "@/components/toast/ToastProvider";
import {ApiError} from "@/api/request";
import {useEventStream, type UseEventStreamState} from "@/hooks/useEventStream";
import type {
  InitialSnapshotPayload,
  EventUpdatedPayload,
  CategoryUpsertedPayload,
  CategoryDeletedPayload,
  PerformanceAddedPayload,
  PerformanceUpdatedPayload,
  PerformanceDeletedPayload
} from "@/types/stream";
// View-only UI moved to HostAdminView

// StreamConnector mounted only after event is loaded. Defined at top level to keep component identity stable
function StreamConnector({
                           eventId,
                           onStateChange,
                           onInitialSnapshot,
                           onEventUpdated,
                           onCategoryUpserted,
                           onCategoryDeleted,
                           onPerformanceAdded,
                           onPerformanceUpdated,
                           onPerformanceDeleted,
                         }: {
  eventId: string;
  onStateChange: (s: UseEventStreamState) => void;
  onInitialSnapshot: (p: InitialSnapshotPayload) => void;
  onEventUpdated: (p: EventUpdatedPayload) => void;
  onCategoryUpserted: (p: CategoryUpsertedPayload) => void;
  onCategoryDeleted: (p: CategoryDeletedPayload) => void;
  onPerformanceAdded: (p: PerformanceAddedPayload) => void;
  onPerformanceUpdated: (p: PerformanceUpdatedPayload) => void;
  onPerformanceDeleted: (p: PerformanceDeletedPayload) => void;
}) {
  const state = useEventStream(eventId, {
    onInitialSnapshot,
    onEventUpdated,
    onCategoryUpserted,
    onCategoryDeleted,
    onPerformanceAdded,
    onPerformanceUpdated,
    onPerformanceDeleted,
  });
  useEffect(() => {
    onStateChange(state);
  }, [state, onStateChange]);
  return null;
}

export default function HostAdminPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<number | null>(null);
  // UI timers moved to HostAdminView
  const [resultsPerfId, setResultsPerfId] = useState<string | null>(null);
  const [selectedPerfId, setSelectedPerfId] = useState<string | undefined>(undefined);

  // View-model state managed by reducer (kept in sync by SSE)
  type BaseEvent = Pick<EventDetails, "id" | "title" | "date" | "public">;
  type VmState = { event: BaseEvent | null; categories: Category[]; performances: Performance[] };
  type VmAction =
    | { type: "SET_INITIAL"; payload: VmState }
    | { type: "INITIAL_SNAPSHOT"; payload: InitialSnapshotPayload }
    | { type: "EVENT_UPDATED"; payload: EventUpdatedPayload }
    | { type: "CATEGORY_UPSERTED"; payload: CategoryUpsertedPayload }
    | { type: "CATEGORY_DELETED"; payload: CategoryDeletedPayload }
    | { type: "PERFORMANCE_ADDED"; payload: PerformanceAddedPayload }
    | { type: "PERFORMANCE_UPDATED"; payload: PerformanceUpdatedPayload }
    | { type: "PERFORMANCE_DELETED"; payload: PerformanceDeletedPayload }
    | { type: "REPLACE_CATEGORIES"; payload: Category[] }
    | { type: "REPLACE_PERFORMANCES"; payload: Performance[] };

  function vmReducer(state: VmState, action: VmAction): VmState {
    switch (action.type) {
      case "SET_INITIAL":
        return {
          event: action.payload.event,
          categories: action.payload.categories,
          performances: action.payload.performances,
        };
      case "INITIAL_SNAPSHOT":
        return {
          event: action.payload.event,
          categories: action.payload.categories,
          performances: action.payload.performances,
        };
      case "EVENT_UPDATED":
        return state.event
          ? {...state, event: {...state.event, ...action.payload}}
          : {...state, event: action.payload};
      case "CATEGORY_UPSERTED": {
        const idx = state.categories.findIndex((c) => c.id === action.payload.id);
        if (idx >= 0) {
          const copy = state.categories.slice();
          copy[idx] = action.payload;
          return {...state, categories: copy};
        }
        return {...state, categories: [action.payload, ...state.categories]};
      }
      case "CATEGORY_DELETED":
        return {...state, categories: state.categories.filter((c) => c.id !== action.payload.id)};
      case "PERFORMANCE_ADDED": {
        const idx = state.performances.findIndex((p) => p.id === action.payload.id);
        if (idx >= 0) {
          const copy = state.performances.slice();
          copy[idx] = action.payload;
          return {...state, performances: copy};
        }
        return {...state, performances: [action.payload, ...state.performances]};
      }
      case "PERFORMANCE_UPDATED": {
        const idx = state.performances.findIndex((p) => p.id === action.payload.id);
        if (idx >= 0) {
          const copy = state.performances.slice();
          copy[idx] = action.payload;
          return {...state, performances: copy};
        }
        return {...state, performances: [action.payload, ...state.performances]};
      }
      case "PERFORMANCE_DELETED":
        return {...state, performances: state.performances.filter((p) => p.id !== action.payload.id)};
      case "REPLACE_CATEGORIES":
        return {...state, categories: action.payload};
      case "REPLACE_PERFORMANCES":
        return {...state, performances: action.payload};
      default:
        return state;
    }
  }

  const [vm, dispatch] = useReducer(vmReducer, {event: null, categories: [], performances: []});
  const [streamState, setStreamState] = useState<UseEventStreamState>({
    connecting: false,
    connected: false,
    error: null,
    fallback: false
  });

  // Normalize event.date (can be ISO string from SSE or Firestore Timestamp from REST)
  function toIsoDate(v: unknown): string | null {
    if (typeof v === "string") return v;
    if (v && typeof v === "object" && "_seconds" in (v as any) && typeof (v as any)._seconds === "number") {
      return new Date((v as any)._seconds * 1000).toISOString();
    }
    return null;
  }

  useEffect(() => {
    if (!eventId) return;
    setLoading(true);
    getEvent(eventId)
      .then((d) => {
        const base = {id: d.id, title: d.title, date: d.date, public: d.public} as BaseEvent;
        // Normalize categories to strict Category[] shape
        const cats: Category[] = (d.categories ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          color: c.color || DEFAULT_COLOR,
          weight: typeof c.weight === "number" ? c.weight : 0,
          judgeId: c.judgeId ?? undefined,
          // Try to extract judge email if provided by REST (either explicit or via judge object)
          judgeEmail: (c as any).judgeEmail ?? ((c as any).judge && typeof (c as any).judge === "object" ? (c as any).judge.email ?? null : null),
        }));
        // Normalize performances to strict Performance[] shape
        const perfs: Performance[] = (d.performances ?? []).map((p) => {
          const raw = String(p.status);
          const status: Performance["status"] = raw === "In Progress" ? "In Progress" : raw === "Evaluated" ? "Evaluated" : "Pending";
          const startedAt = ("startedAt" in p ? (p as { startedAt?: string | null }).startedAt ?? null : null);
          const evaluatedAt = ("evaluatedAt" in p ? (p as { evaluatedAt?: string | null }).evaluatedAt ?? null : null);
          const released = ("released" in p ? (p as { released?: boolean }).released : undefined);
          return {
            id: p.id,
            name: p.name,
            status,
            videoUrl: p.videoUrl ?? null,
            videoStartTs: typeof p.videoStartTs === "number" ? p.videoStartTs : (p.videoStartTs === null ? null : undefined),
            startedAt,
            evaluatedAt,
            released,
          };
        });

        dispatch({type: "SET_INITIAL", payload: {event: base, categories: cats, performances: perfs}});
      })
      .catch((e) => {
        if (e instanceof ApiError) {
          setErrorCode(e.status);
          const msg = e.status === 403
            ? "У вас немає прав доступу до цієї події."
            : e.status === 404
              ? "Подію не знайдено."
              : e.message || "Помилка завантаження події";
          setError(msg);
          toast.error(msg);
        } else {
          const msg = (e as Error).message || "Failed to load event";
          setError(msg);
          toast.error(msg);
        }
      })
      .finally(() => setLoading(false));
  }, [eventId, toast]);

  // Stream connector rendered only when event data is loaded and user passed Protected

  // Polling fallback when SSE is degraded (runs outside of initial fetch effect)
  useEffect(() => {
    if (!vm.event || !streamState.fallback) return;
    let cancelled = false;

    async function tick() {
      try {
        const [catsRaw, perfsRaw] = await Promise.all([
          listCategories(eventId),
          listPerformances(eventId),
        ]);
        if (cancelled) return;
        const cats: Category[] = (catsRaw ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          color: c.color || DEFAULT_COLOR,
          weight: typeof c.weight === "number" ? c.weight : 0,
          judgeId: c.judgeId ?? undefined,
          judgeEmail: c.judgeEmail ?? null,
        }));
        const perfs: Performance[] = (perfsRaw ?? []).map((p) => {
          const raw = String(p.status);
          const status: Performance["status"] = raw === "In Progress" ? "In Progress" : raw === "Evaluated" ? "Evaluated" : "Pending";
          const startedAt = ("startedAt" in p ? (p as { startedAt?: string | null }).startedAt ?? null : null);
          const evaluatedAt = ("evaluatedAt" in p ? (p as { evaluatedAt?: string | null }).evaluatedAt ?? null : null);
          const released = ("released" in p ? (p as { released?: boolean }).released : undefined);
          return {
            id: p.id,
            name: p.name,
            status,
            videoUrl: p.videoUrl ?? null,
            videoStartTs: typeof p.videoStartTs === "number" ? p.videoStartTs : (p.videoStartTs === null ? null : undefined),
            startedAt,
            evaluatedAt,
            released
          };
        });
        dispatch({type: "REPLACE_CATEGORIES", payload: cats});
        dispatch({type: "REPLACE_PERFORMANCES", payload: perfs});
      } catch {
        // ignore polling errors; next tick will try again
      }
    }

    // initial and interval ticks
    tick();
    const id = window.setInterval(tick, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [eventId, vm.event, streamState.fallback]);

  // Countdown formatting handled inside HostAdminView

  function onEdit() {
    if (!eventId) return;
    router.push(`/event/${encodeURIComponent(eventId)}/edit`);
  }


  async function handleStart(id: string, opts?: { delayMs?: number }) {
    try {
      await startPerformance(eventId, id, opts);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to start evaluation";
      toast.error(msg);
    }
  }

  async function handleEnd(id: string) {
    try {
      await endPerformance(eventId, id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to finish evaluation";
      toast.error(msg);
    }
  }

  async function handleEndEvaluation(id: string) {
    try {
      await endEvaluation(eventId, id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to end performance evaluation";
      toast.error(msg);
    }
  }

  async function handleToggleRelease(id: string, next: boolean) {
    try {
      if (next) await releasePerformance(eventId, id);
      else await unreleasePerformance(eventId, id);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to change results visibility";
      toast.error(msg);
    }
  }

  return (
    <Protected requiredRole="host" eventId={eventId}>
      {vm.event && (
        <StreamConnector
          eventId={eventId}
          onStateChange={setStreamState}
          onInitialSnapshot={(p) => dispatch({ type: "INITIAL_SNAPSHOT", payload: p })}
          onEventUpdated={(p) => dispatch({ type: "EVENT_UPDATED", payload: p })}
          onCategoryUpserted={(p) => dispatch({ type: "CATEGORY_UPSERTED", payload: p })}
          onCategoryDeleted={(p) => dispatch({ type: "CATEGORY_DELETED", payload: p })}
          onPerformanceAdded={(p) => dispatch({ type: "PERFORMANCE_ADDED", payload: p })}
          onPerformanceUpdated={(p) => dispatch({ type: "PERFORMANCE_UPDATED", payload: p })}
          onPerformanceDeleted={(p) => dispatch({ type: "PERFORMANCE_DELETED", payload: p })}
        />
      )}
      <HostAdminView
        eventId={eventId}
        event={vm.event ? { title: vm.event.title, dateIso: toIsoDate(vm.event.date), public: vm.event.public } : null}
        streamState={streamState}
        onEditEvent={onEdit}
        loading={loading}
        error={error}
        errorCode={errorCode}
        categories={vm.categories}
        performances={vm.performances}
        selectedPerfId={selectedPerfId}
        onSelectPerformance={(id) => setSelectedPerfId(id)}
        onStartPerformance={handleStart}
        onEndPerformance={handleEnd}
        onEndEvaluation={handleEndEvaluation}
        onToggleRelease={handleToggleRelease}
        onOpenResults={(id) => router.push(`/events/${encodeURIComponent(eventId)}/admin/results?performanceId=${encodeURIComponent(id)}`)}
        onCloseResults={() => setResultsPerfId(null)}
        resultsPerfId={resultsPerfId}
      />
    </Protected>
  );
}
