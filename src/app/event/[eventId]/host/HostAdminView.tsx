"use client";

import * as React from "react";
import styles from "./page.module.scss";
import type { Category, Performance } from "@/api/events.request";
import type { UseEventStreamState } from "@/hooks/useEventStream";
import ControlPanel from "@/components/widgets/ControlPanel/ControlPanel";
import PerformancesList from "@/components/widgets/PerformancesList/PerformancesList";
import CategoriesList from "@/components/widgets/CategoriesList/CategoriesList";
import ResultsModal from "@/components/widgets/ResultsModal/ResultsModal";
import Loader from "@/components/widgets/Loader/Loader";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";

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
  onStartPerformance: (id: string) => Promise<void> | void;
  onEndPerformance: (id: string) => Promise<void> | void;
  onToggleRelease: (id: string, next: boolean) => Promise<void> | void;
  onOpenResults: (id: string) => void;
  onCloseResults: () => void;
  resultsPerfId: string | null;
};

function formatDuration(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hh = String(Math.floor(total / 3600)).padStart(2, "0");
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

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
    onToggleRelease,
    onOpenResults,
    onCloseResults,
    resultsPerfId,
  } = props;

  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className={styles.page}>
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

      {loading && <Loader text="Receiving data"/>}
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
              <ControlPanel
                eventDateIso={event.dateIso || ""}
                performances={performances}
                selectedId={selectedPerfId}
                onStart={onStartPerformance}
                onEnd={onEndPerformance}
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
                items={performances}
                currentId={selectedPerfId}
                onSelect={onSelectPerformance}
                onOpenResults={onOpenResults}
                onToggleRelease={onToggleRelease}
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
