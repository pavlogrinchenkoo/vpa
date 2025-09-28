"use client";

import React, { useEffect, useState } from "react";
import styles from "./ResultsModal.module.scss";
import { getPerformanceScores } from "@/api/events.request";
import ConfirmDialog from "@/components/widgets/ConfirmDialog/ConfirmDialog";
import { useToast } from "@/components/toast/ToastProvider";
import Button from "@/components/ui/Button";

export type ResultsModalProps = {
  open: boolean;
  eventId: string;
  performanceId: string;
  onClose: () => void;
  onToggleRelease: (next: boolean) => Promise<void> | void;
};

type ScoresData = unknown; // TODO: refine when backend schema is fixed in UI

export default function ResultsModal({ open, eventId, performanceId, onClose, onToggleRelease }: ResultsModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ScoresData | null>(null);
  const [confirm, setConfirm] = useState<{ open: boolean; next: boolean; loading: boolean }>({ open: false, next: true, loading: false });
  const toast = useToast();

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    setError(null);
    getPerformanceScores(eventId, performanceId)
      .then((d) => setData(d))
      .catch((e) => setError(e instanceof Error ? e.message : "Не вдалося завантажити результати"))
      .finally(() => setLoading(false));
  }, [open, eventId, performanceId]);

  if (!open) return null;

  function onBackdrop(e: React.MouseEvent) {
    if (e.target === e.currentTarget) onClose();
  }

  return (
    <div className={styles.backdrop} onMouseDown={onBackdrop}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="results-title">
        <div className={styles.header}>
          <h3 id="results-title" className={styles.title}>Results</h3>
          <Button variant="link" className={styles.close} onClick={onClose} aria-label="Close">✕</Button>
        </div>
        <div className={styles.body}>
          {loading && <div>Loading…</div>}
          {error && <div className={styles.error}>{error}</div>}
          {!loading && !error && (
            <pre className={styles.pre}>{JSON.stringify(data, null, 2)}</pre>
          )}
        </div>
        <div className={styles.footer}>
          <Button onClick={() => setConfirm({ open: true, next: true, loading: false })}>Show results</Button>
          <Button variant="danger" onClick={() => setConfirm({ open: true, next: false, loading: false })}>Hide results</Button>
        </div>
      </div>
      <ConfirmDialog
        open={confirm.open}
        title={confirm.next ? "Show results to participants?" : "Hide results from participants?"}
        description={confirm.next ? "Results will become visible to participants." : "Results will be hidden from participants."}
        confirmText={confirm.next ? "Show" : "Hide"}
        onCancel={() => setConfirm((c) => ({ ...c, open: false }))}
        onConfirm={async () => {
          setConfirm((c) => ({ ...c, loading: true }));
          try {
            await onToggleRelease(confirm.next);
            toast.success(confirm.next ? "Results are now visible" : "Results are now hidden");
            setConfirm({ open: false, next: true, loading: false });
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Operation failed");
            setConfirm((c) => ({ ...c, loading: false }));
          }
        }}
        loading={confirm.loading}
      />
    </div>
  );
}
