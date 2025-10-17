import type {Request, Response} from "express";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {assertHost} from "../utils/assert.js";
import {ResultsService} from "../services/results.service.js";
import {ResultsModel} from "../models/results.model.js";
import {LeaderboardModel} from "../models/leaderboard.model.js";
import {PerformanceModel} from "../models/performances.js";
import {CategoryModel} from "../models/categories.js";
import {EventModel} from "../models/events.js";
import {UserModel} from "../models/users.js";
import {normalizeWeight} from "../utils/firestore.js";
import {ExportService} from "../services/export.service.js";
import {BlockModel} from "../models/blocks.model.js";

export class ResultsController {
  private svc = new ResultsService();
  private resultsModel = new ResultsModel();
  private leaderboardModel = new LeaderboardModel();
  private perfModel = new PerformanceModel();
  private exportService = new ExportService();
  private categoryModel = new CategoryModel();
  private eventModel = new EventModel();
  private userModel = new UserModel();

  // Host-only: recompute all results and leaderboard for event
  recomputeEventResults = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const perfs = await this.perfModel.list(eventId);
      for (const p of perfs) {
        await this.svc.computePerformanceResults(eventId, p.id!);
      }
      const count = await this.svc.computeEventLeaderboard(eventId);
      res.status(200).json({success: true, recomputed: perfs.length, leaderboard: count});
    },
    createValidationOptions(
      undefined,
      "ResultsController.recomputeEventResults",
      "Failed to recompute event results",
      "RECOMPUTE_EVENT_RESULTS_ERROR"
    )
  );

  // Read: get materialized result for a performance
  getPerformanceResult = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      const v = typeof req.query.v === "string" ? req.query.v : undefined;

      // Host has full access
      const uid = req.user?.uid;
      let isHost = false;
      if (uid) {
        try { await assertHost(eventId, uid); isHost = true; } catch { /* not a host */ }
      }

      // If not host, allow only when performance.released == true
      if (!isHost) {
        const perf = await this.perfModel.get(eventId, performanceId);
        if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
        if (!perf.released) throw new AppError("Results not released", 403, "RESULTS_NOT_RELEASED");
      }

      const doc = await this.resultsModel.getOne(eventId, performanceId);
      if (!doc) throw new AppError("Result not found", 404, "RESULT_NOT_FOUND");

      if (v === "2") {
        const ev = await this.eventModel.get(eventId);
        const event = {
          id: ev?.id ?? eventId,
          title: (ev as unknown as {title?: string})?.title ?? "",
          date: String((ev as unknown as {date?: unknown})?.date ?? ""),
        };
        res.status(200).json({ event, result: doc });
        return;
      }

      res.status(200).json(doc);
    },
    createValidationOptions(
      undefined,
      "ResultsController.getPerformanceResult",
      "Failed to get performance result",
      "GET_PERFORMANCE_RESULT_ERROR"
    )
  );

  // Read: get leaderboard for event (optionally filter by classification)
  getLeaderboard = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      const classification = typeof req.query.classification === "string" ? req.query.classification : undefined;
      const limitParam = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : undefined;
      const clampLimit = (n: number | undefined) => (typeof n === "number" && Number.isFinite(n)) ? Math.max(1, Math.min(100, Math.floor(n))) : undefined;
      const limit = clampLimit(limitParam);
      const v = typeof req.query.v === "string" ? req.query.v : undefined;

      // Host has full access; participants see only released performances
      const uid = req.user?.uid;
      let isHost = false;
      if (uid) {
        try { await assertHost(eventId, uid); isHost = true; } catch { /* not a host */ }
      }

      const itemsRaw = classification
        ? await this.leaderboardModel.listByClassification(eventId, classification, isHost ? limit : undefined)
        : await this.leaderboardModel.listAll(eventId, isHost ? limit : undefined);

      if (v === "2") {
        const [ev, cats, perfs, blocks] = await Promise.all([
          this.eventModel.get(eventId),
          this.categoryModel.list(eventId),
          this.perfModel.list(eventId),
          new BlockModel().list(eventId),
        ]);
        const settingsRaw = (ev as unknown as {settings?: {blocksEnabled?: boolean; tieBreakBlockId?: string | null}})?.settings;
        const blocksEnabled = settingsRaw?.blocksEnabled !== false; // default true
        const tieBreakBlockId = settingsRaw?.tieBreakBlockId ?? null;
        const blockKeyById = new Map<string, string>(blocks.map(b => [b.id!, (b as unknown as {key?: string}).key || ""]));

        // Build released set and perf map
        const perfMap = new Map(perfs.map((p) => [p.id!, p]));

        // Filter for non-host by released
        const items = isHost ? itemsRaw : itemsRaw.filter((e) => !!(perfMap.get(e.performanceId)?.released));
        const sliced = limit ? items.slice(0, limit) : items;

        // Enrich categories meta with judge names
        const judgeIds = Array.from(new Set(cats.map((c) => c.judgeId).filter((x): x is string => typeof x === "string")));
        const judgeNameMap = new Map<string, string>();
        await Promise.all(judgeIds.map(async (uid) => {
          try {
            const u = await this.userModel.getUserByUid(uid);
            if (u?.name) judgeNameMap.set(uid, u.name);
          } catch {
            // ignore
          }
        }));

        const categories = cats.map((c, idx) => ({
          categoryId: c.id!,
          categoryName: c.name,
          color: c.color,
          weight: normalizeWeight(c.weight),
          weightDisplay: `${Math.round(normalizeWeight(c.weight) * 100)}%`,
          judgeId: c.judgeId || null,
          judgeDisplayName: (c.judgeId ? (judgeNameMap.get(c.judgeId) ?? null) : null),
          blockId: (c as unknown as {blockId?: string})?.blockId || null,
          // For backward UI compatibility, also include blockKey derived from blocks list (if any)
          blockKey: ((c as unknown as {blockId?: string})?.blockId ? (blockKeyById.get((c as unknown as {blockId?: string})!.blockId!) || null) : null),
          orderIndex: idx,
        }));

        // Sections (classification order by natural string order)
        const classKeys = Array.from(new Set(perfs.map((p) => (p as unknown as {classification?: string | null})?.classification || null).filter((v): v is string => !!v))).sort();
        const sections = classKeys.map((k) => ({ classificationKey: k, classificationTitle: `Classification ${k}` }));

        // Build rows with scoresByCategory from results/*
        const rows = await Promise.all(sliced.map(async (e) => {
          // Derive scoresByCategory by averaging result entries per category
          let scoresByCategory: Record<string, number> = {};
          try {
            const r = await this.resultsModel.getOne(eventId, e.performanceId);
            if (r?.categories && r.categories.length > 0) {
              const map = new Map<string, {sum: number; count: number}>();
              for (const it of r.categories) {
                const cur = map.get(it.categoryId) || {sum: 0, count: 0};
                map.set(it.categoryId, {sum: cur.sum + (it.score || 0), count: cur.count + 1});
              }
              scoresByCategory = Object.fromEntries(Array.from(map.entries()).map(([k, v]) => [k, Math.round((v.sum / v.count) * 100) / 100]));
            }
          } catch {
            scoresByCategory = {};
          }
          const perf = perfMap.get(e.performanceId);
          return {
            performanceId: e.performanceId,
            performanceName: e.performanceName,
            performanceLocation: (perf as unknown as {location?: string})?.location || undefined,
            classification: e.classification ?? null,
            scoresByCategory,
            blocks: e.blocks,
            blockPlaces: (e as any).blockPlaces,
            total: e.total,
            placeOverall: e.placeOverall,
            placeInClass: typeof e.placeInClass === "number" ? e.placeInClass : undefined,
            released: typeof e.released === "boolean" ? e.released : !!(perf?.released),
          };
        }));

        const body = {
          event: {
            id: ev?.id ?? eventId,
            title: (ev as unknown as {title?: string})?.title ?? "",
            date: String((ev as unknown as {date?: unknown})?.date ?? ""),
            settings: { blocksEnabled: !!blocksEnabled, tieBreakBlockId },
          },
          blocks: blocks.map(b => ({ id: b.id!, name: b.name, key: (b as any).key, order: (b as any).order, color: (b as any).color ?? null })),
          categories,
          sections,
          rows,
          updatedAt: new Date().toISOString(),
        };
        res.status(200).json(body);
        return;
      }

      // v1 behavior
      let items = itemsRaw;
      if (!isHost) {
        const perfs = await this.perfModel.list(eventId);
        const releasedSet = new Set(perfs.filter((p) => !!p.released).map((p) => p.id!));
        items = itemsRaw.filter((e) => releasedSet.has(e.performanceId));
        if (limit) items = items.slice(0, limit);
      }
      res.status(200).json(items);
    },
    createValidationOptions(
      undefined,
      "ResultsController.getLeaderboard",
      "Failed to get leaderboard",
      "GET_LEADERBOARD_ERROR"
    )
  );

  // Export: generate Excel for event and return signed URL (host-only)
  exportExcel = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const result = await this.exportService.exportEventExcel(eventId);
      res.status(200).json(result);
    },
    createValidationOptions(
      undefined,
      "ResultsController.exportExcel",
      "Failed to export Excel",
      "EXPORT_EXCEL_ERROR"
    )
  );
}

export const resultsController = new ResultsController();
