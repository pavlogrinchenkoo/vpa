import admin from "firebase-admin";
import {AppError} from "../utils/errors.js";
import {normalizeWeight, serverTimestamp, samplesJudgeCol} from "../utils/firestore.js";
import {CategoryModel} from "../models/categories.js";
import {ResultsModel} from "../models/results.model.js";
import {LeaderboardModel} from "../models/leaderboard.model.js";
import {PerformanceModel} from "../models/performances.js";
import {EventModel} from "../models/events.js";
import {UserModel} from "../models/users.js";
import {ScoreModel} from "../models/scores.js";
import type {PerformanceResultDoc, ResultCategoryEntry, LeaderboardDoc} from "../types/results.js";

const round2 = (n: number) => Math.round(n * 100) / 100;

export class ResultsService {
  private catModel = new CategoryModel();
  private perfModel = new PerformanceModel();
  private eventModel = new EventModel();
  private userModel = new UserModel();
  private resultsModel = new ResultsModel();
  private leaderboardModel = new LeaderboardModel();
  private scoreModel = new ScoreModel();

  // Compute materialized results for a single performance
  async computePerformanceResults(eventId: string, performanceId: string): Promise<({id: string} & PerformanceResultDoc)> {
    try {
      const t0 = Date.now();
      console.info("[ResultsService] computePerformanceResults start", {eventId, performanceId});
      const [categoriesRaw, eventDoc, perfDoc] = await Promise.all([
        this.catModel.list(eventId),
        this.eventModel.get(eventId),
        this.perfModel.get(eventId, performanceId),
      ]);

      // Normalize weights; if sum != 1, renormalize across all active categories
      const categories = categoriesRaw.map((c) => ({
        id: c.id!,
        name: c.name,
        color: c.color,
        weight: normalizeWeight(c.weight),
        judgeId: c.judgeId, // may be null
        blockId: (c as unknown as { blockId?: string }).blockId,
      }));
      let sumW = categories.reduce((acc, c) => acc + (c.weight || 0), 0);
      if (sumW <= 0) {
        sumW = 1; // avoid division by zero; all weights become 0
      }
      const catsWeighted = categories.map((c) => ({...c, weight: c.weight / sumW}));

      // Build per-category aggregation using judge-chosen items when present; otherwise fallback to samples
      type Pt = { t: number; v: number };
      const perCatSamplesAgg = new Map<string, {sum: number; count: number}>();
      const judgeUids = new Set<string>();
      // Resolve startedAtMs to map absolute sample timestamps to seconds
      const startedAtMs = (perfDoc && (perfDoc as any).startedAt && typeof (perfDoc as any).startedAt.toMillis === "function")
        ? Number((perfDoc as any).startedAt.toMillis())
        : null;
      for (const cat of catsWeighted) {
        const judgeUid = (cat as { judgeId?: string | null }).judgeId || null;
        if (!judgeUid) continue;
        judgeUids.add(judgeUid);
        if (!startedAtMs) continue; // if not started, no samples
        const chunksSnap = await samplesJudgeCol(eventId, performanceId, judgeUid).get();
        const all: Pt[] = [];
        chunksSnap.docs.forEach((d) => {
          const data = d.data() as { samples?: Pt[] };
          if (Array.isArray(data?.samples)) {
            for (const s of data.samples) if (s && Number.isFinite(s.t) && Number.isFinite(s.v)) all.push({ t: s.t, v: s.v });
          }
        });
        if (all.length === 0) continue;
        all.sort((a, b) => a.t - b.t);
        // Reduce to per-second values (latest per second)
        const bySec = new Map<number, { v: number; ts: number }>();
        for (const s of all) {
          const sec = Math.floor((s.t - startedAtMs) / 1000);
          if (sec < 0) continue;
          const prev = bySec.get(sec);
          if (!prev || s.t >= prev.ts) bySec.set(sec, { v: s.v, ts: s.t });
        }
        const vals = Array.from(bySec.values()).map((x) => x.v);
        if (vals.length === 0) continue;
        const avg = vals.reduce((acc, v) => acc + Math.max(0, Math.min(100, v)), 0) / vals.length;
        const agg = perCatSamplesAgg.get(cat.id) || { sum: 0, count: 0 };
        perCatSamplesAgg.set(cat.id, { sum: agg.sum + avg, count: agg.count + 1 });
      }

      // Optional judgeName enrichment (best-effort)
      const judgeNames = new Map<string, string>();
      if (judgeUids.size > 0) {
        await Promise.all(
          Array.from(judgeUids).map(async (uid) => {
            const u = await this.userModel.getUserByUid(uid);
            if (u?.name) judgeNames.set(uid, u.name);
          })
        );
      }

      // Load persisted judge-chosen numeric items (final scores)
      const allScores = await this.scoreModel.listAll(eventId, performanceId);
      const perCatChosen = new Map<string, { sum: number; count: number }>();
      for (const s of allScores) {
        if (!Array.isArray(s.items)) continue;
        for (const it of s.items) {
          const cur = perCatChosen.get(it.categoryId) || { sum: 0, count: 0 };
          const clamped = Math.max(0, Math.min(100, it.score));
          perCatChosen.set(it.categoryId, { sum: cur.sum + clamped, count: cur.count + 1 });
        }
      }

      // Build categories entries per judge-category for materialized doc
      const resultEntries: ResultCategoryEntry[] = [];
      for (const cat of catsWeighted) {
        const judgeUid = (cat as { judgeId?: string | null }).judgeId || null;
        if (!judgeUid) continue;
        // Prefer judge-chosen items; fallback to samples average
        const chosen = perCatChosen.get(cat.id);
        const fromItems = (chosen && chosen.count > 0) ? (chosen.sum / chosen.count) : null;
        const agg = perCatSamplesAgg.get(cat.id);
        const fromSamples = (agg && agg.count > 0) ? (agg.sum / agg.count) : null;
        const finalScore = (fromItems !== null ? fromItems : (fromSamples !== null ? fromSamples : null));
        if (finalScore === null) continue; // no data for this category
        resultEntries.push({
          categoryId: cat.id,
          categoryName: cat.name,
          color: cat.color,
          weight: cat.weight,
          weightDisplay: `${Math.round((cat.weight || 0) * 100)}%`,
          judgeId: judgeUid,
          judgeName: judgeNames.get(judgeUid) ?? null,
          judgeDisplayName: judgeNames.get(judgeUid) ?? null,
          score: round2(Math.max(0, Math.min(100, finalScore))),
        });
      }

      // Compute overall weighted total from the same final per-category scores
      let total = 0;
      for (const cat of catsWeighted) {
        const chosen = perCatChosen.get(cat.id);
        const fromItems = (chosen && chosen.count > 0) ? (chosen.sum / chosen.count) : null;
        const agg = perCatSamplesAgg.get(cat.id);
        const fromSamples = (agg && agg.count > 0) ? (agg.sum / agg.count) : null;
        const finalScore = (fromItems !== null ? fromItems : (fromSamples !== null ? fromSamples : null));
        if (finalScore === null) continue;
        total += finalScore * cat.weight;
      }
      total = round2(total);

      // Blocks computation based on Blocks model
      let blocks: PerformanceResultDoc["blocks"] | undefined;
      const settings = (eventDoc as unknown as {settings?: {blocksEnabled?: boolean; tieBreakBlockId?: string | null}})
        ?.settings as {blocksEnabled?: boolean; tieBreakBlockId?: string | null} | undefined;
      const blocksEnabled = settings?.blocksEnabled !== false; // default enabled
      if (blocksEnabled) {
        const totals: Record<string, number> = {};
        for (const c of catsWeighted) {
          const blkId = (c as unknown as {blockId?: string}).blockId;
          if (!blkId) continue;
          const chosen = perCatChosen.get(c.id);
          const fromItems = (chosen && chosen.count > 0) ? (chosen.sum / chosen.count) : null;
          const agg = perCatSamplesAgg.get(c.id);
          const fromSamples = (agg && agg.count > 0) ? (agg.sum / agg.count) : null;
          const finalScore = (fromItems !== null ? fromItems : (fromSamples !== null ? fromSamples : null));
          if (finalScore === null) continue;
          const contrib = finalScore * c.weight;
          totals[blkId] = (totals[blkId] || 0) + contrib;
        }
        const rounded: Record<string, number> = {};
        for (const [k, v] of Object.entries(totals)) {
          const r = round2(v);
          if (r > 0) rounded[k] = r;
        }
        if (Object.keys(rounded).length > 0) blocks = rounded;
      }

      const payload: Omit<PerformanceResultDoc, "computedAt"> & {computedAt: admin.firestore.Timestamp} = {
        performanceId,
        performanceName: (perfDoc as unknown as {name?: string})?.name,
        classification: (perfDoc as unknown as {classification?: string | null})?.classification ?? null,
        categories: resultEntries,
        total,
        computedAt: serverTimestamp() as unknown as admin.firestore.Timestamp,
        ...(typeof blocks !== "undefined" ? { blocks } : {}),
      };

      const saved = await this.resultsModel.upsert(eventId, performanceId, payload);
      const dt = Date.now() - t0;
      console.info(`[ResultsService] computePerformanceResults done`, {
        eventId,
        performanceId,
        categories: categories.length,
        judges: judgeUids.size,
        total,
        hasBlocks: !!blocks,
        ms: dt,
      });
      return saved;
    } catch (error) {
      throw new AppError(`Failed to compute performance results: ${error}`, 500, "COMPUTE_PERFORMANCE_RESULTS_ERROR");
    }
  }

  // Compute leaderboard across all performance results in event
  async computeEventLeaderboard(eventId: string): Promise<number> {
    try {
      const t0 = Date.now();
      console.info(`[ResultsService] computeEventLeaderboard start`, {eventId});
      const [results, performances, eventDoc] = await Promise.all([
        this.resultsModel.list(eventId),
        this.perfModel.list(eventId),
        this.eventModel.get(eventId),
      ]);
      const settings = (eventDoc as unknown as {settings?: {tieBreakBlockId?: string | null}})?.settings as
        | { tieBreakBlockId?: string | null }
        | undefined;
      const tieBreakBlockId = (settings?.tieBreakBlockId && typeof settings.tieBreakBlockId === "string") ? settings.tieBreakBlockId : null;
      const perfMap = new Map<string, {name: string; classification?: string | null; released?: boolean}>();
      for (const p of performances) {
        const pAny = p as unknown as {name: string; classification?: string | null; released?: boolean};
        perfMap.set(p.id!, {name: pAny.name, classification: pAny.classification ?? null, released: !!pAny.released});
      }

      // Sort results: total DESC, tie-break by blocks[tieBreakBlockId] DESC if present
      const sorted = [...results].sort((a, b) => {
        const dt = (b.total || 0) - (a.total || 0);
        if (dt !== 0) return dt;
        if (tieBreakBlockId) {
          const av = (a.blocks && typeof a.blocks === "object") ? (a.blocks as Record<string, number>)[tieBreakBlockId] ?? -1 : -1;
          const bv = (b.blocks && typeof b.blocks === "object") ? (b.blocks as Record<string, number>)[tieBreakBlockId] ?? -1 : -1;
          const db = (bv - av);
          if (db !== 0) return db;
        }
        // deterministic fallback by id
        return (a.performanceId || "").localeCompare(b.performanceId || "");
      });

      // Assign places overall
      const entries: LeaderboardDoc[] = [];
      let place = 1;
      for (const r of sorted) {
        const perf = perfMap.get(r.performanceId) || {name: r.performanceId, classification: null, released: false};
        entries.push({
          performanceId: r.performanceId,
          performanceName: perf.name,
          classification: perf.classification ?? null,
          total: r.total,
          blocks: r.blocks,
          placeOverall: place++,
          released: !!perf.released,
          updatedAt: serverTimestamp() as unknown as admin.firestore.Timestamp,
        });
      }

      // Assign placements within each block (blockPlaces)
      // Gather all blockIds present across entries
      const allBlockIds = new Set<string>();
      for (const e of entries) {
        const blk = e.blocks;
        if (blk && typeof blk === "object") {
          for (const k of Object.keys(blk)) allBlockIds.add(k);
        }
      }
      // Map performanceId -> { blockId: place }
      const perfBlockPlaces = new Map<string, Record<string, number>>();
      for (const blockId of allBlockIds) {
        // Prepare sortable array for this block
        const arr = entries
          .map((e) => ({ e, s: (e.blocks && typeof e.blocks === "object" && typeof (e.blocks as Record<string, number>)[blockId] === "number")
            ? (e.blocks as Record<string, number>)[blockId]
            : -1 }))
          .filter((x) => x.s >= 0);
        // Sort: block score DESC, tie-break by total DESC, then performanceId ASC
        arr.sort((a, b) => {
          const ds = (b.s - a.s);
          if (ds !== 0) return ds;
          const dt = (b.e.total || 0) - (a.e.total || 0);
          if (dt !== 0) return dt;
          return a.e.performanceId.localeCompare(b.e.performanceId);
        });
        // Assign ordinal places 1..N
        let p = 1;
        for (const { e } of arr) {
          const rec = perfBlockPlaces.get(e.performanceId) || {};
          rec[blockId] = p++;
          perfBlockPlaces.set(e.performanceId, rec);
        }
      }
      // Attach blockPlaces to entries
      for (const e of entries) {
        const rec = perfBlockPlaces.get(e.performanceId);
        if (rec && Object.keys(rec).length > 0) {
          (e as LeaderboardDoc).blockPlaces = rec;
        }
      }

      // Assign placeInClass per classification
      const byClass = new Map<string, LeaderboardDoc[]>();
      for (const e of entries) {
        if (!e.classification) continue;
        const arr = byClass.get(e.classification) || [];
        arr.push(e);
        byClass.set(e.classification, arr);
      }
      for (const [cls, arr] of byClass.entries()) {
        console.log(cls)
        // Sort by same rules inside class
        arr.sort((a, b) => {
          const dt = (b.total || 0) - (a.total || 0);
          if (dt !== 0) return dt;
          if (tieBreakBlockId) {
            const av = (a.blocks && typeof a.blocks === "object") ? (a.blocks as Record<string, number>)[tieBreakBlockId] ?? -1 : -1;
            const bv = (b.blocks && typeof b.blocks === "object") ? (b.blocks as Record<string, number>)[tieBreakBlockId] ?? -1 : -1;
            const db = (bv - av);
            if (db !== 0) return db;
          }
          return a.performanceId.localeCompare(b.performanceId);
        });
        let p = 1;
        for (const e of arr) {
          const idx = entries.findIndex((x) => x.performanceId === e.performanceId);
          if (idx >= 0) entries[idx].placeInClass = p++;
        }
      }

      // Persist
      await this.leaderboardModel.upsertMany(eventId, entries);
      const dt = Date.now() - t0;
      console.info(`[ResultsService] computeEventLeaderboard done`, {
        eventId,
        results: results.length,
        performances: performances.length,
        entries: entries.length,
        ms: dt,
      });
      return entries.length;
    } catch (error) {
      throw new AppError(`Failed to compute leaderboard: ${error}`, 500, "COMPUTE_LEADERBOARD_ERROR");
    }
  }
}
