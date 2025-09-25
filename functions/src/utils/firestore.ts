import admin from "firebase-admin";
import {db} from "../app.js";
import {FIREBASE_COLLECTIONS} from "../constants/firebase.js";

// Timestamp helpers
export const serverTimestamp = () => admin.firestore.FieldValue.serverTimestamp();
export const toTimestamp = (d: Date | string | number): admin.firestore.Timestamp => {
  const dateObj = d instanceof Date ? d : new Date(d);
  return admin.firestore.Timestamp.fromDate(dateObj);
};

// Collection/doc path helpers
export const eventsCol = () => db.instance.collection(FIREBASE_COLLECTIONS.EVENTS);
export const eventDoc = (eventId: string) => eventsCol().doc(eventId);

export const categoriesCol = (eventId: string) => eventDoc(eventId).collection("categories");
export const categoryDoc = (eventId: string, categoryId: string) => categoriesCol(eventId).doc(categoryId);

export const performancesCol = (eventId: string) => eventDoc(eventId).collection("performances");
export const performanceDoc = (eventId: string, performanceId: string) => performancesCol(eventId).doc(performanceId);

export const scoresCol = (eventId: string, performanceId: string) => performanceDoc(eventId, performanceId).collection("scores");
export const scoreDoc = (eventId: string, performanceId: string, judgeUid: string) => scoresCol(eventId, performanceId).doc(judgeUid);

// Utils
export const normalizeWeight = (w: number): number => {
  if (!isFinite(w)) return 0;
  if (w > 1) return Math.max(0, Math.min(100, w)) / 100; // treat as percent 0..100
  return Math.max(0, Math.min(1, w)); // clamp 0..1
};
