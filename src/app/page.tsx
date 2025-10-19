"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import styles from "./page.module.scss";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/events");
  }, [router]);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Redirecting…</h1>
        <p className={styles.subtitle}>Taking you to Events.</p>
      </header>
    </div>
  );
}
