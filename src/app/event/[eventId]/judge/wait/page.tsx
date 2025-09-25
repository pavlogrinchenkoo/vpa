"use client";

import { useParams } from "next/navigation";
import Protected from "@/components/Protected";
import styles from "./page.module.scss";

export default function JudgeWaitPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";

  return (
    <Protected requiredRole="judge" eventId={eventId}>
      <div className={styles.page}>
        <header className={styles.header}>
          <h1 className={styles.title}>Judging queue</h1>
          <p className={styles.subtitle}>List of performances with statuses (read-only).</p>
        </header>
        <div className={styles.placeholderBox}>Placeholder: the list will appear here.</div>
      </div>
    </Protected>
  );
}
