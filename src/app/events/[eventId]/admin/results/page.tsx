"use client";

import React, { useState } from "react";
import styles from "./page.module.scss";
import { useParams, useSearchParams } from "next/navigation";
import Protected from "@/components/Protected";
import PerformanceSection from "./PerformanceSection";
import LeaderboardSection from "./LeaderboardSection";

export default function AdminResultsPage() {
  const params = useParams<{ eventId: string }>();
  const eventId = params?.eventId as string;
  const searchParams = useSearchParams();
  const qPerfId = (searchParams?.get("performanceId") || "").trim();

  const [tab, setTab] = useState<"screen2" | "screen3">("screen2");
  const [selectedPerfId, setSelectedPerfId] = useState<string | null>(qPerfId || null);

  return (
    <Protected requiredRole="host" eventId={eventId}>
      <div className={styles.container}>
        <div className={styles.tabs}>
          <button className={`${styles.tabButton}${tab === "screen2" ? " active" : ""}`} onClick={() => setTab("screen2")}>
            Performance
          </button>
          <button className={`${styles.tabButton}${tab === "screen3" ? " active" : ""}`} onClick={() => setTab("screen3")}>
            Leaderboard
          </button>
        </div>

        {tab === "screen2" && (
          <PerformanceSection
            eventId={eventId}
            selectedPerfId={selectedPerfId}
            setSelectedPerfId={setSelectedPerfId}
          />
        )}

        {tab === "screen3" && (
          <LeaderboardSection
            eventId={eventId}
            onOpenPerformance={(performanceId) => {
              setSelectedPerfId(performanceId);
              setTab("screen2");
            }}
          />
        )}
      </div>
    </Protected>
  );
}
