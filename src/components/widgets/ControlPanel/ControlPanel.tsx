"use client";

import React, { useEffect, useMemo, useState } from "react";
import styles from "./ControlPanel.module.scss";
import type { Performance } from "@/api/events.request";
import StatusBadge from "@/components/widgets/StatusBadge/StatusBadge";
import ConfirmDialog from "@/components/widgets/ConfirmDialog/ConfirmDialog";
import Button from "@/components/ui/Button";

export type ControlPanelProps = {
  eventDateIso: string;
  performances: Performance[];
  selectedId?: string; // externally selected performance id (e.g., from list click)
  onStart: (performanceId: string) => Promise<void> | void;
  onEnd: (performanceId: string) => Promise<void> | void;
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

export default function ControlPanel({ eventDateIso, performances, selectedId, onStart, onEnd }: ControlPanelProps) {
  const [now, setNow] = useState<number>(() => Date.now());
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
  const [confirm, setConfirm] = useState<{ mode: "start" | "end"; open: boolean; loading: boolean }>({ mode: "start", open: false, loading: false });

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

  const countdown = useMemo(() => {
    const startTs = new Date(eventDateIso).getTime();
    const diff = startTs - now;
    if (!Number.isFinite(startTs)) return null;
    if (diff <= 0) return null;
    return formatHMS(Math.floor(diff / 1000));
  }, [eventDateIso, now]);

  const elapsed = useMemo(() => {
    if (!current || current.status !== "In Progress" || !current.startedAt) return null;
    const s = new Date(current.startedAt).getTime();
    if (!Number.isFinite(s)) return null;
    return formatHMS(Math.max(0, Math.floor((now - s) / 1000)));
  }, [current, now]);

  const duration = useMemo(() => {
    if (!current || current.status !== "Evaluated" || !current.startedAt || !current.evaluatedAt) return null;
    const s = new Date(current.startedAt).getTime();
    const e = new Date(current.evaluatedAt).getTime();
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return null;
    return formatHMS(Math.floor((e - s) / 1000));
  }, [current]);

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
      if (confirm.mode === "start") await onStart(current.id);
      else await onEnd(current.id);
      setConfirm({ mode: "start", open: false, loading: false });
    } catch {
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
                <StatusBadge status={current.status} />
              </div>
              <div className={styles.infoRow}>
                {current.status === "Pending" && countdown && (
                  <span className={styles.info}>Time until start: {countdown}</span>
                )}
                {current.status === "In Progress" && elapsed && (
                  <span className={styles.info}>Elapsed: {elapsed}</span>
                )}
                {current.status === "Evaluated" && duration && (
                  <span className={styles.info}>Duration: {duration}</span>
                )}
              </div>
            </div>
            <div className={styles.actions}>
              {current.status === "Pending" && (
                <>
                  <Button variant="ghost" onClick={prev} disabled={index <= 0}>Previous</Button>
                  <Button onClick={() => setConfirm({ mode: "start", open: true, loading: false })}>Start evaluation</Button>
                  <Button variant="ghost" onClick={next} disabled={index >= performances.length - 1}>Next</Button>
                </>
              )}
              {current.status === "In Progress" && (
                <Button variant="danger" onClick={() => setConfirm({ mode: "end", open: true, loading: false })}>Finish evaluation</Button>
              )}
              {current.status === "Evaluated" && (
                <>
                  <Button variant="ghost" onClick={prev} disabled={index <= 0}>Previous</Button>
                  <Button variant="ghost" onClick={next} disabled={index >= performances.length - 1}>Next</Button>
                </>
              )}
            </div>
          </div>
          <ConfirmDialog
            open={confirm.open}
            title={confirm.mode === "start" ? "Start evaluation?" : "Finish evaluation?"}
            description={confirm.mode === "start" ? "Confirm starting evaluation for the current performance." : "Confirm finishing evaluation. Status will change to Evaluated."}
            confirmText={confirm.mode === "start" ? "Start" : "Finish"}
            onConfirm={confirmAction}
            onCancel={() => setConfirm((c) => ({ ...c, open: false }))}
            loading={confirm.loading}
          />
        </>
      )}
    </div>
  );
}
