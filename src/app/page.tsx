"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth";
import styles from "./page.module.scss";

export default function HomePage() {
  const router = useRouter();
  const { user, loading } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    const go = async () => {
      if (loading) return;
      if (!user) return; // show login button below

      try {
        const token = await user.getIdTokenResult();
        const role = token.claims?.role as string | undefined;
        const eventId = token.claims?.eventId as string | undefined;

        if (role && eventId) {
          if (role === "host") router.replace(`/event/${eventId}/host`);
          else if (role === "judge") router.replace(`/event/${eventId}/judge/wait`);
          else if (role === "participant") router.replace(`/event/${eventId}/participant`);
        }
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : "Registration failed";
        if (isMounted) setError(message ?? "Failed to read auth claims.");
      }
    };
    go();
    return () => {
      isMounted = false;
    };
  }, [user, loading, router]);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Home</h1>
        <p className={styles.subtitle}>Welcome. Please sign in to continue.</p>
      </header>
      {error && <div className={styles.error}>{error}</div>}
    </div>
  );
}
