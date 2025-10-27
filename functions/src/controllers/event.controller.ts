import type {Request, Response} from "express";
import admin from "firebase-admin";
import {z} from "zod";
import {withErrorHandling, createValidationOptions, createSimpleOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {EventModel} from "../models/events.js";
import {CategoryModel} from "../models/categories.js";
import {PerformanceModel} from "../models/performances.js";
import {getAuth} from "../config/firebase.js";
import {signSseAccess, verifySseAccess, isRevoked} from "../services/sseToken.service.js";
import type {Category, Performance, Event} from "../types/event.js";
import {setSseHeaders, writeEvent, startHeartbeat} from "../utils/sse.js";
import {eventDoc, categoriesCol, performancesCol} from "../utils/firestore.js";
import {getFirebaseClientConfig} from "../config/firebase.js";
import {SSE_HEARTBEAT_MS, SSE_MAX_CONNECTIONS_PER_USER, SSE_PRESENCE_TTL_SEC} from "../config/sse.js";
import {assertHost} from "../utils/assert.js";
import {db} from "../app.js";
import {FIREBASE_COLLECTIONS} from "../constants/firebase.js";

const createEventSchema = z.object({
  title: z.string().min(1).max(200),
  date: z.union([z.string(), z.number(), z.date()]),
  public: z.boolean().default(false),
});

export class EventController {
  private eventModel = new EventModel();
  private categoryModel = new CategoryModel();
  private performanceModel = new PerformanceModel();
  // In-memory connection counters: key = `${uid}:${eventId}` -> count
  private static connectionJtis = new Map<string, Set<string>>();

  createEvent = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      const {title, date, public: isPublic} = req.body as z.infer<typeof createEventSchema>;

      let d: Date;
      if (date instanceof Date) {
        d = date;
      } else if (typeof date === "string" || typeof date === "number") {
        d = new Date(date);
      } else {
        throw new AppError("Invalid date format", 400, "VALIDATION_ERROR");
      }

      if (isNaN(d.getTime())) {
        throw new AppError("Invalid date value", 400, "VALIDATION_ERROR");
      }

      const timestamp = admin.firestore.Timestamp.fromDate(d);

      const eventId = await this.eventModel.createEvent(req.user.uid, {
        title,
        date: timestamp,
        public: !!isPublic,
      });

      res.status(201).json({eventId});
    },
    createValidationOptions(
      createEventSchema,
      "EventController.createEvent",
      "Failed to create event",
      "CREATE_EVENT_ERROR"
    )
  );

  // DELETE /events/:eventId — host-only. Removes event, its categories, performances (with scores), and Storage files
  deleteEvent = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as { eventId: string };
      if (!eventId) throw new AppError("Missing eventId", 400, "VALIDATION_ERROR");
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      // 1) Load lists to delete
      const [cats, perfs] = await Promise.all([
        this.categoryModel.list(eventId),
        this.performanceModel.list(eventId),
      ]);

      // 2) Delete performances (includes their scores via model.delete)
      for (const p of perfs) {
        try { await this.performanceModel.delete(eventId, p.id); } catch { /* ignore */ }
      }

      // 3) Delete categories
      for (const c of cats) {
        try { await this.categoryModel.delete(eventId, c.id); } catch { /* ignore */ }
      }

      // 4) Best-effort: delete Storage files under this event
      try {
        const clientCfg = getFirebaseClientConfig();
        const proj = process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || clientCfg.projectId;
        const bucketName = process.env.FB_STORAGE_BUCKET || clientCfg.storageBucket || `${proj}.appspot.com`;
        const bucket = admin.storage().bucket(bucketName);
        await bucket.deleteFiles({prefix: `events/${eventId}/`});
      } catch { /* ignore */ }

      // 5) Delete event document
      try {
        await eventDoc(eventId).delete();
      } catch (e) {
        throw new AppError(`Failed to delete event: ${e}`, 500, "DELETE_EVENT_ERROR");
      }

      res.status(200).json({success: true});
    },
    createSimpleOptions(
      "EventController.deleteEvent",
      "Failed to delete event",
      "DELETE_EVENT_ERROR"
    )
  );

  list = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const q = typeof req.query.q === "string" ? req.query.q : undefined;
      const uid = req.user?.uid;
      const email = (req.user as {email?: string | null} | undefined)?.email || undefined;
      const items = await this.eventModel.listSmall({uid, q, email});
      const normalized = items.map((it) => ({
        ...it,
        date: (it.date as admin.firestore.Timestamp).toDate().toISOString(),
      }));
      res.status(200).json(normalized);
    },
    createValidationOptions(
      undefined,
      "EventController.list",
      "Failed to list events",
      "LIST_EVENTS_ERROR"
    )
  );

  details = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!eventId) throw new AppError("Missing eventId", 400, "VALIDATION_ERROR");

      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");

      // For Stage 4 reads via backend only: allow host to read full details. Others could be restricted.
      // Here we require auth and host.
      // if (!req.user?.uid || req.user.uid !== ev.hostId) {
      //   throw new AppError("Forbidden", 403, "FORBIDDEN");
      // }

      const [cats, perfs] = await Promise.all([
        this.categoryModel.list(eventId),
        this.performanceModel.list(eventId),
      ]);

      // Resolve judges minimal profiles
      const judgeIds = Array.from(new Set(cats.map((c) => c.judgeId).filter((v): v is string => !!v)));
      const judgeMap = new Map<string, {uid: string; email?: string | null; displayName?: string | null}>();
      await Promise.all(judgeIds.map(async (uid) => {
        try {
          const u = await getAuth().getUser(uid);
          judgeMap.set(uid, {uid, email: u.email, displayName: u.displayName});
        } catch {
          judgeMap.set(uid, {uid});
        }
      }));

      const categories = cats.map((c) => ({
        ...c,
        judge: c.judgeId ? judgeMap.get(c.judgeId) || {uid: c.judgeId} : null,
        blockId: (c as unknown as {blockId?: string})?.blockId || undefined,
      }));

      const eventNormalized = {
        ...ev,
        // Convert Firestore Timestamp -> ISO for client
        date: (ev.date as admin.firestore.Timestamp | undefined)?.toDate?.()?.toISOString?.() ?? null,
      } as typeof ev & {date: string | null};

      const details = {
        event: eventNormalized,
        categories,
        performances: perfs,
      } as {
        event: typeof eventNormalized;
        categories: Array<Category & {id: string; judge?: {uid: string; email?: string | null; displayName?: string | null} | null}>;
        performances: Array<Performance & {id: string}>;
      };

      res.status(200).json(details);
    },
    createValidationOptions(
      undefined,
      "EventController.details",
      "Failed to get event details",
      "GET_EVENT_DETAILS_ERROR"
    )
  );

  // Issue a short-lived SSE access token (host-only)
  issueSseToken = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!eventId) throw new AppError("Missing eventId", 400, "VALIDATION_ERROR");
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");

      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const uid = req.user.uid;
      // Allow host OR an assigned judge to get SSE token
      if (ev.hostId !== uid) {
        const cats = await this.categoryModel.list(eventId);
        const assigned = cats.some((c) => c.judgeId === uid);
        if (!assigned) {
          throw new AppError("Forbidden", 403, "FORBIDDEN_NO_ASSIGNMENT");
        }
      }

      // Rate limit token issuance disabled entirely

      // Sign short-lived SSE access token bound to uid (sub) and eventId (aud)
      const {token, payload} = signSseAccess(uid, eventId);
      res.status(200).json({access: token, exp: payload.exp, jti: payload.jti});
    },
    createSimpleOptions(
      "EventController.issueSseToken",
      "Failed to issue SSE token",
      "ISSUE_SSE_TOKEN_ERROR"
    )
  );

  // PATCH /events/:eventId — host-only, partial update of title, date, public
  patchEvent = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId} = req.params as {eventId: string};
      if (!eventId) throw new AppError("Missing eventId", 400, "VALIDATION_ERROR");
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      await assertHost(eventId, req.user.uid);

      const patchSchema = z.object({
        title: z.string().min(1).max(200).optional(),
        date: z.union([z.string(), z.number(), z.date()]).optional(),
        public: z.boolean().optional(),
        settings: z.object({
          blocksEnabled: z.boolean().optional(),
          tieBreakBlockId: z.string().min(1).optional().nullable(),
        }).optional(),
      });
      const body = patchSchema.parse(req.body || {});
      if (!("title" in body) && !("date" in body) && !("public" in body) && !("settings" in body)) {
        throw new AppError("No updatable fields provided", 400, "VALIDATION_ERROR");
      }

      const updatePayload: Partial<{title: string; date: admin.firestore.Timestamp; public: boolean; settings: {blocksEnabled?: boolean; tieBreakBlockId?: string | null}}> = {} as any;
      if (typeof body.title === "string") updatePayload.title = body.title;
      if (typeof body.public === "boolean") updatePayload.public = body.public;
      if (body.date !== undefined) {
        let d: Date;
        if (body.date instanceof Date) d = body.date;
        else if (typeof body.date === "string" || typeof body.date === "number") d = new Date(body.date);
        else throw new AppError("Invalid date format", 400, "VALIDATION_ERROR");
        if (isNaN(d.getTime())) throw new AppError("Invalid date value", 400, "VALIDATION_ERROR");
        updatePayload.date = admin.firestore.Timestamp.fromDate(d);
      }

      // Merge settings if provided; validate tieBreakBlockId exists
      if (body.settings) {
        // Load current to merge
        const current = await this.eventModel.get(eventId);
        if (!current) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
        const curSettings = (current as unknown as {settings?: {blocksEnabled?: boolean; tieBreakBlockId?: string | null}}).settings || {};
        const nextSettings: {blocksEnabled?: boolean; tieBreakBlockId?: string | null} = {...curSettings};
        if (typeof body.settings.blocksEnabled === "boolean") nextSettings.blocksEnabled = body.settings.blocksEnabled;
        if ("tieBreakBlockId" in body.settings) {
          const v = body.settings.tieBreakBlockId;
          if (typeof v === "string" && v.trim().length > 0) {
            // Validate block exists
            const {BlockModel} = await import("../models/blocks.model.js");
            const bm = new BlockModel();
            const b = await bm.get(eventId, v);
            if (!b) throw new AppError("tieBreakBlockId does not reference an existing block", 400, "INVALID_TIE_BREAK_BLOCK_ID");
            nextSettings.tieBreakBlockId = v;
          } else if (v === null) {
            nextSettings.tieBreakBlockId = null;
          }
        }
        (updatePayload as any).settings = nextSettings;
      }

      const updated = await this.eventModel.update(eventId, updatePayload);
      if (!updated) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      res.status(200).json(updated);
    },
    createValidationOptions(
      undefined,
      "EventController.patchEvent",
      "Failed to update event",
      "UPDATE_EVENT_ERROR"
    )
  );

  // SSE stream for event updates
  eventStream = async (req: Request, res: Response): Promise<void> => {
    const {eventId} = req.params as {eventId: string};
    const access = (req.query?.access as string | undefined) || "";
    if (!eventId) {
      res.status(400).json({error: "Missing eventId"});
      return;
    }
    if (!access) {
      res.status(401).json({error: "Missing access token"});
      return;
    }

    // Validate query token
    const payload = verifySseAccess(access);
    if (!payload) {
      res.status(401).json({error: "Invalid or expired access token"});
      return;
    }
    if (payload.aud !== eventId) {
      res.status(403).json({error: "Invalid audience"});
      return;
    }
    if (await isRevoked(payload.jti)) {
      res.status(401).json({error: "Token revoked"});
      return;
    }
    const uid = payload.sub;
    const jti = payload.jti;

    // Per-user per-event connection limit (best-effort, in-memory) based on distinct JTIs
    const key = `${uid}:${eventId}`;
    const set = EventController.connectionJtis.get(key) ?? new Set<string>();
    // If same JTI reconnects (reload), allow replacing without counting as new connection.
    // If new JTI and we're at limit, evict an arbitrary existing one to allow replacement (best-effort).
    if (!set.has(jti) && set.size >= SSE_MAX_CONNECTIONS_PER_USER) {
      const iter = set.values();
      const first = iter.next().value as string | undefined;
      if (first) set.delete(first);
    }
    set.add(jti);
    EventController.connectionJtis.set(key, set);

    // Cross-instance presence enforcement via Firestore (best-effort)
    const presenceCol = db.instance.collection(FIREBASE_COLLECTIONS.SSE_PRESENCE);
    // Use JTI as part of presence doc id to de-duplicate reloads with the same token
    const presenceDocId = `${uid}_${eventId}_${jti}`;
    const nowTs = admin.firestore.Timestamp.now();
    // Presence expires shortly unless refreshed by server-side interval
    const expTs = admin.firestore.Timestamp.fromMillis(Date.now() + SSE_PRESENCE_TTL_SEC * 1000);

    try {
      await db.instance.runTransaction(async (tx) => {
        const activeQuery = presenceCol
          .where("uid", "==", uid)
          .where("eventId", "==", eventId)
          .where("expiresAt", ">", nowTs);
        const snap = await tx.get(activeQuery);
        // Exclude same-JTI presence (reload with the same token)
        const otherActive = snap.docs.filter((d) => (d.data() as {jti?: string}).jti !== jti);
        if (otherActive.length >= SSE_MAX_CONNECTIONS_PER_USER) {
          // Evict one old presence doc (best-effort replacement on reload)
          const toRemove = otherActive[0]?.ref;
          if (toRemove) tx.delete(toRemove);
        }
        const ref = presenceCol.doc(presenceDocId);
        tx.set(ref, {
          uid,
          eventId,
          jti,
          createdAt: admin.firestore.FieldValue.serverTimestamp(),
          expiresAt: expTs,
        }, {merge: true});
        return true;
      });
      // Regardless of transaction outcome, do not block the stream with 429
    } catch {
      // On transaction failure, proceed but without global enforcement
    }

    // Setup SSE
    setSseHeaders(res);
    // Send a welcome event with minimal info
    writeEvent(res, {event: "ready", data: {eventId, uid, ts: Date.now()}});

    // Heartbeat
    const heartbeat = startHeartbeat(res, SSE_HEARTBEAT_MS);
    // Periodically refresh presence document expiry so that re-connects are allowed after reloads
    let presenceRefresh: ReturnType<typeof setInterval> | undefined;
    try {
      presenceRefresh = setInterval(async () => {
        try {
          const newExp = admin.firestore.Timestamp.fromMillis(Date.now() + SSE_PRESENCE_TTL_SEC * 1000);
          await db.instance.collection(FIREBASE_COLLECTIONS.SSE_PRESENCE).doc(presenceDocId).set({
            expiresAt: newExp,
          }, {merge: true});
        } catch {
          // ignore refresh errors
        }
      }, Math.max(5000, Math.min(SSE_HEARTBEAT_MS, SSE_PRESENCE_TTL_SEC * 1000 - 1000)));
    } catch {
      // ignore inability to schedule refresh
    }

    // Firestore references
    const evRef = eventDoc(eventId);
    const catsRef = categoriesCol(eventId);
    const perfsRef = performancesCol(eventId);

    // Track viewer role across listeners
    let viewerIsHost = false;
    // For judges, track categories we already exposed to allow de-assignment updates
    const allowedCategoryIds = new Set<string>();

    // Initial snapshot (full models for host; filtered for judge) aligned with REST /events/:eventId
    try {
      const [evSnap, catsSnap, perfsSnap] = await Promise.all([
        evRef.get(),
        catsRef.get(),
        perfsRef.get(),
      ]);
      if (!evSnap.exists) {
        writeEvent(res, {event: "error", data: {code: "EVENT_NOT_FOUND"}});
        res.end();
        cleanup();
        return;
      }
      const evData = evSnap.data() as Event;
      const serverNow = Date.now();

      // Determine viewer role: host vs judge (assigned)
      const isHost = evData.hostId === uid;
      const isAssignedJudge = catsSnap.docs.some((d) => ((d.data() as Category).judgeId ?? null) === uid);
      viewerIsHost = isHost;
      if (!viewerIsHost && !isAssignedJudge) {
        writeEvent(res, {event: "error", data: {code: "FORBIDDEN"}});
        res.end();
        cleanup();
        return;
      }

      // Resolve judges for categories (same as REST details)
      const judgeIds = Array.from(new Set(catsSnap.docs.map((d) => (d.data() as Category).judgeId).filter((v): v is string => !!v)));
      const judgeMap = new Map<string, {uid: string; email?: string | null; displayName?: string | null}>();
      await Promise.all(judgeIds.map(async (uid: string) => {
        try {
          const u = await getAuth().getUser(uid);
          judgeMap.set(uid, {uid, email: u.email, displayName: u.displayName});
        } catch {
          judgeMap.set(uid, {uid});
        }
      }));

      const initial = {
        event: {
          id: evSnap.id,
          title: evData.title,
          // Convert Firestore Timestamp to ISO string for SSE
          date: (evData.date as admin.firestore.Timestamp | undefined)?.toDate?.()?.toISOString?.() ?? null,
          public: evData.public,
          hostId: evData.hostId,
          released: evData.released,
          createdAt: evData.createdAt,
          updatedAt: evData.updatedAt,
        },
        serverNow,
        categories: catsSnap.docs
          .filter((d) => {
            if (viewerIsHost) return true;
            const c = d.data() as Category;
            const ok = (c?.judgeId ?? null) === uid; // judge sees only own category(ies)
            if (ok) allowedCategoryIds.add(d.id);
            return ok;
          })
          .map((d) => {
            const c = d.data() as Category;
            return {
              id: d.id,
              name: c.name,
              color: c.color,
              weight: c.weight,
              judgeId: c.judgeId ?? null,
              createdAt: c.createdAt,
              updatedAt: c.updatedAt,
              judge: c.judgeId ? (judgeMap.get(c.judgeId) || {uid: c.judgeId}) : null,
              judgeEmail: c.judgeId ? (judgeMap.get(c.judgeId)?.email ?? null) : null,
            };
          }),
        performances: perfsSnap.docs.map((d) => {
          const p = d.data() as Performance;
          if (viewerIsHost) {
            return {
              id: d.id,
              name: p.name,
              status: p.status,
              groupPasswordHash: p.groupPasswordHash,
              videoUrl: p.videoUrl ?? null,
              videoStartTs: p.videoStartTs ?? null,
              scheduledAt: ((p as any)?.scheduledAt as admin.firestore.Timestamp | undefined)?.toDate?.()?.toISOString?.() ?? null,
              startedAt: p.startedAt ?? null,
              evaluatedAt: p.evaluatedAt ?? null,
              released: !!p.released,
              scoringEnabled: (p as any)?.scoringEnabled,
              createdAt: p.createdAt,
              updatedAt: p.updatedAt,
              categoryId: (p as any)?.categoryId ?? null,
              order: (p as any)?.order ?? null,
            };
          }
          // Judge view: minimal payload only
          return {
            id: d.id,
            name: p.name,
            status: p.status,
            scheduledAt: ((p as any)?.scheduledAt as admin.firestore.Timestamp | undefined)?.toDate?.()?.toISOString?.() ?? null,
            startedAt: p.startedAt ?? null,
            scoringEnabled: (p as any)?.scoringEnabled,
          };
        }),
      };
      writeEvent(res, {event: "initial_snapshot", data: initial});
    } catch {
      writeEvent(res, {event: "error", data: {code: "INITIAL_SNAPSHOT_ERROR"}});
      res.end();
      cleanup();
      return;
    }

    // Listeners
    const unsubscribers: Array<() => void> = [];
    try {
      // Event document updates (full model)
      const unEv = evRef.onSnapshot((snap) => {
        if (!snap.exists) return;
        const d = snap.data() as Event;
        writeEvent(res, {
          event: "event_updated",
          data: {
            id: snap.id,
            title: d.title,
            // Convert Firestore Timestamp to ISO string for SSE
            date: (d.date as admin.firestore.Timestamp | undefined)?.toDate?.()?.toISOString?.() ?? null,
            public: d.public,
            hostId: d.hostId,
            released: d.released,
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
          },
        });
      });
      unsubscribers.push(unEv);

      // Categories changes (full model for host; filtered for judge)
      const unCats = catsRef.onSnapshot(async (qs) => {
        const changeJudgeIds = Array.from(new Set(qs.docChanges().map((ch) => (ch.doc.data() as Category).judgeId).filter((v): v is string => !!v)));
        const jm = new Map<string, {uid: string; email?: string | null; displayName?: string | null}>();
        await Promise.all(changeJudgeIds.map(async (uid: string) => {
          try {
            const u = await getAuth().getUser(uid);
            jm.set(uid, {uid, email: u.email, displayName: u.displayName});
          } catch {
            jm.set(uid, {uid});
          }
        }));
        qs.docChanges().forEach((ch) => {
          const c = ch.doc.data() as Category;
          const forThisJudge = (c?.judgeId ?? null) === uid;
          const wasAllowed = allowedCategoryIds.has(ch.doc.id);
          if (ch.type === "removed") {
            if (viewerIsHost || wasAllowed) {
              writeEvent(res, {event: "category_deleted", data: {id: ch.doc.id}});
            }
            // Ensure it's no longer allowed
            allowedCategoryIds.delete(ch.doc.id);
            return;
          }
          if (viewerIsHost || forThisJudge || wasAllowed) {
            writeEvent(res, {
              event: "category_upserted",
              data: {
                id: ch.doc.id,
                name: c.name,
                color: c.color,
                weight: c.weight,
                judgeId: c.judgeId ?? null,
                createdAt: c.createdAt,
                updatedAt: c.updatedAt,
                judge: c.judgeId ? (jm.get(c.judgeId) || {uid: c.judgeId}) : null,
                judgeEmail: c.judgeId ? (jm.get(c.judgeId)?.email ?? null) : null,
                blockId: (c as unknown as {blockId?: string})?.blockId || undefined,
              },
            });
          }
          // Update allowed set after emit decision
          if (forThisJudge) allowedCategoryIds.add(ch.doc.id);
          else allowedCategoryIds.delete(ch.doc.id);
        });
      });
      unsubscribers.push(unCats);

      // Performances changes (host: full model; judge: minimal + serverNow)
      const unPerfs = perfsRef.onSnapshot((qs) => {
        qs.docChanges().forEach((ch) => {
          const p = ch.doc.data() as Performance;
          if (ch.type === "removed") {
            writeEvent(res, {event: "performance_deleted", data: {id: ch.doc.id}});
            return;
          }
          const evt = ch.type === "added" ? "performance_added" : "performance_updated";
          const now = Date.now();
          if (viewerIsHost) {
            writeEvent(res, {
              event: evt,
              data: {
                id: ch.doc.id,
                name: p.name,
                status: p.status,
                groupPasswordHash: p.groupPasswordHash,
                videoUrl: p.videoUrl ?? null,
                videoStartTs: p.videoStartTs ?? null,
                scheduledAt: ((p as any)?.scheduledAt as admin.firestore.Timestamp | undefined)?.toDate?.()?.toISOString?.() ?? null,
                startedAt: p.startedAt ?? null,
                evaluatedAt: p.evaluatedAt ?? null,
                released: !!p.released,
                scoringEnabled: (p as any)?.scoringEnabled,
                createdAt: p.createdAt,
                updatedAt: p.updatedAt,
                categoryId: (p as any)?.categoryId ?? null,
                order: (p as any)?.order ?? null,
                serverNow: now,
              },
            });
          } else {
            // Judge: minimal payload + serverNow
            writeEvent(res, {
              event: evt,
              data: {
                id: ch.doc.id,
                name: p.name,
                status: p.status,
                scheduledAt: ((p as any)?.scheduledAt as admin.firestore.Timestamp | undefined)?.toDate?.()?.toISOString?.() ?? null,
                startedAt: p.startedAt ?? null,
                scoringEnabled: (p as any)?.scoringEnabled,
                serverNow: now,
              },
            });
          }
        });
      });
      unsubscribers.push(unPerfs);
    } catch {
      writeEvent(res, {event: "error", data: {code: "SUBSCRIBE_ERROR"}});
      res.end();
      cleanup();
      return;
    }

    // Cleanup on close/aborted
    const onClose = async () => {
      try {
        unsubscribers.forEach((u) => u());
      } catch { /* ignore */ }
      try {
        clearInterval(heartbeat);
      } catch { /* ignore */ }
      if (presenceRefresh) {
        try {
          clearInterval(presenceRefresh);
        } catch { /* ignore */ }
      }
      // Delete presence doc
      try {
        await db.instance.collection(FIREBASE_COLLECTIONS.SSE_PRESENCE).doc(presenceDocId).delete();
      } catch { /* ignore */ }
      cleanup();
    };
    req.on("close", onClose);
    req.on("aborted", onClose);

    function cleanup() {
      try {
        const s = EventController.connectionJtis.get(key);
        if (s) {
          s.delete(jti);
          if (s.size === 0) EventController.connectionJtis.delete(key);
          else EventController.connectionJtis.set(key, s);
        }
      } catch { /* ignore */ }
    }
  };
}

export const eventController = new EventController();
