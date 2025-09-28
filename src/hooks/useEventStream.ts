// useEventStream.ts — SSE hook for host event page
// - Establishes SSE connection using a short-lived query token
// - Auto-renews token before TTL and reconnects seamlessly
// - Handles reconnection with incremental backoff
// - Dispatches parsed stream messages to provided handlers
// - Exposes connection state (connecting/connected/error/fallback)

import { useEffect, useRef, useState } from "react";
import { API_BASE } from "@/lib/config";
import { requestSseToken } from "@/api/events.request";
import type {
  StreamHandlers,
  StreamMessage,
  InitialSnapshotPayload,
  EventUpdatedPayload,
  CategoryUpsertedPayload,
  CategoryDeletedPayload,
  PerformanceAddedPayload,
  PerformanceUpdatedPayload,
  PerformanceDeletedPayload,
} from "@/types/stream";

function isClient(): boolean {
  return typeof window !== "undefined" && typeof document !== "undefined";
}

export type UseEventStreamState = {
  connecting: boolean;
  connected: boolean;
  error: string | null;
  // When true, consumer may enable polling fallback
  fallback: boolean;
};

export function useEventStream(eventId: string, handlers: StreamHandlers = {}): UseEventStreamState {
  const esRef = useRef<EventSource | null>(null);
  const tokenTimerRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const attemptsRef = useRef(0);
  const openingRef = useRef(false);
  const lastOpenAtRef = useRef<number>(0);
  const tokenRef = useRef<{ access: string; expiresAt: number; fetchedAt: number } | null>(null);
  const MIN_TOKEN_REUSE_MS = 30000; // avoid fetching a new token more than once every 30s
  const [state, setState] = useState<UseEventStreamState>({ connecting: false, connected: false, error: null, fallback: false });
  const DBG = process.env.NODE_ENV !== "production";

  // Keep latest handlers in refs to avoid effect re-subscribe loops
  const handlersRef = useRef<StreamHandlers>({});
  useEffect(() => {
    handlersRef.current = handlers;
  }, [handlers]);

  useEffect(() => {
    if (!isClient() || !eventId) return;
    // Reset cached token on eventId change to avoid audience mismatch
    tokenRef.current = null;

    let aborted = false;

    async function getValidToken(): Promise<{ access: string; expiresIn: number; expiresAt: number }> {
      const now = Date.now();
      const cached = tokenRef.current;
      if (cached) {
        // Reuse token if it was fetched recently to prevent token request floods during reconnects
        if (now - cached.fetchedAt < MIN_TOKEN_REUSE_MS) {
          const expiresIn = Math.max(1, Math.floor((cached.expiresAt - now) / 1000));
          return { access: cached.access, expiresIn, expiresAt: cached.expiresAt };
        }
        // Otherwise, reuse if it still has sufficient lifetime
        if (cached.expiresAt - now > 60_000) {
          const expiresIn = Math.max(1, Math.floor((cached.expiresAt - now) / 1000));
          return { access: cached.access, expiresIn, expiresAt: cached.expiresAt };
        }
      }
      const tok = await requestSseToken(eventId);
      const expiresAt = now + Math.max(1, tok.expiresIn) * 1000;
      tokenRef.current = { access: tok.access, expiresAt, fetchedAt: now };
      if (DBG) {
        // eslint-disable-next-line no-console
        console.debug("[SSE] token acquired", { eventId, expIn: tok.expiresIn });
      }
      return { access: tok.access, expiresIn: tok.expiresIn, expiresAt };
    }

    async function openWithToken() {
      if (openingRef.current) return; // prevent concurrent opens
      openingRef.current = true;
      clearAllTimers();
      setState((s) => ({ ...s, connecting: true, error: null }));

      try {
        // 1) Acquire or reuse short-lived token
        const tok = await getValidToken();
        if (aborted) return;

        // 2) Open EventSource
        const url = new URL(`${API_BASE}/events/${encodeURIComponent(eventId)}/stream`);
        url.searchParams.set("access", tok.access);
        if (DBG) {
          // eslint-disable-next-line no-console
          console.debug("[SSE] opening stream", { url: url.toString() });
        }
        const es = new EventSource(url.toString(), { withCredentials: false });
        esRef.current = es;

        // Helper to subscribe to named SSE events with JSON payloads
        const on = <T>(name: string, fn: (data: T) => void) => {
          const handler = (ev: MessageEvent) => {
            if (!ev.data) return;
            try {
              const data = JSON.parse(ev.data) as T;
              fn(data);
            } catch {
              // ignore parse errors
            }
          };
          es.addEventListener(name, handler as EventListener);
        };

        // Register listeners BEFORE onopen to avoid missing early events
        on("ready", () => {});
        on("heartbeat", () => {});
        on<InitialSnapshotPayload>("initial_snapshot", (payload) => {
          const h = handlersRef.current;
          const m: StreamMessage = { type: "initial_snapshot", payload };
          h.onAny?.(m);
          h.onInitialSnapshot?.(payload);
        });
        on<EventUpdatedPayload>("event_updated", (payload) => {
          const h = handlersRef.current;
          const m: StreamMessage = { type: "event_updated", payload };
          h.onAny?.(m);
          h.onEventUpdated?.(payload);
        });
        on<CategoryUpsertedPayload>("category_upserted", (payload) => {
          const h = handlersRef.current;
          const m: StreamMessage = { type: "category_upserted", payload };
          h.onAny?.(m);
          h.onCategoryUpserted?.(payload);
        });
        on<CategoryDeletedPayload>("category_deleted", (payload) => {
          const h = handlersRef.current;
          const m: StreamMessage = { type: "category_deleted", payload };
          h.onAny?.(m);
          h.onCategoryDeleted?.(payload);
        });
        on<PerformanceAddedPayload>("performance_added", (payload) => {
          const h = handlersRef.current;
          const m: StreamMessage = { type: "performance_added", payload };
          h.onAny?.(m);
          h.onPerformanceAdded?.(payload);
        });
        on<PerformanceUpdatedPayload>("performance_updated", (payload) => {
          const h = handlersRef.current;
          const m: StreamMessage = { type: "performance_updated", payload };
          h.onAny?.(m);
          h.onPerformanceUpdated?.(payload);
        });
        on<PerformanceDeletedPayload>("performance_deleted", (payload) => {
          const h = handlersRef.current;
          const m: StreamMessage = { type: "performance_deleted", payload };
          h.onAny?.(m);
          h.onPerformanceDeleted?.(payload);
        });
        on<unknown>("error", (payload) => {
          const code = ((): string | null => {
            if (payload && typeof payload === "object" && "code" in (payload as Record<string, unknown>)) {
              const v = (payload as { code?: unknown }).code;
              return typeof v === "string" ? v : null;
            }
            return null;
          })();
          setState((s) => ({ ...s, error: code ?? "Server error" }));
        });

        // Generic fallback if server emits unnamed 'message' events
        es.onmessage = (ev) => {
          if (!ev.data) return;
          try {
            const msg = JSON.parse(ev.data) as { type?: StreamMessage["type"]; payload?: unknown };
            const h = handlersRef.current;
            if (msg?.type) {
              switch (msg.type) {
                case "initial_snapshot": {
                  const m: StreamMessage = { type: "initial_snapshot", payload: msg.payload as InitialSnapshotPayload };
                  h.onAny?.(m);
                  h.onInitialSnapshot?.(m.payload);
                  break;
                }
                case "event_updated": {
                  const m: StreamMessage = { type: "event_updated", payload: msg.payload as EventUpdatedPayload };
                  h.onAny?.(m);
                  h.onEventUpdated?.(m.payload);
                  break;
                }
                case "category_upserted": {
                  const m: StreamMessage = { type: "category_upserted", payload: msg.payload as CategoryUpsertedPayload };
                  h.onAny?.(m);
                  h.onCategoryUpserted?.(m.payload);
                  break;
                }
                case "category_deleted": {
                  const m: StreamMessage = { type: "category_deleted", payload: msg.payload as CategoryDeletedPayload };
                  h.onAny?.(m);
                  h.onCategoryDeleted?.(m.payload);
                  break;
                }
                case "performance_added": {
                  const m: StreamMessage = { type: "performance_added", payload: msg.payload as PerformanceAddedPayload };
                  h.onAny?.(m);
                  h.onPerformanceAdded?.(m.payload);
                  break;
                }
                case "performance_updated": {
                  const m: StreamMessage = { type: "performance_updated", payload: msg.payload as PerformanceUpdatedPayload };
                  h.onAny?.(m);
                  h.onPerformanceUpdated?.(m.payload);
                  break;
                }
                case "performance_deleted": {
                  const m: StreamMessage = { type: "performance_deleted", payload: msg.payload as PerformanceDeletedPayload };
                  h.onAny?.(m);
                  h.onPerformanceDeleted?.(m.payload);
                  break;
                }
                default: break;
              }
            }
          } catch { /* ignore */ }
        };

        es.onopen = () => {
          if (DBG) {
            // eslint-disable-next-line no-console
            console.info("[SSE] open");
          }
          setState({ connecting: false, connected: true, error: null, fallback: false });
          openingRef.current = false;
          lastOpenAtRef.current = Date.now();
          // Schedule token renewal now that the stream is actually open
          scheduleTokenRenewal(tok.expiresIn);
        };

        es.onerror = (ev) => {
          if (DBG) {
            // eslint-disable-next-line no-console
            console.warn("[SSE] error event", ev);
          }
          // Close and attempt reconnect with backoff
          safeClose();
          openingRef.current = false;
          scheduleReconnect();
        };
      } catch (e) {
        // Failed to get token or open stream
        const status = (e && typeof e === "object" && "status" in (e as Record<string, unknown>)) ? (e as { status?: number }).status : undefined;
        const message = e instanceof Error ? e.message : "Stream connection failed";
        if (DBG) {
          // eslint-disable-next-line no-console
          console.error("[SSE] openWithToken failed", { status, message, error: e });
        }
        // On auth errors, stop retrying and enable fallback immediately
        if (status === 401 || status === 403) {
          setState({ connecting: false, connected: false, error: message, fallback: true });
          openingRef.current = false;
          return;
        }
        setState({ connecting: false, connected: false, error: message, fallback: false });
        openingRef.current = false;
        scheduleReconnect();
      }
    }

    function scheduleTokenRenewal(expiresInSec: number) {
      // Renew 60 seconds before expiry; enforce a minimum 5s to avoid tight loops on bad TTL
      const raw = (expiresInSec - 60) * 1000;
      const delayMs = Math.max(5000, isFinite(raw) ? raw : 5000);
      tokenTimerRef.current = window.setTimeout(() => {
        // Re-open with a refreshed token seamlessly
        safeClose();
        // Invalidate token to force refresh next time
        tokenRef.current = null;
        openWithToken();
      }, delayMs);
    }

    function scheduleReconnect() {
      // Exponential backoff, then stop after too many failures (fallback only)
      // If the previous connection was stable for long enough, reset failures
      const sinceOpen = lastOpenAtRef.current ? Date.now() - lastOpenAtRef.current : null;
      if (sinceOpen !== null && sinceOpen > 15000) {
        attemptsRef.current = 0;
      }
      const step = attemptsRef.current;
      // If we already failed 5+ times, enable fallback and stop reconnecting
      if (step >= 5) {
        setState((s) => ({ ...s, connecting: false, connected: false, fallback: true }));
        return;
      }
      let delayMs: number;
      if (step === 0) delayMs = 1000;
      else if (step === 1) delayMs = 2000;
      else if (step === 2) delayMs = 5000;
      else delayMs = 10000;
      attemptsRef.current = step + 1;
      setState((s) => ({ ...s, connecting: true, connected: false }));
      reconnectTimerRef.current = window.setTimeout(() => {
        if (attemptsRef.current >= 5) {
          setState((s) => ({ ...s, fallback: true }));
        }
        openWithToken();
      }, delayMs);
    }

    function safeClose() {
      if (esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
      clearAllTimers();
      // Allow subsequent open attempts (important in React StrictMode dev where effects run twice)
      openingRef.current = false;
      setState((s) => ({ ...s, connected: false }));
    }

    function clearAllTimers() {
      if (tokenTimerRef.current) {
        window.clearTimeout(tokenTimerRef.current);
        tokenTimerRef.current = null;
      }
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    }

    // Open stream initially
    openWithToken();

    return () => {
      aborted = true;
      safeClose();
    };
  }, [eventId]);

  return state;
}
