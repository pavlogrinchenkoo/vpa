import admin from "firebase-admin";
import {eventsCol, eventDoc, serverTimestamp} from "../utils/firestore.js";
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

  async listSmall(opts: {uid?: string; q?: string}): Promise<Array<{id: string; title: string; date: admin.firestore.Timestamp; public: boolean; released: boolean}>> {
    try {
      const {uid, q} = opts;
      // Firestore does not easily support OR across two different fields in all SDKs, so do two queries and merge.
      const publicSnap = await this.collection.where("public", "==", true).orderBy("date", "desc").get();
      const publicItems = publicSnap.docs.map((d) => ({
        id: d.id,
        title: (d.data() as Event).title,
        date: (d.data() as Event).date,
        public: (d.data() as Event).public,
        released: (d.data() as Event).released,
      }));

      let ownItems: Array<{id: string; title: string; date: admin.firestore.Timestamp; public: boolean; released: boolean}> = [];
      if (uid) {
        const ownSnap = await this.collection.where("hostId", "==", uid).orderBy("date", "desc").get();
        ownItems = ownSnap.docs.map((d) => ({
          id: d.id,
          title: (d.data() as Event).title,
          date: (d.data() as Event).date,
          public: (d.data() as Event).public,
          released: (d.data() as Event).released,
        }));
      }

      const merged = new Map<string, {id: string; title: string; date: admin.firestore.Timestamp; public: boolean; released: boolean}>();
      for (const it of [...publicItems, ...ownItems]) merged.set(it.id, it);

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
