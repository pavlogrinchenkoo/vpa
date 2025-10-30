"use client";

import * as React from "react";
import styles from "./page.module.scss";
import type { Category, Performance } from "@/api/events.request";
import type { UseEventStreamState } from "@/hooks/useEventStream";
import ControlPanel from "@/components/widgets/ControlPanel/ControlPanel";
import CategoriesList from "@/components/widgets/CategoriesList/CategoriesList";
import ResultsModal from "@/components/widgets/ResultsModal/ResultsModal";
import Loader from "@/components/widgets/Loader/Loader";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import ScoreTimeline from "@/components/widgets/ScoreTimeline/ScoreTimeline";
import PerformancesList from "@/components/widgets/PerformancesList/PerformancesList";
import { comparePerformancesByScheduledAt } from "@/lib/scheduledAt";
import { requestSseToken } from "@/api/events.request";
import { API_BASE } from "@/lib/config";
import ColorDot from "@/components/ui/ColorDot/ColorDot";

export type HostAdminViewProps = {
  eventId: string;
  // header
  event: { title: string; dateIso: string | null; public: boolean } | null;
  streamState: UseEventStreamState;
  onEditEvent: () => void;

  // common state
  loading: boolean;
  error: string | null;
  errorCode: number | null;

  // data
  categories: Category[];
  performances: Performance[];

  // interactions
  selectedPerfId?: string;
  onSelectPerformance?: (id: string) => void;
  onStartPerformance: (id: string, opts?: { delayMs?: number }) => Promise<void> | void;
  onEndPerformance: (id: string) => Promise<void> | void;
  onEndEvaluation: (id: string) => Promise<void> | void;
  onToggleRelease: (id: string, next: boolean) => Promise<void> | void;
  onOpenResults: (id: string) => void;
  onCloseResults: () => void;
  resultsPerfId: string | null;
};

export default function HostAdminView(props: HostAdminViewProps) {
  const {
    eventId,
    event,
    streamState,
    onEditEvent,
    loading,
    error,
    errorCode,
    categories,
    performances,
    selectedPerfId,
    onSelectPerformance,
    onStartPerformance,
    onEndPerformance,
    onEndEvaluation,
    onToggleRelease,
    onOpenResults,
    onCloseResults,
    resultsPerfId,
  } = props;

  function formatDuration(ms: number) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const hh = String(Math.floor(total / 3600)).padStart(2, "0");
    const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
    const ss = String(total % 60).padStart(2, "0");
    return `${hh}:${mm}:${ss}`;
  }

  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const sortedPerformances = React.useMemo(() => {
    return [...performances].sort(comparePerformancesByScheduledAt);
  }, [performances]);

  const activePerfForChart = React.useMemo(() => {
    if (selectedPerfId) return sortedPerformances.find((p) => p.id === selectedPerfId) || null;
    return sortedPerformances.find((p) => p.status === "In Progress") || null;
  }, [sortedPerformances, selectedPerfId]);

  type SeriesItem = { categoryId: string; label: string; color: string; points: { t: number; v: number }[] };
  const [startedAtMs, setStartedAtMs] = React.useState<number | null>(null);
  const clockSkewMsRef = React.useRef<number>(0);
  const [seriesMap, setSeriesMap] = React.useState<Map<string, SeriesItem>>(new Map());
  const [statuses, setStatuses] = React.useState<Map<string, { online?: boolean; evaluating?: boolean; micEnabled?: boolean; updatedAt?: number }>>(new Map());
  type PingAlert = { id: string; categoryId: string | null; label: string; color?: string; createdAtMs: number };
  const [pingAlerts, setPingAlerts] = React.useState<PingAlert[]>([]);

  const [nowTick, setNowTick] = React.useState(0);
  React.useEffect(() => {
    const id = window.setInterval(() => setNowTick((x) => x + 1), 1000);
    return () => window.clearInterval(id);
  }, []);
  // Force-pause flag toggled when host ends evaluation (comments-only mode)
  const [forcePaused, setForcePaused] = React.useState(false);
  // Reset force pause when active performance changes
  React.useEffect(() => { setForcePaused(false); }, [activePerfForChart?.id]);
  const nowSec = React.useMemo(() => {
    if (!startedAtMs) return 0;
    const serverNow = Date.now() - clockSkewMsRef.current;
    return Math.max(0, Math.floor((serverNow - startedAtMs) / 1000));
  }, [startedAtMs, nowTick]);

  // Pause graph time when performance is not In Progress OR scoring is disabled (comments-only mode)
  const isPaused = React.useMemo(() => {
    if (!activePerfForChart) return false;
    if (activePerfForChart.status !== "In Progress") return true;
    if (activePerfForChart.scoringEnabled === false) return true;
    if (forcePaused) return true;
    return false;
  }, [activePerfForChart, forcePaused]);
  const lastNowSecRef = React.useRef(0);
  React.useEffect(() => {
    if (!isPaused) {
      lastNowSecRef.current = nowSec;
    }
  }, [isPaused, nowSec]);
  const displayNowSec = isPaused ? lastNowSecRef.current : nowSec;

  React.useEffect(() => {
    if (!eventId || !activePerfForChart) {
      setStartedAtMs(null);
      setSeriesMap(new Map());
      setStatuses(new Map());
      return;
    }
    const perfId = activePerfForChart.id;
    let es: EventSource | null = null;
    let closed = false;

    (async () => {
      try {
        const tok = await requestSseToken(eventId);
        if (closed) return;
        const url = new URL(`${API_BASE}/events/${encodeURIComponent(eventId)}/performances/${encodeURIComponent(perfId)}/samples/stream`);
        url.searchParams.set("access", tok.access);
        const src = new EventSource(url.toString());
        es = src;

        const on = <T,>(name: string, fn: (data: T) => void) => {
          const h = (ev: MessageEvent) => {
            if (!ev.data) return;
            try { fn(JSON.parse(ev.data) as T); } catch { /* ignore */ }
          };
          src.addEventListener(name, h as EventListener);
        };

        on<{ startedAtMs: number | null; serverNowMs?: number; series: SeriesItem[] }>("initial_snapshot", (p) => {
          setStartedAtMs(p.startedAtMs ?? null);
          if (typeof p.serverNowMs === "number") {
            clockSkewMsRef.current = Date.now() - p.serverNowMs;
          }
          const m = new Map<string, SeriesItem>();
          (p.series || []).forEach((s) => m.set(s.categoryId, { ...s, points: [...s.points].sort((a, b) => a.t - b.t) }));
          setSeriesMap(m);
        });

        on<{ categoryId: string; points: { t: number; v: number }[] }>("samples_upserted", ({ categoryId, points }) => {
          setSeriesMap((prev) => {
            const next = new Map(prev);
            const cur = next.get(categoryId);
            if (!cur) return prev;
            const byT = new Map(cur.points.map((p) => [p.t, p.v] as const));
            for (const pt of points) byT.set(pt.t, pt.v);
            const merged = Array.from(byT.entries()).map(([t, v]) => ({ t, v })).sort((a, b) => a.t - b.t);
            next.set(categoryId, { ...cur, points: merged });
            return next;
          });
        });

        on<{ categoryId: string; online?: boolean; evaluating?: boolean; micEnabled?: boolean; updatedAt?: number }>("judge_status", (d) => {
          setStatuses((prev) => {
            const next = new Map(prev);
            const prevRec = next.get(d.categoryId) || {};
            next.set(d.categoryId, { ...prevRec, ...d });
            return next;
          });
        });

        on<{ categoryId: string | null; label: string; color?: string; createdAtMs?: number }>("judge_ping", (d) => {
          const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
          const item: PingAlert = { id, categoryId: d.categoryId ?? null, label: d.label || "", color: d.color, createdAtMs: d.createdAtMs ?? Date.now() };
          setPingAlerts((arr) => [...arr, item]);
          window.setTimeout(() => { setPingAlerts((arr) => arr.filter((x) => x.id !== id)); }, 5000);
          try { const audio = new Audio("/notification_sound.webm"); void audio.play(); } catch {}
        });

        src.onerror = () => { try { src.close(); } catch {} };
      } catch {
        // ignore SSE open errors
      }
    })();

    return () => {
      closed = true;
      try { es?.close(); } catch {}
    };
  }, [eventId, activePerfForChart?.id]);

  return (
    <div className={styles.page}>
      {pingAlerts.length > 0 && (
        <div className={styles.pingContainer}>
          {pingAlerts.map((p) => (
            <div key={p.id} className={styles.pingAlert} style={{ borderLeftColor: p.color || "var(--primary)" }}>
              <div className={styles.pingContent}>
                <div className={styles.pingTitle}>Notify host</div>
                <div className={styles.pingMessage}>Ping from {p.label || "Judge"}</div>
              </div>
              <div className={styles.pingActions}>
                <button className={styles.pingBtn} onClick={() => setPingAlerts((arr) => arr.filter((x) => x.id !== p.id))}>Close</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {event && (
        <header className={styles.header}>
          <div className={styles.headerRow}>
            <div>
              <h1 className={styles.title}>{event.title}</h1>
              <div className={styles.metaRow}>
                <span className={styles.metaItem}><strong>Date:</strong> {event.dateIso ? new Date(event.dateIso).toLocaleString() : "—"}</span>
                <Badge status={event.public ? "success" : "muted"}>{event.public ? "Public" : "Private"}</Badge>
                <Badge status={streamState.connected ? "success" : streamState.connecting ? "warning" : "muted"}>
                  {streamState.connected ? "Connected" : streamState.connecting ? "Connecting…" : "Disconnected"}
                </Badge>
              </div>
            </div>
            <div className={styles.headerActions}>
              <Button variant="ghost" onClick={onEditEvent}>Edit event</Button>
            </div>
          </div>
          {(() => {
            const startTs = event?.dateIso ? new Date(event.dateIso).getTime() : NaN;
            const diff = startTs - now;
            if (Number.isFinite(startTs) && diff > 0) {
              return <div className={styles.countdown}>Time until start: {formatDuration(diff)}</div>;
            }
            return null;
          })()}
        </header>
      )}

      {loading && <Loader text="Receiving data" />}
      {error && (
        <div className={styles.placeholderBox}>
          <div className={styles.alertError} role="alert" aria-live="assertive">{error}</div>
          {errorCode === 403 && <div>Make sure you are signed in as the host of this event.</div>}
          {errorCode === 404 && <div>Check the event identifier or create a new one.</div>}
        </div>
      )}

      {event && (
        <>
          {/* 1. Control panel */}
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Control panel</h2>
              <p className={styles.sectionNote}>Control the current performance</p>
            </div>
            <div className={styles.sectionBody}>
              {/* Live judges timeline (host view). Shows during/after evaluation */}
              {startedAtMs !== null && (
                <div style={{ marginBottom: 12 }}>
                  <ScoreTimeline
                    series={Array.from(seriesMap.values()).map((s) => ({ label: s.label, color: s.color, points: s.points }))}
                    nowSec={displayNowSec}
                    windowSec={120}
                    min={0}
                    max={100}
                    smoothing={0.0}
                    title={isPaused ? (activePerfForChart?.scoringEnabled === false ? "Judges timeline (comments only — paused)" : "Judges timeline (paused)") : "Judges timeline"}
                  />
                  {/* Judge statuses under the chart (color-coded by category color) */}
                  <div className={styles.judgeStatuses}>
                    {Array.from(seriesMap.values()).map((s) => {
                      const st = statuses.get(s.categoryId) || {};
                      return (
                        <div key={s.categoryId} className={styles.judgeStatusItem}>
                          <ColorDot color={s.color} className={styles.judgeDot} />
                          <span className={styles.judgeLabel}>{s.label}</span>
                          <Badge label={st.online ? "Online" : "Offline"} size="sm" />
                          <Badge label={st.evaluating ? "Evaluating" : "Idle"} size="sm" />
                          <Badge label={st.micEnabled ? "Mic on" : "Mic off"} size="sm" />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <ControlPanel
                eventDateIso={event.dateIso || ""}
                performances={sortedPerformances}
                selectedId={selectedPerfId}
                onStart={(perfId, opts) => onStartPerformance(perfId, opts)}
                onEnd={onEndPerformance}
                onEndEvaluation={async (perfId) => {
                  // Immediately freeze the graph for host upon entering comments-only mode
                  setForcePaused(true);
                  await onEndEvaluation(perfId);
                }}
              />
            </div>
          </section>

          {/* 2. Performances (moved before Categories) */}
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Performances</h2>
              <p className={styles.sectionNote}>Manage results after evaluation</p>
            </div>
            <div className={styles.sectionBody}>
              <PerformancesList
                items={sortedPerformances}
                currentId={selectedPerfId}
                onSelect={onSelectPerformance}
                onOpenResults={onOpenResults}
                onToggleRelease={onToggleRelease}
                onOpenParticipant={() => {
                  // Open participant code entry page for this event
                  window.location.href = `/event/${encodeURIComponent(eventId)}/participant`;
                }}
              />
            </div>
          </section>

          {/* 3. Categories */}
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Categories</h2>
              <p className={styles.sectionNote}>List of categories and assigned judges</p>
            </div>
            <div className={styles.sectionBody}>
              <CategoriesList items={categories} />
            </div>
          </section>

          {/* Results modal */}
          {resultsPerfId && (
            <ResultsModal
              open={!!resultsPerfId}
              eventId={eventId}
              performanceId={resultsPerfId}
              onClose={onCloseResults}
              onToggleRelease={(next) => onToggleRelease(resultsPerfId, next)}
            />
          )}
        </>
      )}
    </div>
  );
}
