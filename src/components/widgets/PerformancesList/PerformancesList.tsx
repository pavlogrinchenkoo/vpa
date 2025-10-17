import React, { useState } from "react";
import styles from "./PerformancesList.module.scss";
import type { Performance } from "@/api/events.request";
import Badge from "@/components/ui/Badge";
import ConfirmDialog from "@/components/widgets/ConfirmDialog/ConfirmDialog";
import Button from "@/components/ui/Button";

type Props = {
  items: Performance[];
  currentId?: string;
  onSelect?: (id: string) => void;
  onOpenResults?: (id: string) => void;
  onToggleRelease?: (id: string, next: boolean) => void;
  onOpenParticipant?: () => void; // open group code entry for participants
};

export default function PerformancesList({ items, currentId, onSelect, onOpenResults, onToggleRelease, onOpenParticipant }: Props) {
  const [confirm, setConfirm] = useState<{ open: boolean; id: string | null; next: boolean; loading: boolean }>({ open: false, id: null, next: true, loading: false });
  if (!items.length) return <div className={styles.empty}>No performances</div>;
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Name</th>
            <th>Status</th>
            <th>Video start (s)</th>
            <th>Video</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {items.map((p) => {
            const isCurrent = currentId === p.id;
            return (
              <tr key={p.id} className={isCurrent ? styles.current : undefined} onClick={() => onSelect?.(p.id)}>
                <td>{p.name}</td>
                <td><Badge label={p.status} /></td>
                <td>{p.videoStartTs ?? "—"}</td>
                <td>
                  {p.videoUrl ? (
                    <a href={p.videoUrl} target="_blank" rel="noreferrer" className={styles.link}>Open</a>
                  ) : (
                    <span className={styles.muted}>—</span>
                  )}
                </td>
                <td className={styles.actions} onClick={(e) => e.stopPropagation()}>
                  {p.status === "Evaluated" && (
                    <>
                      <Button variant="ghost" onClick={() => onOpenResults?.(p.id)}>Results</Button>
                      {/* Open participant access page to enter group code */}
                      <Button variant="ghost" onClick={() => onOpenParticipant?.()}>Ввести код</Button>
                      {p.released ? (
                        <Button variant="ghost" onClick={() => setConfirm({ open: true, id: p.id, next: false, loading: false })}>Hide results</Button>
                      ) : (
                        <Button variant="ghost" onClick={() => setConfirm({ open: true, id: p.id, next: true, loading: false })}>Show results</Button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ConfirmDialog
        open={confirm.open}
        title={confirm.next ? "Show results to participants?" : "Hide results from participants?"}
        description={confirm.next ? "Results will become visible to participants." : "Results will be hidden from participants."}
        confirmText={confirm.next ? "Show" : "Hide"}
        onCancel={() => setConfirm((c) => ({ ...c, open: false }))}
        onConfirm={async () => {
          if (!confirm.id) return;
          setConfirm((c) => ({ ...c, loading: true }));
          try {
            await onToggleRelease?.(confirm.id, confirm.next);
            setConfirm({ open: false, id: null, next: true, loading: false });
          } catch {
            setConfirm((c) => ({ ...c, loading: false }));
          }
        }}
        loading={confirm.loading}
      />
    </div>
  );
}
