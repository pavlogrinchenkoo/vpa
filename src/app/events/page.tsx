"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { listEvents, type EventSummary } from "@/api/events.request";
import { useToast } from "@/components/toast/ToastProvider";
import EventsView from "./EventsView";
import { getMe } from "@/api/users.request";
import { clearAuth } from "@/api/auth.request";

export default function EventsLandingPage() {
  const router = useRouter();
  const toast = useToast();
  const [eventId, setEventId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<EventSummary[]>([]);
  const [isHost, setIsHost] = useState<boolean>(false);

  useEffect(() => {
    // Load events list on mount
    setLoading(true);
    listEvents()
      .then((list) => setItems(list))
      .catch((e) => {
        const msg = (e as Error).message || "Failed to load events";
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, [toast]);

  useEffect(() => {
    // Determine if current user is a host
    getMe()
      .then((me) => setIsHost(me?.role === "host"))
      .catch(() => setIsHost(false));
  }, []);

  const openEvent = () => {
    if (!eventId.trim()) {
      setError("Please enter an event ID.");
      return;
    }
    setError(null);
    router.push(`/event/${encodeURIComponent(eventId.trim())}`);
  };

  const openAdminById = () => {
    if (! eventId.trim()) {
      setError("Please enter an event ID.");
      return;
    }
    setError(null);
    router.push(`/events/${encodeURIComponent(eventId.trim())}/admin/results`);
  };

  const openAdminForItem = (id: string) => {
    router.push(`/events/${encodeURIComponent(id)}/admin/results`);
  };

  const onCreateEvent = () => {
    router.push("/events/create");
  };

  const onLogout = () => {
    try {
      clearAuth();
    } finally {
      router.replace("/login");
    }
  };

  return (
    <EventsView
      eventId={eventId}
      isHost={isHost}
      error={error}
      loading={loading}
      items={items}
      onEventIdChange={setEventId}
      onOpenById={openEvent}
      onOpenItem={(id) => router.push(`/event/${encodeURIComponent(id)}`)}
      onOpenAdminById={openAdminById}
      onOpenAdminResults={openAdminForItem}
      onCreateEvent={isHost ? onCreateEvent : undefined}
      onLogout={onLogout}
    />
  );
}