import admin from "firebase-admin";
import {scoresCol, scoreDoc, serverTimestamp} from "../utils/firestore.js";
import {CategoryModel} from "./categories.js";
import type {ScoreDoc, ScoreItem} from "../types/score.js";
import type {Category} from "../types/event.js";
import {AppError} from "../utils/errors.js";

type UpsertScoreData = Omit<ScoreDoc, "judgeUid" | "createdAt" | "updatedAt" | "total"> & {
  comment?: string | null;
  audio?: ScoreDoc["audio"] | null;
};

export class ScoreModel {
  private categoryModel = new CategoryModel();

  private computeTotal(items: ScoreItem[], categories: Array<{id: string} & Category>): number {
    const weightMap = new Map(categories.map((c) => [c.id, c.weight] as const));
    let sumW = 0;
    let sum = 0;
    for (const it of items) {
      const w = weightMap.get(it.categoryId) ?? 0;
      const s = Math.max(0, Math.min(100, it.score));
      if (w > 0) {
        sum += s * w;
        sumW += w;
      }
    }
    if (sumW <= 0) return 0;
    return sum / sumW; // keep 0..100 scale
  }

  async upsert(eventId: string, performanceId: string, judgeUid: string, data: UpsertScoreData): Promise<({id: string} & ScoreDoc)> {
    try {
      const cats = await this.categoryModel.list(eventId);
      const total = this.computeTotal(data.items ?? [], cats);
      const ref = scoreDoc(eventId, performanceId, judgeUid);
      const snap = await ref.get();
      if (!snap.exists) {
        const createData: Record<string, unknown> = {
          judgeUid,
          items: data.items ?? [],
          total,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (typeof data.comment !== "undefined") createData.comment = data.comment;
        if (typeof data.audio !== "undefined") createData.audio = data.audio;
        await ref.set(createData);
      } else {
        const updateData: Record<string, unknown> = {
          items: data.items ?? [],
          total,
          updatedAt: serverTimestamp(),
        };
        if (Object.prototype.hasOwnProperty.call(data, "comment")) {
          // allow null to explicitly clear, omit undefined
          if (data.comment === null) updateData["comment"] = admin.firestore.FieldValue.delete();
          else if (typeof data.comment !== "undefined") updateData["comment"] = data.comment;
        }
        if (Object.prototype.hasOwnProperty.call(data, "audio")) {
          if (data.audio === null) updateData["audio"] = admin.firestore.FieldValue.delete();
          else if (typeof data.audio !== "undefined") updateData["audio"] = data.audio;
        }
        await ref.update(updateData as admin.firestore.UpdateData<ScoreDoc>);
      }
      const saved = await ref.get();
      return {id: ref.id, ...(saved.data() as ScoreDoc)};
    } catch (error) {
      throw new AppError(`Failed to upsert score: ${error}`, 500, "UPSERT_SCORE_ERROR");
    }
  }

  async getOne(eventId: string, performanceId: string, judgeUid: string): Promise<({id: string} & ScoreDoc) | null> {
    try {
      const ref = scoreDoc(eventId, performanceId, judgeUid);
      const snap = await ref.get();
      if (!snap.exists) return null;
      return {id: ref.id, ...(snap.data() as ScoreDoc)};
    } catch (error) {
      throw new AppError(`Failed to get score: ${error}`, 500, "GET_SCORE_ERROR");
    }
  }

  async listAll(eventId: string, performanceId: string): Promise<Array<{id: string} & ScoreDoc>> {
    try {
      const snap = await scoresCol(eventId, performanceId).get();
      return snap.docs.map((d) => ({id: d.id, ...(d.data() as ScoreDoc)}));
    } catch (error) {
      throw new AppError(`Failed to list scores: ${error}`, 500, "LIST_SCORES_ERROR");
    }
  }

  async aggregate(eventId: string, performanceId: string): Promise<{count: number; avgTotal: number; perCategory: Array<{categoryId: string; avg: number; count: number}>}> {
    try {
      // const cats = await this.categoryModel.list(eventId);
      const scores = await this.listAll(eventId, performanceId);
      if (scores.length === 0) return {count: 0, avgTotal: 0, perCategory: []};

      const avgTotal = scores.reduce((acc, s) => acc + (s.total || 0), 0) / scores.length;

      const perCatMap = new Map<string, {sum: number; count: number}>();
      for (const s of scores) {
        for (const it of s.items) {
          // const w = cats.find((c) => c.id === it.categoryId)?.weight ?? 0;
          const sClamped = Math.max(0, Math.min(100, it.score));
          const current = perCatMap.get(it.categoryId) || {sum: 0, count: 0};
          // Store raw score (not weighted) per category; weighting applies to total only.
          perCatMap.set(it.categoryId, {sum: current.sum + sClamped, count: current.count + 1});
        }
      }
      const perCategory = Array.from(perCatMap.entries()).map(([categoryId, v]) => ({categoryId, avg: v.sum / v.count, count: v.count}));
      return {count: scores.length, avgTotal, perCategory};
    } catch (error) {
      throw new AppError(`Failed to aggregate scores: ${error}`, 500, "AGGREGATE_SCORES_ERROR");
    }
  }
}
