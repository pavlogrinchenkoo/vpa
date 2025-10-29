import type {Request, Response} from "express";
import {z} from "zod";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {ScoreModel} from "../models/scores.js";
import {CategoryModel} from "../models/categories.js";
import {EventModel} from "../models/events.js";
import {PerformanceModel} from "../models/performances.js";

// Accept judge-chosen numeric items (per assigned category), optional comment and audio
const scoreInputSchema = z.object({
  items: z.array(
    z.object({
      categoryId: z.string().min(1),
      score: z.number().min(0).max(100),
      comment: z.string().max(500).optional(),
    })
  ).optional(),
  comment: z.string().max(1000).optional(),
  audio: z.object({
    path: z.string().min(1),
    durationSec: z.number().nonnegative().optional(),
    offsetMs: z.number().int().min(0).optional(),
    mime: z.string().optional(),
    size: z.number().int().nonnegative().optional(),
  }).optional(),
});

export class ScoreController {
  private scoreModel = new ScoreModel();
  private categoryModel = new CategoryModel();
  private eventModel = new EventModel();
  private performanceModel = new PerformanceModel();

  upsert = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const judgeUid = req.user.uid;

      // Ensure event exists
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");

      // Ensure performance exists
      const perf = await this.performanceModel.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      // Validate input
      const {items, comment, audio} = scoreInputSchema.parse(req.body || {});

      // Ensure judge has at least one assigned category in this event and items (if provided) match those categories
      const cats = await this.categoryModel.list(eventId);
      const myCats = cats.filter((c) => c.judgeId === judgeUid);
      if (myCats.length === 0) throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");
      if (items && items.length > 0) {
        const allowed = new Set(myCats.map((c) => c.id!));
        for (const it of items) {
          if (!allowed.has(it.categoryId)) {
            throw new AppError("You can only submit scores for your assigned category", 403, "INVALID_CATEGORY_FOR_JUDGE");
          }
        }
      }

      // Persist judge-chosen numeric items (if provided), plus optional comment/audio
      const saved = await this.scoreModel.upsert(eventId, performanceId, judgeUid, {items: items ?? [], comment, audio});
      res.status(200).json(saved);
    },
    createValidationOptions(
      scoreInputSchema,
      "ScoreController.upsert",
      "Failed to submit score",
      "UPSERT_SCORE_ERROR"
    )
  );

  getForPerformance = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};

      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const perf = await this.performanceModel.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      const uid = req.user?.uid;
      const isHost = uid && uid === ev.hostId;

      if (isHost) {
        const [scores, agg] = await Promise.all([
          this.scoreModel.listAll(eventId, performanceId),
          this.scoreModel.aggregate(eventId, performanceId),
        ]);
        res.status(200).json({role: "host", scores, aggregate: agg});
        return;
      }

      if (uid) {
        // Judge path: return only own score
        const own = await this.scoreModel.getOne(eventId, performanceId, uid);
        if (!own) {
          res.status(200).json({role: "judge", score: null});
        } else {
          res.status(200).json({role: "judge", score: own});
        }
        return;
      }

      // Public path: only aggregated if released
      if (perf.released) {
        const agg = await this.scoreModel.aggregate(eventId, performanceId);
        res.status(200).json({role: "public", aggregate: agg});
        return;
      }

      throw new AppError("Forbidden", 403, "FORBIDDEN");
    },
    createValidationOptions(
      undefined,
      "ScoreController.getForPerformance",
      "Failed to get scores",
      "GET_SCORES_ERROR"
    )
  );
}

export const scoreController = new ScoreController();
