import admin from "firebase-admin";
import {AppError} from "../utils/errors.js";
import {resultDoc, resultsCol, serverTimestamp} from "../utils/firestore.js";
import type {PerformanceResultDoc} from "../types/results.js";

export class ResultsModel {
  // Upsert materialized performance result document under results/{performanceId}
  async upsert(eventId: string, performanceId: string, data: Omit<PerformanceResultDoc, "performanceId" | "computedAt"> & {computedAt?: admin.firestore.Timestamp}): Promise<({id: string} & PerformanceResultDoc)> {
    try {
      const ref = resultDoc(eventId, performanceId);
      const payload: PerformanceResultDoc = {
        performanceId,
        categories: data.categories ?? [],
        total: data.total,
        computedAt: data.computedAt ?? (serverTimestamp() as unknown as admin.firestore.Timestamp),
        ...(typeof data.blocks !== "undefined" ? { blocks: data.blocks } : {}),
        ...(typeof data.performanceName !== "undefined" ? { performanceName: data.performanceName } : {}),
        ...(typeof data.classification !== "undefined" ? { classification: data.classification } : {}),
      };
      await ref.set(payload, {merge: true});
      const snap = await ref.get();
      return {id: ref.id, ...(snap.data() as PerformanceResultDoc)};
    } catch (error) {
      throw new AppError(`Failed to upsert result: ${error}`, 500, "UPSERT_RESULT_ERROR");
    }
  }

  async getOne(eventId: string, performanceId: string): Promise<({id: string} & PerformanceResultDoc) | null> {
    try {
      const ref = resultDoc(eventId, performanceId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      return {id: ref.id, ...(snap.data() as PerformanceResultDoc)};
    } catch (error) {
      throw new AppError(`Failed to get result: ${error}`, 500, "GET_RESULT_ERROR");
    }
  }

  async list(eventId: string): Promise<Array<{id: string} & PerformanceResultDoc>> {
    try {
      const snap = await resultsCol(eventId).get();
      return snap.docs.map((d) => ({id: d.id, ...(d.data() as PerformanceResultDoc)}));
    } catch (error) {
      throw new AppError(`Failed to list results: ${error}`, 500, "LIST_RESULTS_ERROR");
    }
  }

  // Batch upsert multiple results in a single commit for idempotent recompute
  async upsertMany(eventId: string, docs: PerformanceResultDoc[]): Promise<number> {
    try {
      const batch = admin.firestore().batch();
      for (const doc of docs) {
        const ref = resultDoc(eventId, doc.performanceId);
        const payload: PerformanceResultDoc = {
          performanceId: doc.performanceId,
          categories: doc.categories ?? [],
          total: doc.total,
          computedAt: doc.computedAt ?? (serverTimestamp() as unknown as admin.firestore.Timestamp),
          ...(typeof doc.blocks !== "undefined" ? { blocks: doc.blocks } : {}),
        };
        batch.set(ref, payload, {merge: true});
      }
      await batch.commit();
      return docs.length;
    } catch (error) {
      throw new AppError(`Failed to batch upsert results: ${error}`, 500, "BATCH_UPSERT_RESULTS_ERROR");
    }
  }
}
