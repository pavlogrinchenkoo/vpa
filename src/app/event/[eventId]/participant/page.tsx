"use client";

import { useParams } from "next/navigation";
import Protected from "@/components/Protected";
import styles from "./page.module.scss";

export default function ParticipantPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";

  return (
    <Protected requiredRole="participant" eventId={eventId}>
      <div className={styles.page}>
        <header className={styles.header}>
          <h1 className={styles.title}>Participant</h1>
          <p className={styles.subtitle}>Your results will appear after release.</p>
        </header>
      </div>
    </Protected>
  );
}
