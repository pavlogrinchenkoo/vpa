"use client";

// Component: LeaderboardSection
// - Handles leaderboard fetching, filters, grouping and table rendering
// - Notifies parent to open a performance on row click

import React, {useEffect, useMemo, useState} from "react";
import styles from "./page.module.scss";
import Select from "@/components/ui/Select/Select";
import Badge from "@/components/ui/Badge";
import { Skeleton } from "@/components/ui/Skeleton/Skeleton";
import { useToast } from "@/components/toast/ToastProvider";
import { formatScore } from "./utils";
import {
  getLeaderboardFull,
  type LeaderboardFullResponse,
  type LeaderboardRow,
  type Block,
  listPerformances,
  type Performance,
  exportEventExcel,
  recomputeEventResults,
} from "@/api/events.request";

export type LeaderboardSectionProps = {
  eventId: string;
  onOpenPerformance: (performanceId: string) => void;
};

export default function LeaderboardSection({ eventId, onOpenPerformance }: LeaderboardSectionProps) {
  const toast = useToast();

  // Meta
  const [lbMeta, setLbMeta] = useState<Pick<LeaderboardFullResponse, "categories" | "sections" | "event" | "updatedAt"> | null>(null);
  const [lbBlocks, setLbBlocks] = useState<Block[]>([]);
  const [lbRowsFull, setLbRowsFull] = useState<LeaderboardFullResponse["rows"] | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState<boolean>(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  // For released badge lookup
  const [perfs, setPerfs] = useState<Performance[] | null>(null);

  // Filters
  const [clsFilter, setClsFilter] = useState<string>("");
  const [search, setSearch] = useState<string>("");
  const [groupByClass, setGroupByClass] = useState<boolean>(false);

  useEffect(() => {
    let canceled = false;
    async function run() {
      if (!eventId) return;
      setLeaderboardLoading(true);
      setLeaderboardError(null);
      try {
        const resp = await getLeaderboardFull(eventId);
        if (canceled) return;
        setLbRowsFull(resp?.rows || []);
        setLbMeta(resp ? { categories: resp.categories, sections: resp.sections, event: resp.event, updatedAt: resp.updatedAt } : null);
        setLbBlocks(resp?.blocks || []);
      } catch (e) {
        setLeaderboardError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!canceled) setLeaderboardLoading(false);
      }
    }
    run();
    return () => { canceled = true; };
  }, [eventId]);

  // Load performances once (for released badge)
  useEffect(() => {
    let canceled = false;
    async function run() {
      try {
        const items = await listPerformances(eventId);
        if (!canceled) setPerfs(items || []);
      } catch {
        // ignore
      }
    }
    run();
    return () => { canceled = true; };
  }, [eventId]);

  const classesAvailable = useMemo(() => {
    const set = new Set<string>();
    (lbRowsFull || []).forEach((r) => { if (r.classification) set.add(r.classification); });
    return Array.from(set.values()).sort();
  }, [lbRowsFull]);

  const filteredRowsFull = useMemo(() => {
    let rows = lbRowsFull || [];
    if (clsFilter) rows = rows.filter((r) => (r.classification || "") === clsFilter);
    if (search) rows = rows.filter((r) => r.performanceName.toLowerCase().includes(search.toLowerCase()));
    return rows;
  }, [lbRowsFull, clsFilter, search]);

  // Ensure consistent order:
  // 1) Blocks sorted by their numeric 'order'
  // 2) Categories ordered by block order, then by category 'orderIndex' within block
  const blocksSorted = useMemo(() => {
    return (lbBlocks || []).slice().sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [lbBlocks]);

  const categoriesSorted = useMemo(() => {
    const all = lbMeta?.categories || [];
    const byBlock: Array<typeof all> = blocksSorted.map((b) =>
      all.filter((c) => c.blockId === b.id).slice().sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0))
    );
    // Append categories without a block at the end, stable order
    const unblocked = all.filter((c) => !c.blockId).slice().sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    return ([] as typeof all).concat(...byBlock, unblocked);
  }, [blocksSorted, lbMeta?.categories]);

  const catGroups = useMemo(() => {
    const catsAll = lbMeta?.categories || [];
    return blocksSorted.map((b) => ({
      block: b,
      cats: catsAll
        .filter((c) => c.blockId === b.id)
        .slice()
        .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0)),
    }));
  }, [blocksSorted, lbMeta?.categories]);

  async function onExportExcel() {
    try {
      const res = await exportEventExcel(eventId);
      if (res?.url) window.open(res.url, "_blank");
      toast.success("Export started");
    } catch {
      toast.error("Export failed");
    }
  }

  async function onRecompute() {
    try {
      toast.info("Recompute started…");
      const r = await recomputeEventResults(eventId);
      toast.success(`Done: performances ${r.recomputed}, leaderboard ${r.leaderboard}`);
      setLeaderboardLoading(true);
      const resp = await getLeaderboardFull(eventId);
      setLbRowsFull(resp?.rows || []);
      setLbMeta(resp ? { categories: resp.categories, sections: resp.sections, event: resp.event, updatedAt: resp.updatedAt } : null);
      setLeaderboardLoading(false);
    } catch {
      toast.error("Recompute failed");
    }
  }

  return (
    <>
      <section className={styles.card}>
        <div className={styles.toolbar}>
          <div className={styles.toolbarRow}>
            <div className={styles.inlineFilters}>
              <Select
                id="clsFilter"
                label="Classification"
                placeholder="All"
                value={clsFilter}
                onChange={setClsFilter}
                options={classesAvailable.map((c) => ({ value: c, label: c }))}
              />
              <div className={styles.field}>
                <label className={styles.label} htmlFor="search">Search</label>
                <input id="search" className={styles.input} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Performance name…" />
              </div>
            </div>
          </div>
          <div className={styles.toolbarRowBetween}>
            <label className={styles.checkboxRow}>
              <input type="checkbox" checked={groupByClass} onChange={(e) => setGroupByClass(e.target.checked)} />
              <span>Group by classification</span>
            </label>
            <div className={styles.actions}>
              <button className={styles.button} onClick={onExportExcel}>Export Excel</button>
              <button className={styles.button} onClick={onRecompute}>Recompute</button>
            </div>
          </div>
        </div>
      </section>

      {leaderboardLoading && (
        <div className={styles.skeletonWrap}>
          <Skeleton.Row height={28} />
          <Skeleton.Row height={28} />
          <Skeleton.Row height={28} />
        </div>
      )}
      {!leaderboardLoading && leaderboardError && <div className={styles.empty}>Error: {leaderboardError}</div>}
      {!leaderboardLoading && !leaderboardError && filteredRowsFull.length === 0 && <div className={styles.empty}>No evaluated performances</div>}

      {!leaderboardLoading && !leaderboardError && filteredRowsFull.length > 0 && (
        <>
          {!groupByClass && (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th colSpan={3}></th>
                  {catGroups.map((g) => (g.cats.length > 0 ? <th key={g.block.id} colSpan={g.cats.length}>{g.block.name}</th> : null))}
                  <th colSpan={(1 + (blocksSorted?.length || 0) + 1)}></th>
                </tr>
                <tr>
                  <th>Place</th>
                  <th>Performance</th>
                  <th>Classification</th>
                  {categoriesSorted.map((cat) => (
                    <th key={cat.categoryId} className={styles.thCat} title={cat.categoryName} style={{ borderBottom: `2px solid ${cat.color}` }}>
                      <div>{cat.categoryName}</div>
                      <span className={styles.thSub}>{cat.judgeDisplayName || "—"} • {cat.weightDisplay || ""}</span>
                    </th>
                  ))}
                  <th>Total</th>
                  {blocksSorted.map((b) => (
                    <th key={`total-${b.id}`}>{b.name}</th>
                  ))}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredRowsFull.map((row) => (
                  <tr key={row.performanceId} onClick={() => onOpenPerformance(row.performanceId)} className={styles.clickable}>
                    <td>{row.placeOverall}</td>
                    <td>{row.performanceName}</td>
                    <td>{row.classification || "—"}</td>
                    {categoriesSorted.map((cat) => (
                      <td key={`${row.performanceId}-${cat.categoryId}`}>
                        {typeof row.scoresByCategory?.[cat.categoryId] === "number" ? formatScore(row.scoresByCategory![cat.categoryId]) : "—"}
                      </td>
                    ))}
                    <td>{formatScore(row.total)}</td>
                    {blocksSorted.map((b) => {
                      const val = typeof row.blocks?.[b.id] === "number" ? (row.blocks![b.id] as number) : null;
                      const place = typeof (row as any).blockPlaces?.[b.id] === "number" ? ((row as any).blockPlaces[b.id] as number) : null;
                      return (
                        <td key={`b-${row.performanceId}-${b.id}`}>
                          {val != null ? formatScore(val) : "—"}
                          {place != null ? <div className={styles.cellSub}>#<span>{place}</span></div> : null}
                        </td>
                      );
                    })}
                    <td>{perfs && perfs.find((p) => p.id === row.performanceId)?.released ? <Badge label="Released" /> : null}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {groupByClass && (
            <div>
              {Array.from(new Set(filteredRowsFull.map((r) => r.classification || "—"))).map((cls) => (
                <div key={cls}>
                  <div className={styles.sectionTitle}>{cls}</div>
                  <table className={styles.table}>
                    <thead>
                      <tr>
                        <th colSpan={2}></th>
                        {catGroups.map((g) => (g.cats.length > 0 ? <th key={g.block.id} colSpan={g.cats.length}>{g.block.name}</th> : null))}
                        <th colSpan={(1 + (blocksSorted?.length || 0) + 1)}></th>
                      </tr>
                      <tr>
                        <th>Place</th>
                        <th>Performance</th>
                        {categoriesSorted.map((cat) => (
                          <th key={cat.categoryId} className={styles.thCat} title={cat.categoryName} style={{ borderBottom: `2px solid ${cat.color}` }}>
                            <div>{cat.categoryName}</div>
                            <span className={styles.thSub}>{cat.judgeDisplayName || "—"} • {cat.weightDisplay || ""}</span>
                          </th>
                        ))}
                        <th>Total</th>
                        {blocksSorted.map((b) => (
                          <th key={`total2-${b.id}`}>{b.name}</th>
                        ))}
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRowsFull.filter((r) => (r.classification || "—") === cls).map((row) => (
                        <tr key={row.performanceId} onClick={() => onOpenPerformance(row.performanceId)} className={styles.clickable}>
                          <td>{row.placeInClass ?? "—"}</td>
                          <td>{row.performanceName}</td>
                          {categoriesSorted.map((cat) => (
                            <td key={`${row.performanceId}-${cat.categoryId}`}>
                              {typeof row.scoresByCategory?.[cat.categoryId] === "number" ? formatScore(row.scoresByCategory![cat.categoryId]) : "—"}
                            </td>
                          ))}
                          <td>{formatScore(row.total)}</td>
                          {blocksSorted.map((b) => {
                            const val = typeof row.blocks?.[b.id] === "number" ? (row.blocks![b.id] as number) : null;
                            const place = typeof (row as any).blockPlaces?.[b.id] === "number" ? ((row as any).blockPlaces[b.id] as number) : null;
                            return (
                              <td key={`b2-${row.performanceId}-${b.id}`}>
                                {val != null ? formatScore(val) : "—"}
                                {place != null ? <div className={styles.cellSub}>#{place}</div> : null}
                              </td>
                            );
                          })}
                          <td>{perfs && perfs.find((p) => p.id === row.performanceId)?.released ? <Badge label="Released" /> : null}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </>
  );
}
