import * as React from "react";
import styles from "./page.module.scss";
import Skeleton from "@/components/ui/Skeleton/Skeleton";
import Button from "@/components/ui/Button";

export type EventSummary = {
  id: string;
  title: string;
  date: string; // ISO string
  public: boolean;
};

export type EventsViewProps = {
  eventId: string;
  error: string | null;
  loading: boolean;
  items: EventSummary[];
  onEventIdChange: (v: string) => void;
  onOpenById: () => void;
  onOpenItem: (id: string) => void;
  isHost?: boolean;
  onOpenAdminById?: () => void;
  onOpenAdminResults?: (id: string) => void;
  onCreateEvent?: () => void;
  onLogout?: () => void;
};

export default function EventsView(props: EventsViewProps) {
  const {eventId, error, loading, items, onEventIdChange, onOpenById, onOpenItem, isHost, onOpenAdminById, onOpenAdminResults, onCreateEvent, onLogout} = props;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <h1 className={styles.title}>Events</h1>
          <p className={styles.subtitle}>Events list and host actions.</p>
        </div>
        {onLogout && (
          <Button variant="ghost" onClick={onLogout}>Logout</Button>
        )}
      </header>

      {error && <div className={styles.error} role="alert" aria-live="assertive">{error}</div>}

      <div className={styles.field}>
        <label className={styles.label} htmlFor="eventId">Open by event ID</label>
        <input
          id="eventId"
          className={styles.input}
          value={eventId}
          onChange={(e) => onEventIdChange(e.currentTarget.value)}
          placeholder="e.g., 2025-finals"
        />
      </div>

      <div className={styles.actions}>
        <Button onClick={onOpenById}>Open</Button>
        {isHost && onCreateEvent && (
          <Button onClick={onCreateEvent}>Create Event</Button>
        )}
        {isHost && (
          <Button variant="ghost" onClick={onOpenAdminById}>Open Admin Results</Button>
        )}
      </div>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Available events</h2>
        <div className={styles.list}>
          {loading ? (
            <>
              <Skeleton.Row height={56} />
              <Skeleton.Row height={56} />
              <Skeleton.Row height={56} />
            </>
          ) : items.length === 0 ? (
            <div className={styles.placeholderText}>No events</div>
          ) : (
            items.map((it) => (
              <div key={it.id} className={styles.listItem}>
                <div>
                  <div className={styles.itemTitle}>{it.title}</div>
                  <div className={styles.itemMeta}>{new Date(it.date).toLocaleString()}</div>
                </div>
                <div>
                  <Button variant="ghost" onClick={() => onOpenItem(it.id)}>Open</Button>
                  {isHost && onOpenAdminResults && (
                    <Button variant="ghost" onClick={() => onOpenAdminResults(it.id)}>Admin Results</Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
