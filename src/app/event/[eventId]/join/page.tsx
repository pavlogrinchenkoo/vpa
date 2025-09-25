"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { useAuth, refreshClaims } from "@/lib/auth";
import { useToast } from "@/components/toast/ToastProvider";
import styles from "./page.module.scss";

type Role = "host" | "judge" | "participant";

export default function JoinEventPage() {
  const router = useRouter();
  const params = useParams<{ eventId: string }>();
  const eventId = (params?.eventId as string) || "";
  const { user, loading } = useAuth();
  const toast = useToast();

  const [role, setRole] = useState<Role>("participant");
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [user, loading, router]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSubmitting(true);
    setError(null);

    try {
      const idToken = await user.getIdToken();
      const projectId = process.env.NEXT_PUBLIC_FB_PROJECT_ID || "";
      const defaultBase = `https://us-central1-${projectId}.cloudfunctions.net`;
      const base = process.env.NEXT_PUBLIC_FUNCTIONS_BASE_URL || defaultBase;
      const endpoint = `${base}/verifyAccessCodeRest`;
      const resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ eventId, role, code, uid: user.uid }),
      });

      if (!resp.ok) {
        const data = await resp.json().catch(() => ({}));
        throw new Error(data?.error || `Request failed (${resp.status})`);
      }

      await refreshClaims();

      if (role === "host") router.replace(`/event/${eventId}/host`);
      else if (role === "judge") router.replace(`/event/${eventId}/judge/wait`);
      else router.replace(`/event/${eventId}/participant`);
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Failed to verify access code. Please check and try again.";
      setError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Join event</h1>
        <p className={styles.subtitle}>Event ID: {eventId}</p>
      </header>

      {error && <div className={styles.error}>{error}</div>}

      <form onSubmit={onSubmit} className={styles.form}>
        <fieldset className={styles.fieldset}>
          <legend className={styles.label}>Select your role</legend>
          <div className={styles.radioGroup}>
            <label className={styles.radioItem}>
              <input type="radio" name="role" value="participant" checked={role === "participant"} onChange={() => setRole("participant")} />
              <span>Participant / Director</span>
            </label>
            <label className={styles.radioItem}>
              <input type="radio" name="role" value="judge" checked={role === "judge"} onChange={() => setRole("judge")} />
              <span>Judge</span>
            </label>
            <label className={styles.radioItem}>
              <input type="radio" name="role" value="host" checked={role === "host"} onChange={() => setRole("host")} />
              <span>Host</span>
            </label>
          </div>
        </fieldset>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="accessCode">Access code</label>
          <input id="accessCode" className={styles.input} value={code} onChange={(e) => setCode(e.currentTarget.value)} placeholder="Enter your code" required />
        </div>

        <div className={styles.actions}>
          <button type="submit" className={`${styles.btn} ${styles.btnPrimary}`} disabled={!user || submitting}>
            {submitting ? "Verifying…" : "Continue"}
          </button>
        </div>
      </form>
    </div>
  );
}
