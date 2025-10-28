import React, { useEffect, useMemo, useState } from "react";
import styles from "./ControlPanel.module.scss";
import type { Performance } from "@/api/events.request";
import Badge from "@/components/ui/Badge";
import { formatScheduledHHMM } from "@/lib/scheduledAt";
import ConfirmDialog from "@/components/widgets/ConfirmDialog/ConfirmDialog";
import Button from "@/components/ui/Button";

export type ControlPanelProps = {
  eventDateIso: string;
  performances: Performance[];
  selectedId?: string; // externally selected performance id (e.g., from list click)
  onStart: (performanceId: string, opts?: { delayMs?: number }) => Promise<void> | void;
  onEnd: (performanceId: string) => Promise<void> | void;
  onEndEvaluation?: (performanceId: string) => Promise<void> | void;
};

// Helper to choose the initial/current performance
function pickCurrentIndex(items: Performance[]): number {
  const inProgressIdx = items.findIndex((p) => p.status === "In Progress");
  if (inProgressIdx >= 0) return inProgressIdx;
  const pendingIdx = items.findIndex((p) => p.status === "Pending");
  if (pendingIdx >= 0) return pendingIdx;
  if (items.length === 0) return -1;
  // last evaluated
  const evaluated = items
    .map((p, i) => ({ i, at: p.evaluatedAt ? new Date(p.evaluatedAt).getTime() : 0 }))
    .sort((a, b) => b.at - a.at);
  return evaluated.length > 0 ? evaluated[0].i : 0;
}

function formatHMS(sec: number): string {
  const hh = String(Math.floor(sec / 3600)).padStart(2, "0");
  const mm = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const ss = String(sec % 60).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export default function ControlPanel({ eventDateIso, performances, selectedId, onStart, onEnd, onEndEvaluation }: ControlPanelProps) {
  const [now, setNow] = useState<number>(() => Date.now());
  // Default arming delay for start (ms). Judges will see a countdown to startedAt.
  const DEFAULT_DELAY_MS = 3000;
  // Optimistic overrides to reflect immediate UI after actions
  const [optimistic, setOptimistic] = useState<Record<string, { status?: Performance["status"]; startedAt?: number; evaluatedAt?: number; scoringEnabled?: boolean }>>({});
  // Build ordered list: In Progress -> Pending -> Evaluated (evaluatedAt desc)
  const ordered = useMemo(() => {
    const inProgress = performances.filter((p) => p.status === "In Progress");
    const pending = performances.filter((p) => p.status === "Pending");
    const evaluated = performances
      .filter((p) => p.status === "Evaluated")
      .sort((a, b) => {
        const ta = a.evaluatedAt ? new Date(a.evaluatedAt).getTime() : 0;
        const tb = b.evaluatedAt ? new Date(b.evaluatedAt).getTime() : 0;
        return tb - ta;
      });
    return [...inProgress, ...pending, ...evaluated];
  }, [performances]);

  const [index, setIndex] = useState<number>(() => pickCurrentIndex(ordered));
  const [confirm, setConfirm] = useState<{ mode: "start" | "end" | "endEval"; open: boolean; loading: boolean }>({ mode: "start", open: false, loading: false });

  // Keep selection in sync with incoming list
  useEffect(() => {
    // Sync current index with external selection first; fallback to pick from ordered
    if (selectedId) {
      const i = ordered.findIndex((p) => p.id === selectedId);
      if (i >= 0) {
        setIndex(i);
        return;
      }
    }
    setIndex(pickCurrentIndex(ordered));
  }, [ordered, selectedId]);

  // Tick for timers
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const current = index >= 0 ? ordered[index] : undefined;
  const currentStatus: Performance["status"] | undefined = current
    ? (optimistic[current.id]?.status ?? current.status)
    : undefined;
  const currentScoringEnabled: boolean | undefined = current
    ? (optimistic[current.id]?.scoringEnabled ?? current.scoringEnabled)
    : undefined;

  const countdown = useMemo(() => {
    const startTs = new Date(eventDateIso).getTime();
    const diff = startTs - now;
    if (!Number.isFinite(startTs)) return null;
    if (diff <= 0) return null;
    return formatHMS(Math.floor(diff / 1000));
  }, [eventDateIso, now]);

  const elapsed = useMemo(() => {
    if (!current || currentStatus !== "In Progress") return null;
    const s = optimistic[current.id]?.startedAt ?? (current.startedAt ? new Date(current.startedAt).getTime() : NaN);
    if (!Number.isFinite(s)) return null;
    return formatHMS(Math.max(0, Math.floor((now - s) / 1000)));
  }, [current, currentStatus, optimistic, now]);

  const duration = useMemo(() => {
    if (!current || currentStatus !== "Evaluated") return null;
    const s = optimistic[current.id]?.startedAt ?? (current.startedAt ? new Date(current.startedAt).getTime() : NaN);
    const e = optimistic[current.id]?.evaluatedAt ?? (current.evaluatedAt ? new Date(current.evaluatedAt).getTime() : NaN);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
    return formatHMS(Math.floor((e - s) / 1000));
  }, [current, currentStatus, optimistic]);

  const scheduledDisplay = useMemo(() => formatScheduledHHMM(current?.scheduledAt) || null, [current?.scheduledAt]);

  function prev() {
    if (ordered.length === 0) return;
    setIndex((i) => {
      const next = Math.max(0, i - 1);
      return next;
    });
  }

  function next() {
    if (ordered.length === 0) return;
    setIndex((i) => {
      const next = Math.min(ordered.length - 1, i + 1);
      return next;
    });
  }

  async function confirmAction() {
    if (!current) return;
    setConfirm((c) => ({ ...c, loading: true }));
    try {
      if (confirm.mode === "start") {
        // Optimistically reflect In Progress with local startedAt
        const startedAt = Date.now() + DEFAULT_DELAY_MS;
        setOptimistic((prev) => ({ ...prev, [current.id]: { ...(prev[current.id] || {}), status: "In Progress", startedAt } }));
        await onStart(current.id, { delayMs: DEFAULT_DELAY_MS });
      } else if (confirm.mode === "end") {
        // Optimistically reflect Evaluated and compute duration
        const evaluatedAt = Date.now();
        setOptimistic((prev) => ({ ...prev, [current.id]: { ...(prev[current.id] || {}), status: "Evaluated", evaluatedAt } }));
        await onEnd(current.id);
      } else if (confirm.mode === "endEval") {
        // Optimistically turn off scoring while staying In Progress
        setOptimistic((prev) => ({ ...prev, [current.id]: { ...(prev[current.id] || {}), scoringEnabled: false } }));
        await onEndEvaluation?.(current.id);
      }
      setConfirm({ mode: "start", open: false, loading: false });
    } catch {
      // Roll back optimistic state on error
      setOptimistic((prev) => {
        const copy = { ...prev };
        delete copy[current.id];
        return copy;
      });
      setConfirm((c) => ({ ...c, loading: false }));
    }
  }

  return (
    <div className={styles.panel}>
      {!current ? (
        <div className={styles.empty}>No performances</div>
      ) : (
        <>
          <div className={styles.row}>
            <div className={styles.main}>
              <div className={styles.titleRow}>
                <h3 className={styles.perfTitle}>{current.name}</h3>
                <Badge label={currentStatus || current?.status || "Pending"} />
              </div>
              <div className={styles.infoRow}>
                {scheduledDisplay && (
                  <span className={styles.info}>Scheduled: {scheduledDisplay}</span>
                )}
                {currentStatus === "Pending" && countdown && (
                  <span className={styles.info}>Time until start: {countdown}</span>
                )}
                {currentStatus === "In Progress" && elapsed && (
                  <span className={styles.info}>Elapsed: {elapsed}</span>
                )}
                {currentStatus === "Evaluated" && duration && (
                  <span className={styles.info}>Duration: {duration}</span>
                )}
              </div>
            </div>
            <div className={styles.actions}>
              {currentStatus === "Pending" && (
                <>
                  <Button variant="ghost" onClick={prev} disabled={index <= 0}>Previous</Button>
                  <Button onClick={() => setConfirm({ mode: "start", open: true, loading: false })}>Start evaluation</Button>
                  <Button variant="ghost" onClick={next} disabled={index >= performances.length - 1}>Next</Button>
                </>
              )}
              {currentStatus === "In Progress" && (
                <>
                  {(currentScoringEnabled ?? true) && (
                    <Button onClick={() => setConfirm({ mode: "endEval", open: true, loading: false })}>End performance evaluation</Button>
                  )}
                  <Button variant="danger" onClick={() => setConfirm({ mode: "end", open: true, loading: false })}>Exit performance</Button>
                </>
              )}
              {currentStatus === "Evaluated" && (
                <>
                  <Button variant="ghost" onClick={prev} disabled={index <= 0}>Previous</Button>
                  <Button variant="ghost" onClick={next} disabled={index >= performances.length - 1}>Next</Button>
                </>
              )}
            </div>
          </div>
          <ConfirmDialog
            open={confirm.open}
            title={
              confirm.mode === "start"
                ? "Start evaluation?"
                : confirm.mode === "endEval"
                  ? "End performance evaluation?"
                  : "Exit performance?"
            }
            description={
              confirm.mode === "start"
                ? "Confirm starting evaluation for the current performance."
                : confirm.mode === "endEval"
                  ? "This will stop scoring (slider) for judges but keep audio comments recording."
                  : "This will finish the performance entirely and mark it Evaluated."
            }
            confirmText={confirm.mode === "start" ? "Start" : confirm.mode === "endEval" ? "End evaluation" : "Exit"}
            onConfirm={confirmAction}
            onCancel={() => setConfirm((c) => ({ ...c, open: false }))}
            loading={confirm.loading}
          />
        </>
      )}
    </div>
  );
}
