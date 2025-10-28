import * as React from "react";
import styles from "./page.module.scss";
import type { Category, Performance } from "@/api/events.request";
import type { UseEventStreamState } from "@/hooks/useEventStream";
import ControlPanel from "@/components/widgets/ControlPanel/ControlPanel";
import CategoriesList from "@/components/widgets/CategoriesList/CategoriesList";
import ResultsModal from "@/components/widgets/ResultsModal/ResultsModal";
import Loader from "@/components/widgets/Loader/Loader";
import Button from "@/components/ui/Button";
import Badge from "@/components/ui/Badge";
import ScoreTimeline
  from "@/components/widgets/ScoreTimeline/ScoreTimeline";
import ColorDot from "@/components/ui/ColorDot/ColorDot";
import { requestSseToken } from "@/api/events.request";
import { API_BASE } from "@/lib/config";
import { comparePerformancesByScheduledAt } from "@/lib/scheduledAt";

export type HostAdminViewProps = {
{{ ... }}
                  {/* Judge statuses under the chart (color-coded by category color) */}
                  <div className={styles.judgeStatuses}>
                    {Array.from(seriesMap.values()).map((s) => {
                      const st = statuses.get(s.categoryId) || {};
                      return (
                        <div key={s.categoryId} className={styles.judgeStatusItem}>
                          <ColorDot color={s.color} className={styles.judgeDot} />
                          <span className={styles.judgeLabel}>{s.label}</span>
                          <Badge label={st.online ? "Online" : "Offline"} size="sm" />
                          <Badge label={st.evaluating ? "Evaluating" : "Idle"} size="sm" />
                          <Badge label={st.micEnabled ? "Mic on" : "Mic off"} size="sm" />
                        </div>
                      );
                    })}
{{ ... }}
                </div>
              )}
              <ControlPanel
                eventDateIso={event.dateIso || ""}
                performances={sortedPerformances}
                selectedId={selectedPerfId}
                onStart={(perfId, opts) => onStartPerformance(perfId, opts)}
                onEnd={onEndPerformance}
                onEndEvaluation={onEndEvaluation}
              />
            </div>
          </section>

          {/* 2. Performances (moved before Categories) */}
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Performances</h2>
              <p className={styles.sectionNote}>Manage results after evaluation</p>
            </div>
            <div className={styles.sectionBody}>
              <PerformancesList
                items={sortedPerformances}
                currentId={selectedPerfId}
                onSelect={onSelectPerformance}
                onOpenResults={onOpenResults}
                onToggleRelease={onToggleRelease}
                onOpenParticipant={() => {
                  // Open participant code entry page for this event
                  window.location.href = `/event/${encodeURIComponent(eventId)}/participant`;
                }}
              />
            </div>
          </section>

          {/* 3. Categories */}
          <section className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Categories</h2>
              <p className={styles.sectionNote}>List of categories and assigned judges</p>
            </div>
            <div className={styles.sectionBody}>
              <CategoriesList items={categories} />
            </div>
          </section>

          {/* Results modal */}
          {resultsPerfId && (
            <ResultsModal
              open={!!resultsPerfId}
              eventId={eventId}
              performanceId={resultsPerfId}
              onClose={onCloseResults}
              onToggleRelease={(next) => onToggleRelease(resultsPerfId, next)}
            />
          )}
        </>
      )}
    </div>
  );
}
