import type {Request, Response} from "express";
import {z} from "zod";
import {withErrorHandling, createValidationOptions} from "../utils/controller-wrapper.js";
import {AppError} from "../utils/errors.js";
import {EventModel} from "../models/events.js";
import {PerformanceModel} from "../models/performances.js";
import {CategoryModel} from "../models/categories.js";
import {assertStatus} from "../utils/assert.js";
import {samplesJudgeCol, serverTimestamp, judgeStatusDoc, judgeStatusCol, pingsCol} from "../utils/firestore.js";
import {verifySseAccess, isRevoked} from "../services/sseToken.service.js";
import {setSseHeaders, startHeartbeat, writeEvent} from "../utils/sse.js";
import admin from "firebase-admin";
import {db} from "../app.js";
import {FIREBASE_COLLECTIONS} from "../constants/firebase.js";

// DTOs
const sampleSchema = z.object({
  t: z.number().finite(),
  v: z.number().min(0).max(100),
});

// Accept either {samples:[{t,v}]} or an array of samples, or a single sample {t,v}
const postSamplesSchema = z.union([
  z.object({samples: z.array(sampleSchema).min(1).max(500)}),
  z.array(sampleSchema).min(1).max(500),
  sampleSchema,
]);

export class SamplesController {
  private eventModel = new EventModel();
  private perfModel = new PerformanceModel();
  private categoryModel = new CategoryModel();

  post = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as { eventId: string; performanceId: string };
      if (!eventId || !performanceId) throw new AppError("Missing eventId or performanceId", 400, "VALIDATION_ERROR");
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const uid = req.user.uid;

      // Normalize body into samples array
      type Sample = z.infer<typeof sampleSchema>;
      type SamplesInput = { samples: Sample[] } | Sample[] | Sample;
      const parsed = postSamplesSchema.parse(req.body ?? {}) as SamplesInput;
      const samples: Sample[] = Array.isArray(parsed)
        ? parsed
        : ("samples" in parsed ? parsed.samples : [parsed]);

      // Check event exists
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");

      // Check judge assignment: must have at least one category with judgeId == uid
      const cats = await this.categoryModel.list(eventId);
      if (!cats.some((c) => c.judgeId === uid)) {
        throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");
      }

      // Check performance exists and is In Progress
      const perf = await this.perfModel.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      assertStatus(perf, ["In Progress"]);
      // If scoring is disabled, accept only samples that were produced before the server-side end timestamp (with a small grace period)
      let accepted = samples;
      if ((perf as any)?.scoringEnabled === false) {
        const endedAtMs = (perf as any)?.scoringEndedAt?.toMillis?.() ?? null;
        if (!endedAtMs) {
          throw new AppError("Scoring has ended for this performance", 409, "SCORING_ENDED");
        }
        const graceMs = 3000; // allow client clock skew and network flush delay
        accepted = samples.filter((s) => Number.isFinite(s.t) && s.t <= endedAtMs + graceMs);
        if (accepted.length === 0) {
          throw new AppError("Scoring has ended for this performance", 409, "SCORING_ENDED");
        }
      }

      // Persist chunk under samples/{judgeUid}/chunks
      const col = samplesJudgeCol(eventId, performanceId, uid);
      const ref = await col.add({
        samples: accepted,
        count: accepted.length,
        createdAt: serverTimestamp(),
      });

      res.status(201).json({success: true, count: accepted.length, id: ref.id});
    },
    createValidationOptions(
      postSamplesSchema,
      "SamplesController.post",
      "Failed to ingest samples",
      "POST_SAMPLES_ERROR"
    )
  );

  getForHost = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as { eventId: string; performanceId: string };
      if (!eventId || !performanceId) throw new AppError("Missing eventId or performanceId", 400, "VALIDATION_ERROR");
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");

      // Ensure event and host
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      if (ev.hostId !== req.user.uid) throw new AppError("Host only", 403, "HOST_ONLY");

      // Ensure performance
      const perf = await this.perfModel.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      const startedAtMs = perf.startedAt && typeof (perf.startedAt as any).toMillis === "function"
        ? Number((perf.startedAt as any).toMillis())
        : null;

      // Fetch categories with assigned judges
      const cats = await this.categoryModel.list(eventId);
      const assigned = cats
        .filter((c) => !!c.judgeId)
        .map((c) => ({categoryId: String(c.id), judgeUid: String(c.judgeId), label: c.name, color: c.color}));

      // Helper: aggregate samples per second from startedAt
      type Pt = {t: number; v: number};
      const toSeries = async (judgeUid: string): Promise<Pt[]> => {
        if (!startedAtMs) return [];
        const chunksSnap = await samplesJudgeCol(eventId, performanceId, judgeUid).get();
        const all: Pt[] = [];
        chunksSnap.docs.forEach((d) => {
          const data = d.data() as {samples?: Pt[]};
          if (Array.isArray(data?.samples)) {
            for (const s of data.samples) if (s && Number.isFinite(s.t) && Number.isFinite(s.v)) all.push({t: s.t, v: s.v});
          }
        });
        if (all.length === 0) return [];
        all.sort((a, b) => a.t - b.t);
        const bySec = new Map<number, {v: number; ts: number}>();
        for (const s of all) {
          const sec = Math.floor((s.t - startedAtMs) / 1000);
          if (sec < 0) continue; // ignore pre-start
          const prev = bySec.get(sec);
          if (!prev || s.t >= prev.ts) bySec.set(sec, {v: s.v, ts: s.t});
        }
        return Array.from(bySec.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([t, {v}]) => ({t, v}));
      };

      const series = await Promise.all(
        assigned.map(async (c) => ({
          categoryId: c.categoryId,
          label: c.label,
          color: c.color,
          points: await toSeries(c.judgeUid),
        }))
      );

      res.status(200).json({startedAtMs, serverNowMs: Date.now(), series});
    },
    createValidationOptions(
      undefined,
      "SamplesController.getForHost",
      "Failed to get samples",
      "GET_SAMPLES_ERROR"
    )
  );

  // SSE stream for host: aggregated samples and judge statuses (online/evaluating/micEnabled)
  streamForHost = async (req: Request, res: Response): Promise<void> => {
    const {eventId, performanceId} = req.params as { eventId: string; performanceId: string };
    const access = (req.query?.access as string | undefined) || "";
    if (!eventId || !performanceId) {
      res.status(400).json({error: "Missing eventId or performanceId"});
      return;
    }
    if (!access) {
      res.status(401).json({error: "Missing access token"});
      return;
    }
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

    // Host-only
    const ev = await this.eventModel.get(eventId);
    if (!ev) {
      res.status(404).json({error: "Event not found"});
      return;
    }
    if (ev.hostId !== payload.sub) {
      res.status(403).json({error: "Host only"});
      return;
    }

    const perf = await this.perfModel.get(eventId, performanceId);
    if (!perf) {
      res.status(404).json({error: "Performance not found"});
      return;
    }
    const startedAtMs = perf.startedAt && typeof (perf.startedAt as any).toMillis === "function"
      ? Number((perf.startedAt as any).toMillis())
      : null;

    setSseHeaders(res);
    const heartbeat = startHeartbeat(res, 15000);

    // Track assigned categories and judge mappings
    type Assigned = {categoryId: string; judgeUid: string; label: string; color: string};
    let assigned: Assigned[] = (await this.categoryModel.list(eventId))
      .filter((c) => !!c.judgeId)
      .map((c) => ({categoryId: String(c.id), judgeUid: String(c.judgeId), label: c.name, color: c.color}));

    // Helper aggregation
    type Pt = {t: number; v: number};
    const toSeries = async (judgeUid: string): Promise<Pt[]> => {
      if (!startedAtMs) return [];
      const chunksSnap = await samplesJudgeCol(eventId, performanceId, judgeUid).get();
      const all: Pt[] = [];
      chunksSnap.docs.forEach((d) => {
        const data = d.data() as {samples?: Pt[]};
        if (Array.isArray(data?.samples)) {
          for (const s of data.samples) if (s && Number.isFinite(s.t) && Number.isFinite(s.v)) all.push({t: s.t, v: s.v});
        }
      });
      if (all.length === 0) return [];
      all.sort((a, b) => a.t - b.t);
      const bySec = new Map<number, {v: number; ts: number}>();
      for (const s of all) {
        const sec = Math.floor((s.t - startedAtMs) / 1000);
        if (sec < 0) continue;
        const prev = bySec.get(sec);
        if (!prev || s.t >= prev.ts) bySec.set(sec, {v: s.v, ts: s.t});
      }
      return Array.from(bySec.entries()).sort((a, b) => a[0] - b[0]).map(([t, {v}]) => ({t, v}));
    };

    // Initial snapshot
    const initialSeries = await Promise.all(
      assigned.map(async (c) => ({
        categoryId: c.categoryId,
        label: c.label,
        color: c.color,
        points: await toSeries(c.judgeUid),
      }))
    );
    writeEvent(res, {event: "initial_snapshot", data: {startedAtMs, serverNowMs: Date.now(), series: initialSeries}});

    // Keep track of which seconds we already sent per judge
    const sentSeconds = new Map<string, Set<number>>(); // key: judgeUid
    assigned.forEach((a) => sentSeconds.set(a.judgeUid, new Set((initialSeries.find((s) => s.categoryId === a.categoryId)?.points || []).map((p) => p.t))));

    // Samples listeners per judge
    const chunksUnsubs = new Map<string, () => void>();
    const ensureJudgeListener = (a: Assigned) => {
      if (chunksUnsubs.has(a.judgeUid)) return;
      const un = samplesJudgeCol(eventId, performanceId, a.judgeUid).onSnapshot(async () => {
        if (!startedAtMs) return;
        const pts = await toSeries(a.judgeUid);
        const seen = sentSeconds.get(a.judgeUid) || new Set<number>();
        const newly = pts.filter((p) => !seen.has(p.t));
        if (newly.length > 0) {
          newly.forEach((p) => seen.add(p.t));
          sentSeconds.set(a.judgeUid, seen);
          writeEvent(res, {event: "samples_upserted", data: {categoryId: a.categoryId, points: newly}});
        }
      });
      chunksUnsubs.set(a.judgeUid, un);
    };
    assigned.forEach(ensureJudgeListener);

    // Judge status (evaluating/micEnabled) listener
    const statusUnsub = judgeStatusCol(eventId, performanceId).onSnapshot((qs) => {
      qs.docChanges().forEach((ch) => {
        const uid = ch.doc.id;
        const a = assigned.find((x) => x.judgeUid === uid);
        if (!a) return;
        const d = ch.doc.data() as {evaluating?: boolean; micEnabled?: boolean; updatedAt?: admin.firestore.Timestamp};
        const evaluating = !!d?.evaluating;
        const micEnabled = !!d?.micEnabled;
        const updatedAt = d?.updatedAt?.toMillis?.() ?? Date.now();
        const online = onlineUids.has(uid);
        writeEvent(res, {event: "judge_status", data: {categoryId: a.categoryId, online, evaluating, micEnabled, updatedAt}});
      });
    });

    // Pings: stream judge pings to host
    const pingsUnsub = pingsCol(eventId, performanceId)
      .orderBy("createdAt", "desc")
      .limit(20)
      .onSnapshot((qs) => {
        qs.docChanges().forEach((ch) => {
          if (ch.type !== "added") return;
          const d = ch.doc.data() as {categoryId?: string; label?: string; color?: string; createdAt?: admin.firestore.Timestamp};
          const payload = {
            categoryId: d?.categoryId || null,
            label: d?.label || "",
            color: d?.color || undefined,
            createdAtMs: d?.createdAt?.toMillis?.() ?? Date.now(),
          };
          writeEvent(res, {event: "judge_ping", data: payload});
        });
      });

    // Presence listener to derive online status
    const onlineUids = new Set<string>();
    const presenceUnsub = db.instance.collection(FIREBASE_COLLECTIONS.SSE_PRESENCE)
      .where("eventId", "==", eventId)
      .onSnapshot((qs) => {
        // Rebuild current online set for this event
        const nowTs = admin.firestore.Timestamp.now();
        const next = new Set<string>();
        qs.docs.forEach((d) => {
          const data = d.data() as {uid?: string; expiresAt?: admin.firestore.Timestamp};
          if (!data?.uid) return;
          const exp = data.expiresAt;
          if (exp && exp.toMillis() > nowTs.toMillis()) next.add(data.uid);
        });
        // Compare and emit updates per assigned judge
        assigned.forEach((a) => {
          const was = onlineUids.has(a.judgeUid);
          const is = next.has(a.judgeUid);
          if (was !== is) {
            if (was) onlineUids.delete(a.judgeUid); else onlineUids.add(a.judgeUid);
            writeEvent(res, {event: "judge_status", data: {categoryId: a.categoryId, online: is}});
          }
        });
        // Replace set
        onlineUids.clear();
        next.forEach((u) => onlineUids.add(u));
      });

    // Categories listener to adjust assigned judges dynamically
    const catsUnsub = db.instance.collection(`${FIREBASE_COLLECTIONS.EVENTS}/${eventId}/categories`).onSnapshot((qs) => {
      const nextAssigned: Assigned[] = qs.docs
        .map((d) => ({id: d.id, ...(d.data() as {name: string; color: string; judgeId?: string | null})}))
        .filter((c) => !!c.judgeId)
        .map((c) => ({categoryId: c.id, judgeUid: String(c.judgeId), label: c.name, color: c.color}));
      // Add listeners for new judges
      nextAssigned.forEach((a) => {
        if (!assigned.find((x) => x.categoryId === a.categoryId)) {
          ensureJudgeListener(a);
        }
      });
      assigned = nextAssigned;
    });

    // Cleanup on close
    const cleanup = () => {
      try { clearInterval(heartbeat as any); } catch {}
      try { statusUnsub(); } catch {}
      try { pingsUnsub(); } catch {}
      try { presenceUnsub(); } catch {}
      try { catsUnsub(); } catch {}
      try { chunksUnsubs.forEach((u) => u()); } catch {}
    };
    req.on("close", cleanup);
    req.on("aborted", cleanup);
  };

  // Judge updates evaluating/micEnabled for a performance
  postJudgeStatus = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as { eventId: string; performanceId: string };
      if (!eventId || !performanceId) throw new AppError("Missing eventId or performanceId", 400, "VALIDATION_ERROR");
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const uid = req.user.uid;

      const bodySchema = z.object({
        evaluating: z.boolean(),
        micEnabled: z.boolean(),
      });
      const body = bodySchema.parse(req.body ?? {});

      // Check assignment and status
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const cats = await this.categoryModel.list(eventId);
      if (!cats.some((c) => c.judgeId === uid)) {
        throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");
      }
      const perf = await this.perfModel.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      assertStatus(perf, ["In Progress"]);

      await judgeStatusDoc(eventId, performanceId, uid).set({
        evaluating: body.evaluating,
        micEnabled: body.micEnabled,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      }, {merge: true});

      res.status(200).json({success: true});
    },
    createValidationOptions(
      undefined,
      "SamplesController.postJudgeStatus",
      "Failed to update judge status",
      "POST_JUDGE_STATUS_ERROR"
    )
  );

  // Judge sends a ping to host (during In Progress)
  postJudgePing = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {eventId, performanceId} = req.params as { eventId: string; performanceId: string };
      if (!eventId || !performanceId) throw new AppError("Missing eventId or performanceId", 400, "VALIDATION_ERROR");
      if (!req.user?.uid) throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      const uid = req.user.uid;

      // Ensure judge is assigned and performance is in progress
      const ev = await this.eventModel.get(eventId);
      if (!ev) throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
      const cats = await this.categoryModel.list(eventId);
      const myCat = cats.find((c) => c.judgeId === uid) || null;
      if (!myCat) throw new AppError("You are not an assigned judge for this event", 403, "NOT_ASSIGNED_JUDGE");
      const perf = await this.perfModel.get(eventId, performanceId);
      if (!perf) throw new AppError("Performance not found", 404, "PERFORMANCE_NOT_FOUND");
      assertStatus(perf, ["In Progress"]);

      await pingsCol(eventId, performanceId).add({
        judgeUid: uid,
        categoryId: String(myCat.id),
        label: myCat.name,
        color: myCat.color,
        createdAt: serverTimestamp(),
      });

      res.status(201).json({success: true});
    },
    createValidationOptions(
      undefined,
      "SamplesController.postJudgePing",
      "Failed to send ping",
      "POST_JUDGE_PING_ERROR"
    )
  );
}

export const samplesController = new SamplesController();
