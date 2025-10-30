"use client";

// Component: PerformanceSection
// - Handles performance selection, result table, and realtime graph
// - Keeps its own data fetching and state

import React, {useEffect, useMemo, useState} from "react";
import styles from "./page.module.scss";
import Select from "@/components/ui/Select/Select";
import Badge from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton/Skeleton";
import ScoreTimeline from "@/components/widgets/ScoreTimeline/ScoreTimeline";
import { useToast } from "@/components/toast/ToastProvider";
import {
  listPerformances,
  type Performance,
  getPerformanceResult,
  type PerformanceResultDoc,
  getPerformanceSamples,
  exportEventExcel,
  listBlocks,
  type Block,
} from "@/api/events.request";
import { formatPercent, formatScore } from "./utils";

export type PerformanceSectionProps = {
  eventId: string;
  selectedPerfId: string | null;
  setSelectedPerfId: (id: string | null) => void;
};

export default function PerformanceSection({ eventId, selectedPerfId, setSelectedPerfId }: PerformanceSectionProps) {
  const toast = useToast();

  // Performances
  const [perfs, setPerfs] = useState<Performance[] | null>(null);
  const [perfsLoading, setPerfsLoading] = useState<boolean>(false);
  const [perfsError, setPerfsError] = useState<string | null>(null);

  // Blocks (for per-block totals in result footer)
  const [blocks, setBlocks] = useState<Block[]>([]);

  // Result
  const [result, setResult] = useState<PerformanceResultDoc | null>(null);
  const [resultLoading, setResultLoading] = useState<boolean>(false);
  const [_resultError, setResultError] = useState<string | null>(null);

  // Graph state
  const [showGraph, setShowGraph] = useState<boolean>(true);
  // Multi-series (per source label/color/category), absolute time along X
  const [graphSeries, setGraphSeries] = useState<Array<{ categoryId: string; label: string; color: string; points: { t: number; v: number }[]; visible?: boolean }>>([]);
  // Legend visibility map by categoryId (default: all ON)
  const [legendVis, setLegendVis] = useState<Record<string, boolean>>({});
  const xMax = useMemo(() => {
    let m = 0;
    for (const s of graphSeries) {
      for (const p of s.points || []) m = Math.max(m, p.t);
    }
    return m;
  }, [graphSeries]);

  // Load performances
  useEffect(() => {
    let canceled = false;
    async function run() {
      if (!eventId) return;
      setPerfsLoading(true);
      setPerfsError(null);
      try {
        const items = await listPerformances(eventId);
        if (canceled) return;
        setPerfs(items || []);
        const evaluated = (items || []).find((p) => p.status === "Evaluated");
        const fallback = evaluated?.id || items?.[0]?.id || null;
        if (selectedPerfId == null) setSelectedPerfId(fallback);
      } catch (e) {
        setPerfsError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!canceled) setPerfsLoading(false);
      }
    }
    run();
    return () => { canceled = true; };
  }, [eventId, selectedPerfId, setSelectedPerfId]);

  // Load blocks once
  useEffect(() => {
    let canceled = false;
    async function run() {
      if (!eventId) return;
      try {
        const b = await listBlocks(eventId);
        if (!canceled) setBlocks(b || []);
      } catch {
        // ignore
      }
    }
    run();
    return () => { canceled = true; };
  }, [eventId]);

  // Load result when selection changes
  useEffect(() => {
    let canceled = false;
    async function run() {
      if (!eventId || !selectedPerfId) { setResult(null); return; }
      setResultLoading(true);
      setResultError(null);
      try {
        const doc = await getPerformanceResult(eventId, selectedPerfId);
        if (canceled) return;
        setResult(doc);
      } catch (e) {
        setResult(null);
        const msg = e instanceof Error ? e.message : String(e);
        setResultError(msg || "Failed to load result");
      } finally {
        if (!canceled) setResultLoading(false);
      }
    }
    run();
    return () => { canceled = true; };
  }, [eventId, selectedPerfId]);

  // Poll samples when graph is enabled
  useEffect(() => {
    let alive = true;
    let timer: number | null = null;
    async function fetchOnce() {
      if (!eventId || !selectedPerfId || !showGraph) return;
      try {
        const resp = await getPerformanceSamples(eventId, selectedPerfId);
        if (!alive) return;
        const incoming = (resp?.series || []).map((s) => ({ categoryId: s.categoryId, label: s.label, color: s.color, points: s.points || [] }));
        // Ensure every judge/category from the result is represented even if no samples (empty points)
        const rows = (result?.categories || []);
        const have = new Set(incoming.map((s) => s.categoryId));
        const filled = incoming.slice();
        for (const r of rows) {
          if (!have.has(r.categoryId)) {
            const lab = r.judgeDisplayName || r.judgeName || r.categoryName || r.judgeId || r.categoryId;
            filled.push({ categoryId: r.categoryId, label: lab, color: r.color, points: [] });
          }
        }
        // Merge visibility: keep existing state, default new categories to true
        const mergedVis: Record<string, boolean> = { ...legendVis };
        for (const s of filled) if (!(s.categoryId in mergedVis)) mergedVis[s.categoryId] = true;
        const withVis = filled.map((s) => ({ ...s, visible: mergedVis[s.categoryId] !== false }));
        setLegendVis(mergedVis);
        setGraphSeries(withVis);
      } catch {
        // ignore
      }
    }
    function schedule() {
      timer = window.setTimeout(async () => {
        await fetchOnce();
        if (alive) schedule();
      }, 1000);
    }
    if (showGraph && selectedPerfId) {
      fetchOnce();
      schedule();
    }
    return () => {
      alive = false;
      if (timer) window.clearTimeout(timer);
    };
  }, [eventId, selectedPerfId, showGraph, legendVis]);

  const perfMap = useMemo(() => {
    const m = new Map<string, Performance>();
    (perfs || []).forEach((p) => m.set(p.id, p));
    return m;
  }, [perfs]);
  const selectedPerf = selectedPerfId ? perfMap.get(selectedPerfId) : null;

  const rowsData = result?.categories || [];
  const totalBackend = typeof result?.total === "number" ? result!.total : null;
  const totalClient = useMemo(() => {
    const list = result?.categories || [];
    if (!list.length) return null;
    const byCat = new Map<string, { sum: number; count: number; weight: number }>();
    for (const r of list) {
      const agg = byCat.get(r.categoryId) || { sum: 0, count: 0, weight: r.weight };
      byCat.set(r.categoryId, { sum: agg.sum + r.score, count: agg.count + 1, weight: r.weight });
    }
    let t = 0;
    for (const v of byCat.values()) {
      if (v.count > 0) t += (v.sum / v.count) * v.weight;
    }
    return Math.round(t * 100) / 100;
  }, [result?.categories]);

  async function onExportExcel() {
    try {
      const res = await exportEventExcel(eventId);
      if (res?.url) window.open(res.url, "_blank");
      toast.success("Export started");
    } catch {
      toast.error("Export failed");
    }
  }

  return (
    <>
      <section className={styles.card}>
        <div className={styles.toolbar}>
        <div className={styles.toolbarRow}>
          <div className={styles.inlineFilters}>
            <Select
              id="perfSelect"
              label="Performance"
              placeholder="Select performance…"
              value={selectedPerfId || ""}
              onChange={(v) => setSelectedPerfId(v || null)}
              options={(perfs || []).map((p) => ({ value: p.id, label: p.name }))}
              disabled={perfsLoading || !perfs?.length}
            />
            <div className={styles.badges}>
              {selectedPerf ? (
                <Badge label={selectedPerf.status === "Evaluated" ? "Evaluated" : selectedPerf.status === "In Progress" ? "In Progress" : "Not evaluated"} />
              ) : null}
              {selectedPerf?.released ? <Badge label="Released" /> : null}
            </div>
          </div>
        </div>
        <div className={styles.toolbarRowBetween}>
          <span />
          <div className={styles.actions}>
            <button className={styles.button} onClick={onExportExcel}>Export Excel</button>
          </div>
        </div>
        </div>
      </section>

      {perfsLoading && (
        <div className={styles.skeletonWrap}>
          <Skeleton.Row height={40} />
        </div>
      )}
      {!perfsLoading && perfsError && (
        <div className={styles.empty}>Error: {perfsError}</div>
      )}
      {!perfsLoading && !perfsError && perfs && perfs.length === 0 && (
        <div className={styles.empty}>No performances</div>
      )}

      {resultLoading && (
        <div className={styles.skeletonWrap}>
          <Skeleton.Row height={28} />
          <Skeleton.Row height={28} />
          <Skeleton.Row height={28} />
        </div>
      )}
      {!resultLoading && selectedPerf && selectedPerf.status !== "Evaluated" && (
        <div className={styles.empty}>Evaluation is not finished</div>
      )}
      {!resultLoading && selectedPerf && selectedPerf.status === "Evaluated" && !result && (
        <div className={styles.empty}>Results are not computed yet</div>
      )}
      {!resultLoading && result && (
        <table className={styles.table}>
          <thead>
            <tr>
              <th>Category</th>
              <th>Judge</th>
              <th>Weight</th>
              <th>Score</th>
              <th>Weighted</th>
            </tr>
          </thead>
          <tbody>
            {rowsData.map((r, idx) => (
              <tr key={`${r.categoryId}-${r.judgeId}-${idx}`}>
                <td>
                  <span className={styles.colorDot} style={{ background: r.color }} />
                  {r.categoryName}
                </td>
                <td>{r.judgeDisplayName || r.judgeName || r.judgeId || "—"}</td>
                <td>{r.weightDisplay || formatPercent(r.weight)}</td>
                <td>{formatScore(r.score)}</td>
                <td>{formatScore(r.score * r.weight)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={4} style={{ textAlign: "right" }}>Total</th>
              <th>{formatScore(totalBackend ?? totalClient)}</th>
            </tr>
            {(blocks || []).map((b) => {
              const val = result?.blocks?.[b.id];
              return typeof val === "number" ? (
                <tr key={`resb-${b.id}`}>
                  <th colSpan={4} style={{ textAlign: "right" }}>{b.name}</th>
                  <th>{formatScore(val)}</th>
                </tr>
              ) : null;
            })}
          </tfoot>
        </table>
      )}
      
      {selectedPerf && (
        <div className={styles.graphWrap}>
          <label className={styles.switch}>
            <input type="checkbox" checked={showGraph} onChange={(e) => setShowGraph(e.target.checked)} />
            <span>Show graph</span>
          </label>
          {showGraph && (
            <div className={styles.chartBox}>
              {/* Legend toggles (default all ON) */}
              {graphSeries.length > 0 && (
                <div className={styles.badges} style={{ marginBottom: 8 }}>
                  {graphSeries.map((s) => (
                    <button
                      key={s.categoryId}
                      className={styles.button}
                      onClick={() => setLegendVis((m) => ({ ...m, [s.categoryId]: !(m[s.categoryId] !== false) }))}
                      type="button"
                      title={legendVis[s.categoryId] === false ? `Show ${s.label}` : `Hide ${s.label}`}
                      style={{
                        opacity: legendVis[s.categoryId] === false ? 0.5 : 1,
                        display: 'inline-flex', alignItems: 'center', gap: 8,
                      }}
                    >
                      <span className={styles.colorDot} style={{ background: s.color }} />
                      <span>{s.label}</span>
                    </button>
                  ))}
                </div>
              )}
              <ScoreTimeline
                title="All judge samples"
                series={graphSeries.map((s) => ({ label: s.label, color: s.color, points: s.points, visible: legendVis[s.categoryId] !== false }))}
                xMode="absolute"
                xMax={xMax}
                hideCursorLine
                hideHeadTime
                smoothing={0.35}
                hideLegend={true}
              />
            </div>
          )}
        </div>
      )}
    </>
  );
}
