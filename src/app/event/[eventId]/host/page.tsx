"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Protected from "@/components/Protected";
import styles from "./page.module.scss";
import { getEvent, type EventDetails } from "@/api/events.request";
import { useToast } from "@/components/toast/ToastProvider";

export default function HostAdminPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [event, setEvent] = useState<EventDetails | null>(null);

  useEffect(() => {
    if (!eventId) return;
    setLoading(true);
    getEvent(eventId)
      .then((d) => setEvent(d))
      .catch((e) => {
        const msg = (e as Error).message || "Failed to load event";
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, [eventId, toast]);

  return (
    <Protected requiredRole="host" eventId={eventId}>
      <div className={styles.page}>
        <header className={styles.header}>
          <h1 className={styles.title}>Host dashboard</h1>
          <p className={styles.subtitle}>Manage the event and related resources.</p>
        </header>

        {loading && <div>Loading…</div>}
        {error && <div className={styles.placeholderBox}>{error}</div>}

        {event && (
          <div className={styles.placeholderBox}>
            <div><strong>Title:</strong> {event.title}</div>
            <div><strong>Date:</strong> {new Date(event.date).toLocaleString()}</div>
            <div><strong>Public:</strong> {event.public ? "yes" : "no"}</div>
            <div><strong>Categories:</strong> {event.categories?.length ?? 0}</div>
            <div><strong>Performances:</strong> {event.performances?.length ?? 0}</div>
          </div>
        )}
      </div>
    </Protected>
  );
}
