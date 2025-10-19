import admin from "firebase-admin";
import {eventsCol, eventDoc, serverTimestamp} from "../utils/firestore.js";
import {db} from "../app.js";
import {AppError} from "../utils/errors.js";
import type {Event} from "../types/event.js";

export class EventModel {
  private get collection() { return eventsCol(); }

  async createEvent(hostId: string, data: {title: string; date: admin.firestore.Timestamp; public: boolean}): Promise<string> {
    try {
      const docRef = await this.collection.add({
        title: data.title,
        date: data.date,
        public: data.public,
        hostId,
        released: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return docRef.id;
    } catch (error) {
      throw new AppError(`Failed to create event: ${error}`, 500, "CREATE_EVENT_ERROR");
    }
  }

  async get(eventId: string): Promise<({id: string} & Event) | null> {
    try {
      const ref = eventDoc(eventId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      return {id: ref.id, ...(snap.data() as Event)};
    } catch (error) {
      throw new AppError(`Failed to get event: ${error}`, 500, "GET_EVENT_ERROR");
    }
  }

  async listSmall(opts: {uid?: string; q?: string; email?: string}): Promise<Array<{id: string; title: string; date: admin.firestore.Timestamp; public: boolean; released: boolean}>> {
    try {
      const {uid, q, email} = opts;
      // Firestore does not easily support OR across two different fields in all SDKs, so do two queries and merge.
      // Avoid requiring composite index by removing orderBy; we'll sort in memory later
      const publicSnap = await this.collection.where("public", "==", true).get();
      const publicItems = publicSnap.docs.map((d) => ({
        id: d.id,
        title: (d.data() as Event).title,
        date: (d.data() as Event).date,
        public: (d.data() as Event).public,
        released: (d.data() as Event).released,
      }));

      let ownItems: Array<{id: string; title: string; date: admin.firestore.Timestamp; public: boolean; released: boolean}> = [];
      if (uid) {
        // Avoid requiring composite index by removing orderBy; we'll sort in memory later
        const ownSnap = await this.collection.where("hostId", "==", uid).get();
        ownItems = ownSnap.docs.map((d) => ({
          id: d.id,
          title: (d.data() as Event).title,
          date: (d.data() as Event).date,
          public: (d.data() as Event).public,
          released: (d.data() as Event).released,
        }));
      }

      // Include events where the user is an assigned judge
      let judgeItems: Array<{id: string; title: string; date: admin.firestore.Timestamp; public: boolean; released: boolean}> = [];
      if (uid) {
        const judgeEventIds = new Set<string>();
        // A) categories by judgeId
        try {
          const catsSnap = await db.instance.collectionGroup("categories").where("judgeId", "==", uid).get();
          catsSnap.docs.forEach((d) => {
            const evId = d.ref.parent.parent?.id;
            if (evId) judgeEventIds.add(evId);
          });
        } catch (cgErr) {
          console.warn("[EventModel.listSmall] categories CG query failed, skipping judgeId path:", cgErr);
        }
        // A2) legacy categories by judgeEmail if present in older data
        if (email) {
          try {
            const catsByEmail = await db.instance.collectionGroup("categories").where("judgeEmail", "==", email).get();
            catsByEmail.docs.forEach((d) => {
              const evId = d.ref.parent.parent?.id;
              if (evId) judgeEventIds.add(evId);
            });
          } catch (cg2Err) {
            console.warn("[EventModel.listSmall] categories CG query by judgeEmail failed, skipping:", cg2Err);
          }
        }
        // B) scores by documentId (judge uid) — covers cases where judge evaluated without explicit category assignment
        try {
          const scoreSnap = await db.instance
            .collectionGroup("scores")
            .where(admin.firestore.FieldPath.documentId(), "==", uid)
            .get();
          scoreSnap.docs.forEach((d) => {
            // scores -> performance (doc) -> performances (col) -> event (doc)
            const evId = d.ref.parent.parent?.parent?.parent?.id;
            if (evId) judgeEventIds.add(evId);
          });
        } catch (sgErr) {
          console.warn("[EventModel.listSmall] scores CG query failed, skipping scores path:", sgErr);
        }
        if (judgeEventIds.size > 0) {
          const eventDocs = await Promise.all(Array.from(judgeEventIds).map(async (id) => {
            try {
              const ref = eventDoc(id);
              const snap = await ref.get();
              return snap.exists ? {id: ref.id, ...(snap.data() as Event)} : null;
            } catch {
              return null;
            }
          }));
          judgeItems = eventDocs.filter((v): v is ({id: string} & Event) => v !== null).map((ev) => ({
            id: ev.id,
            title: ev.title,
            date: ev.date,
            public: ev.public,
            released: ev.released,
          }));
        }
      }

      const merged = new Map<string, {id: string; title: string; date: admin.firestore.Timestamp; public: boolean; released: boolean}>();
      for (const it of [...publicItems, ...ownItems, ...judgeItems]) merged.set(it.id, it);

      let result = Array.from(merged.values());
      if (q && q.trim()) {
        const ql = q.trim().toLowerCase();
        result = result.filter((e) => e.title.toLowerCase().includes(ql));
      }
      // Already ordered by date desc per-query; we can sort again to be safe.
      result.sort((a, b) => b.date.toMillis() - a.date.toMillis());
      return result;
    } catch (error) {
      throw new AppError(`Failed to list events: ${error}`, 500, "LIST_EVENTS_ERROR");
    }
  }

  async update(
    eventId: string,
    data: Partial<Pick<Event, "title" | "date" | "public" | "settings">>
  ): Promise<({id: string} & Event) | null> {
    try {
      const ref = eventDoc(eventId);
      const snap = await ref.get();
      if (!snap.exists) return null;
      await ref.update({...data, updatedAt: serverTimestamp()});
      const updated = await ref.get();
      return {id: ref.id, ...(updated.data() as Event)};
    } catch (error) {
      throw new AppError(`Failed to update event: ${error}`, 500, "UPDATE_EVENT_ERROR");
    }
  }
}
