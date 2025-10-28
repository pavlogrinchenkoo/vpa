import type {Request, Response} from "express";
import admin from "firebase-admin";
import {z} from "zod";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {assertHost, assertStatus} from "../utils/assert.js";
import {serverTimestamp, resultDoc, leaderboardDoc, samplesRootCol, samplesJudgeCol, judgeStatusCol, pingsCol} from "../utils/firestore.js";
import type {Performance} from "../types/event.js";
import {PerformanceModel} from "../models/performances.js";
import {hashPassword, verifyPassword as verifyPwd} from "../services/hash.service.js";
import {randomBytes} from "crypto";
import {signGroupAccess} from "../services/token.service.js";
import {CategoryModel} from "../models/categories.js";
import {ResultsService} from "../services/results.service.js";
import {getFirebaseClientConfig} from "../config/firebase.js";

const addPerformanceSchema = z.object({
  name: z.string().min(1).max(200),
  groupPasswordPlain: z.string().min(1),
  videoUrl: z.string().url().optional().nullable(),
  videoStartTs: z.number().int().nonnegative().optional().nullable(),
  classification: z.string().max(32).optional().nullable(),
  location: z.string().max(200).optional().nullable(),
  scheduledAt: z.union([z.string(), z.number(), z.date()]).optional().nullable(),
});

const updatePerformanceSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  videoUrl: z.string().url().optional().nullable(),
  videoStartTs: z.number().int().nonnegative().optional().nullable(),
  classification: z.string().max(32).optional().nullable(),
  location: z.string().max(200).optional().nullable(),
  scheduledAt: z.union([z.string(), z.number(), z.date()]).optional().nullable(),
});

export class PerformanceController {
  private model = new PerformanceModel();
  private categoryModel = new CategoryModel();
  private resultsService = new ResultsService();

  list = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);
      const status = typeof req.query.status === "string" ? (req.query.status as Performance["status"]) : undefined;
      const items = await this.model.list(eventId, status);
      res.status(200).json(items);
    },
    createValidationOptions(
      undefined,
      "PerformanceController.list",
      "Failed to list performances",
      "LIST_PERFORMANCES_ERROR"
    )
  );

  // POST /events/:eventId/performances/:performanceId/end-evaluation — host-only
  // Stops scoring (slider) while keeping the performance In Progress for audio commenting.
  endEvaluation = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const perf = await this.model.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      assertStatus(perf, ["In Progress"]);

      const updated = await this.model.update(eventId, performanceId, { scoringEnabled: false, scoringEndedAt: serverTimestamp() as any });
      if (!updated) throw new AppError("Failed to end performance evaluation", 500, "END_EVALUATION_ERROR");
      res.status(200).json(updated);
    },
    createValidationOptions(
      undefined,
      "PerformanceController.endEvaluation",
      "Failed to end performance evaluation",
      "END_EVALUATION_ERROR"
    )
  );

  add = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const {name, groupPasswordPlain, videoUrl, videoStartTs, classification, location, scheduledAt} = req.body as z.infer<typeof addPerformanceSchema>;
      const groupPasswordHash = await hashPassword(groupPasswordPlain);

      // Decide videoStartTs default:
      // - If a video URL is provided (string), default start to 0 unless an explicit number is provided
      // - If no video URL, keep start as provided number or null when omitted/empty
      const hasVideo = typeof videoUrl === "string" && videoUrl.length > 0;
      const finalVideoStartTs: number | null = hasVideo
        ? (typeof videoStartTs === "number" ? videoStartTs : 0)
        : (typeof videoStartTs === "number" ? videoStartTs : null);

      // Normalize scheduledAt to Firestore Timestamp or null
      let scheduledAtTs: admin.firestore.Timestamp | null | undefined = undefined;
      if (typeof scheduledAt !== "undefined") {
        if (scheduledAt === null) scheduledAtTs = null;
        else {
          // Support HH:MM string (no date). Anchor to 1970-01-01 UTC
          if (typeof scheduledAt === "string" && /^(\d{1,2}):(\d{2})$/.test(scheduledAt)) {
            const [, hh, mm] = scheduledAt.match(/^(\d{1,2}):(\d{2})$/)!;
            const H = Number(hh), M = Number(mm);
            if (!(H >= 0 && H <= 23 && M >= 0 && M <= 59)) throw new AppError("Invalid scheduledAt time", 400, "VALIDATION_ERROR");
            const d = new Date(Date.UTC(1970, 0, 1, H, M, 0, 0));
            scheduledAtTs = admin.firestore.Timestamp.fromDate(d);
          } else {
            const d = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt as any);
            if (!Number.isFinite(d.getTime())) throw new AppError("Invalid scheduledAt", 400, "VALIDATION_ERROR");
            scheduledAtTs = admin.firestore.Timestamp.fromDate(d);
          }
        }
      }

      const payload: Omit<Performance, "id" | "createdAt" | "updatedAt"> = {
        name,
        status: "Pending",
        groupPasswordHash,
        videoUrl: videoUrl ?? null,
        videoStartTs: finalVideoStartTs,
        scheduledAt: typeof scheduledAtTs === "undefined" ? null : scheduledAtTs,
        startedAt: null,
        evaluatedAt: null,
        released: false,
        classification: typeof classification === "undefined" ? null : classification,
        location: typeof location === "undefined" ? null : location,
      };

      const created = await this.model.create(eventId, payload);
      res.status(201).json(created);
    },
    createValidationOptions(
      addPerformanceSchema,
      "PerformanceController.add",
      "Failed to add performance",
      "ADD_PERFORMANCE_ERROR"
    )
  );

  update = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const {name, videoUrl, videoStartTs, classification, location, scheduledAt} = req.body as z.infer<typeof updatePerformanceSchema>;
      // Build payload without any undefined fields (Firestore Update() does not accept undefined)
      const payload: Partial<Performance> = {};
      if (typeof name !== "undefined") payload.name = name;
      // videoUrl: allow string or null (to clear); omit if undefined
      if (typeof videoUrl !== "undefined") payload.videoUrl = videoUrl ?? null;
      // videoStartTs: default to 0 when a (new) videoUrl string is provided but start is missing or null
      if (typeof videoStartTs !== "undefined") {
        if ((videoStartTs === null || Number.isNaN(videoStartTs as any)) && typeof videoUrl === "string" && videoUrl.length > 0) {
          payload.videoStartTs = 0;
        } else {
          payload.videoStartTs = videoStartTs as number | null;
        }
      } else if (typeof videoUrl !== "undefined" && typeof videoUrl === "string" && videoUrl.length > 0) {
        payload.videoStartTs = 0;
      }
      if (typeof classification !== "undefined") payload.classification = classification ?? null;
      if (typeof location !== "undefined") payload.location = location ?? null;
      if (typeof scheduledAt !== "undefined") {
        if (scheduledAt === null) payload.scheduledAt = null as any;
        else if (typeof scheduledAt === "string" && /^(\d{1,2}):(\d{2})$/.test(scheduledAt)) {
          const [, hh, mm] = scheduledAt.match(/^(\d{1,2}):(\d{2})$/)!;
          const H = Number(hh), M = Number(mm);
          if (!(H >= 0 && H <= 23 && M >= 0 && M <= 59)) throw new AppError("Invalid scheduledAt time", 400, "VALIDATION_ERROR");
          const d = new Date(Date.UTC(1970, 0, 1, H, M, 0, 0));
          payload.scheduledAt = admin.firestore.Timestamp.fromDate(d) as any;
        } else {
          const d = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt as any);
          if (!Number.isFinite(d.getTime())) throw new AppError("Invalid scheduledAt", 400, "VALIDATION_ERROR");
          payload.scheduledAt = admin.firestore.Timestamp.fromDate(d) as any;
        }
      }

      const updated = await this.model.update(eventId, performanceId, payload);
      if (!updated) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      res.status(200).json(updated);
    },
    createValidationOptions(
      updatePerformanceSchema,
      "PerformanceController.update",
      "Failed to update performance",
      "UPDATE_PERFORMANCE_ERROR"
    )
  );

  start = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const perf = await this.model.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      assertStatus(perf, ["Pending"]);

      // Optional delayed start: allow host to arm a start in the near future so judges see a countdown
      // Accept delayMs via query (preferred for idempotent start action) or body
      const q = (req.query ?? {}) as Record<string, unknown>;
      const b = (req.body ?? {}) as { delayMs?: unknown };
      const parseDelay = (): number => {
        // Try query first
        const qv = q["delayMs"];
        if (typeof qv === "string") {
          const n = Number(qv);
          if (Number.isFinite(n)) return n;
        }
        // Then body
        if (typeof b.delayMs === "number" && Number.isFinite(b.delayMs)) return b.delayMs as number;
        return 0;
      };
      const rawDelayMs = parseDelay();
      // Clamp to [0..120000] to avoid accidental long futures
      const delayMs = Math.max(0, Math.min(120_000, Math.floor(rawDelayMs)));
      const targetStartMs = Date.now() + delayMs;

      const updated = await this.model.update(eventId, performanceId, {
        status: "In Progress",
        // If delayMs > 0, set a future startedAt; otherwise use current server time
        startedAt: (delayMs > 0
          ? admin.firestore.Timestamp.fromMillis(targetStartMs)
          : (serverTimestamp() as unknown as admin.firestore.Timestamp)) as unknown as Performance["startedAt"],
        scoringEnabled: true, // enable scoring at start
      });
      if (!updated) throw new AppError("Failed to start performance", 500, "START_PERFORMANCE_ERROR");
      res.status(200).json(updated);
    },
    createValidationOptions(
      undefined,
      "PerformanceController.start",
      "Failed to start performance",
      "START_PERFORMANCE_ERROR"
    )
  );

  end = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const perf = await this.model.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      assertStatus(perf, ["In Progress"]);

      // Optional bypass via query ?force=true | 1
      const force = (() => {
        const v = (req.query?.force ?? "false").toString().toLowerCase();
        return v === "true" || v === "1";
      })();

      if (!force) {
        // Validate that every relevant category has at least one sample recorded
        // Relevant = has assigned judge and weight > 0 (zero-weight categories are ignored)
        const categories = await this.categoryModel.list(eventId);
        const toCheck = categories.filter((c) => (typeof c.weight === "number" ? c.weight > 0 : true) && !!c.judgeId);
        const missing: Array<{id: string; name: string}> = [];
        for (const c of toCheck) {
          try {
            const snap = await samplesJudgeCol(eventId, performanceId, String(c.judgeId)).limit(1).get();
            if (snap.empty) missing.push({ id: c.id!, name: c.name });
          } catch {
            // On read error, consider as missing to be safe
            missing.push({ id: c.id!, name: c.name });
          }
        }
        if (missing.length > 0) {
          const list = missing.map((m) => m.name).join(", ");
          throw new AppError(`Missing samples for categories: ${list}`, 422, "MISSING_CATEGORY_SCORES");
        }
      }

      const updated = await this.model.update(eventId, performanceId, {
        status: "Evaluated",
        evaluatedAt: serverTimestamp() as unknown as Performance["evaluatedAt"],
      });
      if (!updated) throw new AppError("Failed to end performance", 500, "END_PERFORMANCE_ERROR");

      // Compute materialized results and update leaderboard (idempotent)
      await this.resultsService.computePerformanceResults(eventId, performanceId);
      await this.resultsService.computeEventLeaderboard(eventId);
      res.status(200).json(updated);
    },
    createValidationOptions(
      undefined,
      "PerformanceController.end",
      "Failed to end performance",
      "END_PERFORMANCE_ERROR"
    )
  );

  release = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const perf = await this.model.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      const updated = await this.model.update(eventId, performanceId, {released: true});
      if (!updated) throw new AppError("Failed to release performance", 500, "RELEASE_PERFORMANCE_ERROR");
      res.status(200).json(updated);
    },
    createValidationOptions(
      undefined,
      "PerformanceController.release",
      "Failed to release performance",
      "RELEASE_PERFORMANCE_ERROR"
    )
  );

  unrelease = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const perf = await this.model.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      const updated = await this.model.update(eventId, performanceId, {released: false});
      if (!updated) throw new AppError("Failed to unrelease performance", 500, "UNRELEASE_PERFORMANCE_ERROR");
      res.status(200).json(updated);
    },
    createValidationOptions(
      undefined,
      "PerformanceController.unrelease",
      "Failed to unrelease performance",
      "UNRELEASE_PERFORMANCE_ERROR"
    )
  );

  resetPassword = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const schema = z.object({
        newGroupPasswordPlain: z.string().min(2).max(64).optional(),
        length: z.number().int().min(2).max(32).optional(),
      });
      const {newGroupPasswordPlain, length} = schema.parse(req.body || {});

      const password = newGroupPasswordPlain ??
        randomBytes(Math.ceil((length ?? 12) * 0.75))
          .toString("base64")
          .replace(/[^a-zA-Z0-9]/g, "")
          .slice(0, length ?? 12);

      const groupPasswordHash = await hashPassword(password);
      const updated = await this.model.update(eventId, performanceId, {groupPasswordHash});
      if (!updated) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      res.status(200).json({success: true, newGroupPassword: password});
    },
    createValidationOptions(
      undefined,
      "PerformanceController.resetPassword",
      "Failed to reset performance password",
      "RESET_PERFORMANCE_PASSWORD_ERROR"
    )
  );

  delete = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const ok = await this.model.delete(eventId, performanceId);
      if (!ok) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      // Best-effort: remove all Storage files under this performance (video, judges' audio, etc.)
      try {
        const clientCfg = getFirebaseClientConfig();
        const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
        const bucketName = process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
        const bucket = admin.storage().bucket(bucketName);
        await bucket.deleteFiles({ prefix: `events/${eventId}/performances/${performanceId}/` });
      } catch {
        // ignore cleanup errors
      }

      // Firestore cleanup: materialized results, leaderboard, and subcollections under performance
      try {
        // Remove materialized docs
        await Promise.all([
          resultDoc(eventId, performanceId).delete().catch(() => {}),
          leaderboardDoc(eventId, performanceId).delete().catch(() => {}),
        ]);

        // Remove judge status docs
        const jsSnap = await judgeStatusCol(eventId, performanceId).get();
        if (!jsSnap.empty) {
          const b = admin.firestore().batch();
          jsSnap.docs.forEach((d) => b.delete(d.ref));
          await b.commit();
        }

        // Remove ping docs
        const pSnap = await pingsCol(eventId, performanceId).get();
        if (!pSnap.empty) {
          const b2 = admin.firestore().batch();
          pSnap.docs.forEach((d) => b2.delete(d.ref));
          await b2.commit();
        }

        // Remove samples chunks per judge and the judge nodes
        const sSnap = await samplesRootCol(eventId, performanceId).get();
        for (const jd of sSnap.docs) {
          try {
            const chunks = await jd.ref.collection("chunks").get();
            if (!chunks.empty) {
              const b3 = admin.firestore().batch();
              chunks.docs.forEach((cd) => b3.delete(cd.ref));
              await b3.commit();
            }
          } catch {
            // ignore
          }
          try { await jd.ref.delete(); } catch { /* ignore */ }
        }
      } catch {
        // ignore cleanup errors
      }
      res.status(200).json({success: true});
    },
    createValidationOptions(
      undefined,
      "PerformanceController.delete",
      "Failed to delete performance",
      "DELETE_PERFORMANCE_ERROR"
    )
  );

  verifyPassword = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      const schema = z.object({groupPasswordPlain: z.string().min(1)});
      const {groupPasswordPlain} = schema.parse(req.body || {});

      const perf = await this.model.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      const ok = await verifyPwd(groupPasswordPlain, perf.groupPasswordHash);
      if (!ok) throw new AppError("Invalid group password", 401, "INVALID_GROUP_PASSWORD");

      const token = signGroupAccess({eventId, performanceId, role: "participant"}, 15 * 60);
      res.status(200).json({access: token, tokenType: "group", expiresIn: 15 * 60});
    },
    createValidationOptions(
      undefined,
      "PerformanceController.verifyPassword",
      "Failed to verify group password",
      "VERIFY_GROUP_PASSWORD_ERROR"
    )
  );
}

export const performanceController = new PerformanceController();
