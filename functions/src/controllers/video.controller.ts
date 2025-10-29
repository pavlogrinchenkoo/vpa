import type { Request, Response } from "express";
import admin from "firebase-admin";
import type { GetSignedUrlConfig } from "@google-cloud/storage";
import { z } from "zod";
import { withErrorHandling, createValidationOptions } from "../utils/controller-wrapper.js";
import { AppError } from "../utils/errors.js";
import { EventModel } from "../models/events.js";
import { PerformanceModel } from "../models/performances.js";
import { assertHost } from "../utils/assert.js";
import { getFirebaseClientConfig } from "../config/firebase.js";
import { randomUUID } from "crypto";

const uploadUrlSchema = z.object({
  mime: z.string().default("video/mp4"),
  size: z.number().int().nonnegative().optional(),
});

const deleteSchema = z.object({
  path: z.string().min(1),
});

function extFromMime(mime: string): string {
  switch (mime) {
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    case "video/ogg":
      return "ogv";
    case "video/quicktime":
      return "mov";
    default:
      return "mp4";
  }
}

export class VideoController {
  private eventModel = new EventModel();
  private perfModel = new PerformanceModel();

  private resolveBucketName(): string {
    const clientCfg = getFirebaseClientConfig();
    const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
    return process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
  }

  uploadUrl = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId, performanceId } = req.params as { eventId: string; performanceId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const { mime, size } = uploadUrlSchema.parse(req.body || {});

      // Validate event/performance existence
      const [ev, perf] = await Promise.all([
        this.eventModel.get(eventId),
        this.perfModel.get(eventId, performanceId),
      ]);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");

      // Enforce basic MIME allowlist
      const allowed = new Set(["video/mp4", "video/webm", "video/ogg", "video/quicktime"]);
      if (!allowed.has(mime)) {
        throw new AppError("Unsupported video type", 415, "UNSUPPORTED_VIDEO_TYPE");
      }

      // Enforce size limit (configurable)
      const maxMb = Number(process.env.MAX_VIDEO_UPLOAD_MB || 1024); // default 1 GB
      if (size && size > maxMb * 1024 * 1024) {
        throw new AppError(`File too large. Max ${maxMb} MB`, 413, "VIDEO_TOO_LARGE");
      }

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);

      const ext = extFromMime(mime);
      const path = `events/${eventId}/performances/${performanceId}/video/source.${ext}`;
      const file = bucket.file(path);

      // Generate a persistent download token (so we can construct a long-lived download URL)
      const token = randomUUID();
      const expiresInSec = 10 * 60; // 10 minutes to upload

      const [url] = await file.getSignedUrl({
        action: "write",
        expires: Date.now() + expiresInSec * 1000,
        contentType: mime,
        version: "v4",
        // Include Firebase Storage download token metadata
        extensionHeaders: {
          "x-goog-meta-firebaseStorageDownloadTokens": token,
        },
      } as GetSignedUrlConfig & { extensionHeaders?: Record<string, string> });

      const encodedPath = encodeURIComponent(path);
      const downloadUrl = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodedPath}?alt=media&token=${token}`;

      // Return token explicitly so client can set it as an upload header
      res.status(200).json({ url, path, expiresIn: expiresInSec, downloadUrl, token });
    },
    createValidationOptions(
      uploadUrlSchema,
      "VideoController.uploadUrl",
      "Failed to issue video upload URL",
      "ISSUE_VIDEO_UPLOAD_URL_ERROR",
    )
  );

  delete = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId, performanceId } = req.params as { eventId: string; performanceId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const { path } = deleteSchema.parse(req.body || {});

      // Only allow deleting inside the performance video folder
      const prefix = `events/${eventId}/performances/${performanceId}/video/`;
      if (!path.startsWith(prefix)) throw new AppError("Forbidden", 403, "FORBIDDEN");

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);
      const file = bucket.file(path);
      try {
        await file.delete({ ignoreNotFound: true });
      } catch {
        // ignore
      }
      res.status(200).json({ success: true });
    },
    createValidationOptions(
      deleteSchema,
      "VideoController.delete",
      "Failed to delete video",
      "DELETE_VIDEO_ERROR",
    )
  );

  // List video files for the performance (host-only)
  list = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId, performanceId } = req.params as { eventId: string; performanceId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);
      const prefix = `events/${eventId}/performances/${performanceId}/video/`;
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
      "VideoController.list",
      "Failed to list video files",
      "LIST_VIDEO_ERROR",
    )
  );

  // Issue a short-lived READ URL for a given video path (host-only)
  readUrl = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const { eventId, performanceId } = req.params as { eventId: string; performanceId: string };
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const { path } = deleteSchema.parse(req.body || {});

      const prefix = `events/${eventId}/performances/${performanceId}/video/`;
      if (!path.startsWith(prefix)) throw new AppError("Forbidden", 403, "FORBIDDEN");

      const bucketName = this.resolveBucketName();
      const bucket = admin.storage().bucket(bucketName);
      const file = bucket.file(path);
      const ttlSec = Number(process.env.HOST_MEDIA_URL_TTL_SEC || 15 * 60);
      const [url] = await file.getSignedUrl({ action: "read", expires: Date.now() + ttlSec * 1000, version: "v4" });
      res.status(200).json({ url, expiresIn: ttlSec });
    },
    createValidationOptions(
      deleteSchema,
      "VideoController.readUrl",
      "Failed to issue video read URL",
      "ISSUE_VIDEO_READ_URL_ERROR",
    )
  );
}

export const videoController = new VideoController();
