import type {Request, Response} from "express";
import admin from "firebase-admin";
import {z} from "zod";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {EventModel} from "../models/events.js";
import {PerformanceModel} from "../models/performances.js";
import {CategoryModel} from "../models/categories.js";
import {ScoreModel} from "../models/scores.js";
import {ResultsModel} from "../models/results.model.js";
import {BlockModel} from "../models/blocks.model.js";
import {verifyPassword as verifyPwd} from "../services/hash.service.js";
import {signGroupAccess} from "../services/token.service.js";
import {samplesJudgeCol} from "../utils/firestore.js";
import {downsampleStepChanges} from "../utils/downsample.js";
import {getFirebaseClientConfig} from "../config/firebase.js";
import type {ParticipantSummaryResponse, ParticipantTimelineResponse, ParticipantVerifyResponse} from "../types/participant.js";

export class ParticipantController {
  private eventModel = new EventModel();
  private perfModel = new PerformanceModel();
  private categoryModel = new CategoryModel();
  private resultsModel = new ResultsModel();
  private blockModel = new BlockModel();
  private scoreModel = new ScoreModel();

  // POST /events/:eventId/verify-group-code { code }
  verifyGroupCode = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      const schema = z.object({ code: z.string().min(1) });
      const {code} = schema.parse(req.body || {});

      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");

      const perfs = await this.perfModel.list(eventId);
      let match: {id: string; status: string; released?: boolean} | null = null;
      for (const p of perfs) {
        const ok = await verifyPwd(code, p.groupPasswordHash);
        if (ok) { match = {id: p.id!, status: p.status, released: !!p.released}; break; }
      }
      if (!match) throw new AppError("Invalid code", 401, "invalid_code");

      // Issue short-lived participant access token bound to the concrete performance
      const token = signGroupAccess({eventId, performanceId: match.id, role: "participant"}, 15 * 60);
      const body: ParticipantVerifyResponse = {
        performanceId: match.id,
        token,
        released: !!match.released,
        status: (match.status as any),
      };
      res.status(200).json(body);
    },
    createValidationOptions(
      z.object({ code: z.string().min(1) }),
      "ParticipantController.verifyGroupCode",
      "Failed to verify code",
      "VERIFY_GROUP_CODE_ERROR"
    )
  );

  // GET /events/:eventId/participant/:performanceId/summary
  getSummary = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};

      // Load event + performance
      const [ev, perf] = await Promise.all([
        this.eventModel.get(eventId),
        this.perfModel.get(eventId, performanceId),
      ]);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      // Enforce release and evaluated status as per spec
      if (perf.status !== "Evaluated") throw new AppError("Not evaluated", 403, "not_evaluated");
      if (!perf.released) throw new AppError("Not released", 403, "not_released");

      // Load materialized result + categories + blocks (to derive block keys)
      const [result, cats, blocks] = await Promise.all([
        this.resultsModel.getOne(eventId, performanceId),
        this.categoryModel.list(eventId),
        this.blockModel.list(eventId),
      ]);
      if (!result) throw new AppError("Result not found", 404, "RESULT_NOT_FOUND");

      // Map blocks by key instead of id if possible
      let blocksOut: Record<string, number> | undefined;
      if (result.blocks && Object.keys(result.blocks).length > 0) {
        const idToKey = new Map(blocks.map((b) => [b.id!, (b as any).key as string]));
        const next: Record<string, number> = {};
        for (const [id, v] of Object.entries(result.blocks as Record<string, number>)) {
          const key = idToKey.get(id);
          if (key) next[key] = v;
        }
        if (Object.keys(next).length > 0) blocksOut = next;
      }

      // Build lookup: categoryId -> blockKey
      const blockIdToKey = new Map(blocks.map((b) => [b.id!, (b as any).key as string]));
      const catToBlockKey = new Map<string, string | null>();
      cats.forEach((c) => {
        const bid = (c as any).blockId as string | undefined;
        const key = bid ? (blockIdToKey.get(bid) || null) : null;
        catToBlockKey.set(c.id!, key);
      });

      // Build categories with weighted values
      const categories = (result.categories || []).map((c) => {
        const weighted = typeof c.score === "number" && typeof c.weight === "number"
          ? Math.round(c.score * c.weight * 100) / 100
          : null;
        const weightDisplay = `${Math.round((c.weight || 0) * 100)}%`;
        return {
          categoryId: c.categoryId,
          categoryName: c.categoryName,
          color: c.color,
          weight: c.weight,
          weightDisplay,
          // Spec expects blockId to be block key like "music"/"visual"
          blockId: catToBlockKey.get(c.categoryId) ?? null,
          judgeId: c.judgeId ?? null,
          judgeDisplayName: (c as any).judgeDisplayName ?? (c as any).judgeName ?? null,
          score: typeof c.score === "number" ? c.score : null,
          weighted,
        };
      });

      const body: ParticipantSummaryResponse = {
        event: {
          id: ev.id!,
          title: (ev as any).title || "",
          date: ((ev as any).date?.toDate?.()?.toISOString?.()) || String((ev as any).date || ""),
        },
        performance: {
          id: perf.id!,
          name: (perf as any).name || "",
          classification: (perf as any).classification ?? null,
          released: !!(perf as any).released,
          videoUrl: (perf as any).videoUrl ?? null,
          videoStartTs: (typeof (perf as any).videoStartTs === "number" ? (perf as any).videoStartTs : null),
        },
        categories,
        ...(blocksOut ? { blocks: blocksOut } : {}),
        total: result.total || 0,
        computedAt: (result.computedAt as admin.firestore.Timestamp).toDate().toISOString(),
      };
      res.status(200).json(body);
    },
    createValidationOptions(
      undefined,
      "ParticipantController.getSummary",
      "Failed to get participant summary",
      "GET_PARTICIPANT_SUMMARY_ERROR"
    )
  );

  // GET /events/:eventId/participant/:performanceId/timeline
  getTimeline = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};

      const [perf, cats, scores] = await Promise.all([
        this.perfModel.get(eventId, performanceId),
        this.categoryModel.list(eventId),
        this.scoreModel.listAll(eventId, performanceId),
      ]);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      // Enforce release/evaluated as per spec
      if (perf.status !== "Evaluated") throw new AppError("Not evaluated", 403, "not_evaluated");
      if (!perf.released) throw new AppError("Not released", 403, "not_released");

      const startedAtMs = (perf.startedAt as any)?.toMillis?.() ? Number((perf.startedAt as any).toMillis()) : null;
      const evaluatedAtMs = (perf.evaluatedAt as any)?.toMillis?.() ? Number((perf.evaluatedAt as any).toMillis()) : null;
      const durationMs = (startedAtMs && evaluatedAtMs) ? Math.max(0, evaluatedAtMs - startedAtMs) : null;

      // Judges: categories with judgeId
      const assigned = cats.filter((c) => !!c.judgeId).map((c) => ({
        judgeId: c.judgeId!,
        judgeDisplayName: undefined as string | undefined,
        color: c.color,
        categoryId: c.id!,
        label: c.name,
      }));

      // Best-effort judge names from result doc (optional)
      try {
        const r = await this.resultsModel.getOne(eventId, performanceId);
        if (r?.categories) {
          const byJudge = new Map<string, string>();
          for (const it of r.categories) if (it.judgeId && (it as any).judgeDisplayName) byJudge.set(it.judgeId, (it as any).judgeDisplayName);
          assigned.forEach((a) => { if (byJudge.has(a.judgeId)) a.judgeDisplayName = byJudge.get(a.judgeId)!; });
        }
      } catch { /* ignore */ }

      // Build audio URLs (signed READ) and samples per judge
      const clientCfg = getFirebaseClientConfig();
      const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
      const bucketName = process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
      const bucket = admin.storage().bucket(bucketName);

      type Sample = { t: number; v: number };
      const judgesOut: ParticipantTimelineResponse["judges"] = [];

      for (const a of assigned) {
        // Prefer audio meta from scores (judge submission)
        const meta = scores.find(s => s.judgeUid === a.judgeId)?.audio as { path?: string; durationSec?: number; offsetMs?: number } | undefined;
        let audioUrl: string | null = null;
        let resolvedPath: string | null = null;
        try {
          const explicit = (meta?.path && typeof meta.path === "string") ? meta.path : null;
          const base = `events/${eventId}/performances/${performanceId}/judges/${a.judgeId}/comment`;
          const candidates = explicit ? [explicit] : [
            `${base}.m4a`,
            `${base}.mp3`,
            `${base}.ogg`,
            `${base}.webm`,
          ];
          for (const p of candidates) {
            const f = bucket.file(p);
            const [exists] = await f.exists();
            if (exists) { resolvedPath = p; break; }
          }
          if (resolvedPath) {
            const ttlSec = Number(process.env.PARTICIPANT_MEDIA_URL_TTL_SEC || 3600);
            const [url] = await bucket.file(resolvedPath).getSignedUrl({ action: "read", expires: Date.now() + ttlSec * 1000, version: "v4" });
            audioUrl = url;
          }
        } catch { /* ignore */ }

        // Samples
        let samples: Sample[] = [];
        if (startedAtMs) {
          const chunks = await samplesJudgeCol(eventId, performanceId, a.judgeId).get();
          const all: { t: number; v: number }[] = [];
          chunks.docs.forEach((d) => {
            const data = d.data() as { samples?: Sample[] };
            if (Array.isArray(data?.samples)) {
              for (const s of data.samples) if (Number.isFinite(s.t) && Number.isFinite(s.v)) all.push({ t: s.t, v: s.v });
            }
          });
          samples = downsampleStepChanges(all, startedAtMs, { minDtMs: 100, minDeltaV: 1 });
        }

        judgesOut.push({
          judgeId: a.judgeId,
          judgeDisplayName: a.judgeDisplayName ?? null,
          color: a.color,
          audio: { audioUrl, offsetMs: typeof meta?.offsetMs === "number" ? Math.max(0, Math.floor(meta!.offsetMs)) : 0, durationSec: typeof meta?.durationSec === "number" ? Math.max(0, Math.floor(meta!.durationSec)) : null },
          samples,
        });
      }

      const body: ParticipantTimelineResponse = {
        timeline: {
          startedAt: startedAtMs ? new Date(startedAtMs).toISOString() : null,
          durationMs,
          videoUrl: (perf as any).videoUrl ?? null,
          videoStartTs: (typeof (perf as any).videoStartTs === "number" ? (perf as any).videoStartTs : 0) ?? 0,
        },
        judges: judgesOut,
      };
      res.status(200).json(body);
    },
    createValidationOptions(
      undefined,
      "ParticipantController.getTimeline",
      "Failed to get participant timeline",
      "GET_PARTICIPANT_TIMELINE_ERROR"
    )
  );
}

export const participantController = new ParticipantController();
