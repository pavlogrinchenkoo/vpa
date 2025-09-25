import {performancesCol, performanceDoc, serverTimestamp, scoresCol} from "../utils/firestore.js";
import type {Performance} from "../types/event.js";
import {AppError} from "../utils/errors.js";

export class PerformanceModel {
  async list(eventId: string, status?: Performance["status"]): Promise<Array<{id: string} & Performance>> {
    try {
      let q = performancesCol(eventId).orderBy("createdAt", "desc");
      if (status) {
        q = performancesCol(eventId).where("status", "==", status).orderBy("createdAt", "desc");
      }
      const snap = await q.get();
      return snap.docs.map((d) => ({id: d.id, ...(d.data() as Performance)}));
    } catch (error) {
      throw new AppError(`Failed to list performances: ${error}`, 500, "LIST_PERFORMANCES_ERROR");
    }
  }

  async get(eventId: string, performanceId: string): Promise<({id: string} & Performance) | null> {
    try {
      const ref = performanceDoc(eventId, performanceId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      return {id: ref.id, ...(snap.data() as Performance)};
    } catch (error) {
      throw new AppError(`Failed to get performance: ${error}`, 500, "GET_PERFORMANCE_ERROR");
    }
  }

  async create(eventId: string, data: Omit<Performance, "id" | "createdAt" | "updatedAt">): Promise<({id: string} & Performance)> {
    try {
      const ref = await performancesCol(eventId).add({
        ...data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const snap = await ref.get();
      return {id: ref.id, ...(snap.data() as Performance)};
    } catch (error) {
      throw new AppError(`Failed to create performance: ${error}`, 500, "CREATE_PERFORMANCE_ERROR");
    }
  }

  async update(eventId: string, performanceId: string, data: Partial<Omit<Performance, "id" | "createdAt" | "updatedAt">>): Promise<({id: string} & Performance) | null> {
    try {
      const ref = performanceDoc(eventId, performanceId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      await ref.update({...data, updatedAt: serverTimestamp()});
      const updated = await ref.get();
      return {id: ref.id, ...(updated.data() as Performance)};
    } catch (error) {
      throw new AppError(`Failed to update performance: ${error}`, 500, "UPDATE_PERFORMANCE_ERROR");
    }
  }

  async delete(eventId: string, performanceId: string): Promise<boolean> {
    try {
      const ref = performanceDoc(eventId, performanceId);
      const snap = await ref.get();
      if (!snap.exists) return false;
      // Delete scores subcollection docs first
      const scoresSnap = await scoresCol(eventId, performanceId).get();
      const batch = ref.firestore.batch();
      scoresSnap.docs.forEach((d) => batch.delete(d.ref));
      batch.delete(ref);
      await batch.commit();
      return true;
    } catch (error) {
      throw new AppError(`Failed to delete performance: ${error}`, 500, "DELETE_PERFORMANCE_ERROR");
    }
  }
}
