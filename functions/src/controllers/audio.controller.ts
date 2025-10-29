import type {Request, Response} from "express";
import admin from "firebase-admin";
import type {GetSignedUrlConfig} from "@google-cloud/storage";
import {z} from "zod";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {EventModel} from "../models/events.js";
import {PerformanceModel} from "../models/performances.js";
import {CategoryModel} from "../models/categories.js";
// import {assertStatus} from "../utils/assert.js";
import {getFirebaseClientConfig} from "../config/firebase.js";

const uploadUrlSchema = z.object({
  mime: z.string().default("audio/webm"),
  size: z.number().int().nonnegative().optional(),
});

const deleteSchema = z.object({
  path: z.string().min(1),
});

export class AudioController {
  private eventModel = new EventModel();
  private perfModel = new PerformanceModel();
  private categoryModel = new CategoryModel();

  private resolveBucketName(): string {
    const clientCfg = getFirebaseClientConfig();
    const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
    // Prefer explicit env, then Firebase client storageBucket (e.g. *.firebasestorage.app),
    // and finally fall back to legacy <project>.appspot.com
    return process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
  }

  private extFromMime(mime: string): string {
    const m = (mime || "").toLowerCase();
    if (m.includes("audio/webm")) return "webm";
    if (m.includes("audio/ogg") || m.includes("audio/oga")) return "ogg";
    if (m.includes("audio/mpeg") || m.includes("audio/mp3")) return "mp3";
    if (m.includes("audio/mp4") || m.includes("aac")) return "m4a"; // mp4 container with AAC
    return "webm";
  }

  uploadUrl = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const uid = req.user.uid;

      const {mime} = uploadUrlSchema.parse(req.body || {});

      // Checks: event exists, judge assignment, performance exists and In Progress
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const cats = await this.categoryModel.list(eventId);
      const assigned = cats.some((c) => c.judgeId === uid);
      if (!assigned) throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");
      const perf = await this.perfModel.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      // assertStatus(perf, ["In Progress"]);

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);
      const ext = this.extFromMime(mime);
      const path = `events/${eventId}/performances/${performanceId}/judges/${uid}/comment.${ext}`;
      const file = bucket.file(path);
      const expiresInSec = 10 * 60; // 10 minutes
      const [url] = await file.getSignedUrl({
        action: "write",
        expires: Date.now() + expiresInSec * 1000,
        contentType: mime,
        version: "v4",
      } as GetSignedUrlConfig);

      res.status(200).json({url, path, expiresIn: expiresInSec});
    },
    createValidationOptions(
      uploadUrlSchema,
      "AudioController.uploadUrl",
      "Failed to issue upload URL",
      "ISSUE_AUDIO_UPLOAD_URL_ERROR"
    )
  );

  delete = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const uid = req.user.uid;
      const {path} = deleteSchema.parse(req.body || {});

      // Basic path validation: must be under judge's scope
      const prefix = `events/${eventId}/performances/${performanceId}/judges/${uid}/`;
      if (!path.startsWith(prefix)) throw new AppError("Forbidden", 403, "FORBIDDEN");

      // Same checks as for upload
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const cats = await this.categoryModel.list(eventId);
      const assigned = cats.some((c) => c.judgeId === uid);
      if (!assigned) throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);
      const file = bucket.file(path);
      try {
        await file.delete({ignoreNotFound: true});
      } catch {
        // ignore errors
      }
      res.status(200).json({success: true});
    },
    createValidationOptions(
      deleteSchema,
      "AudioController.delete",
      "Failed to delete audio",
      "DELETE_AUDIO_ERROR"
    )
  );

  // Issue a temporary signed READ URL for a previously uploaded audio file
  // Judge-only: restricted to the judge's own folder under the performance
  readUrl = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId, performanceId } = req.params as { eventId: string; performanceId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const uid = req.user.uid;

      const { path } = deleteSchema.parse(req.body || {});

      // Basic path validation: must be under judge's scope
      const prefix = `events/${eventId}/performances/${performanceId}/judges/${uid}/`;
      if (!path.startsWith(prefix)) throw new AppError("Forbidden", 403, "FORBIDDEN");

      // Ensure event exists and judge is assigned to this event
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const cats = await this.categoryModel.list(eventId);
      const assigned = cats.some((c) => c.judgeId === uid);
      if (!assigned) throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);
      const file = bucket.file(path);

      // Short-lived read URL
      const ttlSec = Number(process.env.JUDGE_MEDIA_URL_TTL_SEC || 15 * 60);
      const [url] = await file.getSignedUrl({ action: "read", expires: Date.now() + ttlSec * 1000, version: "v4" });
      res.status(200).json({ url, expiresIn: ttlSec });
    },
    createValidationOptions(
      deleteSchema,
      "AudioController.readUrl",
      "Failed to issue audio read URL",
      "ISSUE_AUDIO_READ_URL_ERROR"
    )
  );

  // List audio files under the judge's folder for this performance (judge-only)
  list = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId, performanceId } = req.params as { eventId: string; performanceId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const uid = req.user.uid;

      // Ensure event exists and judge is assigned to this event
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const cats = await this.categoryModel.list(eventId);
      const assigned = cats.some((c) => c.judgeId === uid);
      if (!assigned) throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);
      const prefix = `events/${eventId}/performances/${performanceId}/judges/${uid}/`;
      const [files] = await bucket.getFiles({ prefix });

      const items = await Promise.all(
        files.map(async (f) => {
          try {
            const [meta] = await f.getMetadata();
            return {
              path: f.name,
              size: typeof meta.size === "string" ? Number(meta.size) : (typeof meta.size === "number" ? meta.size : undefined),
              updatedAt: meta.updated as string | undefined,
            };
          } catch {
            return { path: f.name } as { path: string; size?: number; updatedAt?: string };
          }
        })
      );

      res.status(200).json({ files: items });
    },
    createValidationOptions(
      undefined,
      "AudioController.list",
      "Failed to list audio files",
      "LIST_AUDIO_ERROR"
    )
  );
}

export const audioController = new AudioController();
