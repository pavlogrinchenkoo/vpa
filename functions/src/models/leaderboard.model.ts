import admin from "firebase-admin";
import {AppError} from "../utils/errors.js";
import {leaderboardCol, leaderboardDoc} from "../utils/firestore.js";
import type {LeaderboardDoc} from "../types/results.js";

export class LeaderboardModel {
  // Upsert leaderboard document under leaderboard/{performanceId}
  async upsert(eventId: string, performanceId: string, data: Omit<LeaderboardDoc, "performanceId">): Promise<({id: string} & LeaderboardDoc)> {
    try {
      const ref = leaderboardDoc(eventId, performanceId);
      const payload: LeaderboardDoc = {
        performanceId,
        performanceName: data.performanceName,
        classification: typeof data.classification === "undefined" ? null : data.classification,
        total: data.total,
        placeOverall: data.placeOverall,
        ...(typeof data.placeInClass !== "undefined" ? { placeInClass: data.placeInClass } : {}),
        ...(typeof data.blocks !== "undefined" ? { blocks: data.blocks } : {}),
        ...(typeof data.blockPlaces !== "undefined" ? { blockPlaces: data.blockPlaces } : {}),
      };
      await ref.set(payload, {merge: true});
      const snap = await ref.get();
      return {id: ref.id, ...(snap.data() as LeaderboardDoc)};
    } catch (error) {
      throw new AppError(`Failed to upsert leaderboard: ${error}`, 500, "UPSERT_LEADERBOARD_ERROR");
    }
  }

  async getOne(eventId: string, performanceId: string): Promise<({id: string} & LeaderboardDoc) | null> {
    try {
      const ref = leaderboardDoc(eventId, performanceId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      return {id: ref.id, ...(snap.data() as LeaderboardDoc)};
    } catch (error) {
      throw new AppError(`Failed to get leaderboard entry: ${error}`, 500, "GET_LEADERBOARD_ERROR");
    }
  }

  async listAll(eventId: string, limit?: number): Promise<Array<{id: string} & LeaderboardDoc>> {
    try {
      let q = leaderboardCol(eventId).orderBy("total", "desc");
      if (typeof limit === "number" && limit > 0) q = q.limit(limit);
      const snap = await q.get();
      return snap.docs.map((d) => ({id: d.id, ...(d.data() as LeaderboardDoc)}));
    } catch (error) {
      throw new AppError(`Failed to list leaderboard: ${error}`, 500, "LIST_LEADERBOARD_ERROR");
    }
  }

  async listByClassification(eventId: string, classification: string, limit?: number): Promise<Array<{id: string} & LeaderboardDoc>> {
    try {
      let q = leaderboardCol(eventId)
        .where("classification", "==", classification)
        .orderBy("total", "desc");
      if (typeof limit === "number" && limit > 0) q = q.limit(limit);
      const snap = await q.get();
      return snap.docs.map((d) => ({id: d.id, ...(d.data() as LeaderboardDoc)}));
    } catch (error) {
      throw new AppError(`Failed to list leaderboard by classification: ${error}`, 500, "LIST_LEADERBOARD_CLASS_ERROR");
    }
  }

  // Batch upsert many leaderboard entries at once
  async upsertMany(eventId: string, docs: LeaderboardDoc[]): Promise<number> {
    try {
      const batch = admin.firestore().batch();
      for (const doc of docs) {
        const ref = leaderboardDoc(eventId, doc.performanceId);
        const payload: LeaderboardDoc = {
          performanceId: doc.performanceId,
          performanceName: doc.performanceName,
          classification: typeof doc.classification === "undefined" ? null : doc.classification,
          total: doc.total,
          placeOverall: doc.placeOverall,
          ...(typeof doc.placeInClass !== "undefined" ? { placeInClass: doc.placeInClass } : {}),
          ...(typeof doc.blocks !== "undefined" ? { blocks: doc.blocks } : {}),
          ...(typeof doc.blockPlaces !== "undefined" ? { blockPlaces: doc.blockPlaces } : {}),
        };
        batch.set(ref, payload, {merge: true});
      }
      await batch.commit();
      return docs.length;
    } catch (error) {
      throw new AppError(`Failed to batch upsert leaderboard: ${error}`, 500, "BATCH_UPSERT_LEADERBOARD_ERROR");
    }
  }
}
