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

// Samples storage (streamed slider values) as chunk documents to reduce write frequency
// Path: events/{eventId}/performances/{performanceId}/samples/{judgeUid}/chunks/{autoId}
export const samplesRootCol = (eventId: string, performanceId: string) => performanceDoc(eventId, performanceId).collection("samples");
export const samplesJudgeCol = (eventId: string, performanceId: string, judgeUid: string) => samplesRootCol(eventId, performanceId).doc(judgeUid).collection("chunks");

// Judge realtime status per performance (evaluating/micEnabled; online is derived from presence)
// Path: events/{eventId}/performances/{performanceId}/judgeStatus/{judgeUid}
export const judgeStatusCol = (eventId: string, performanceId: string) => performanceDoc(eventId, performanceId).collection("judgeStatus");
export const judgeStatusDoc = (eventId: string, performanceId: string, judgeUid: string) => judgeStatusCol(eventId, performanceId).doc(judgeUid);

// Judge ping notifications to host
// Path: events/{eventId}/performances/{performanceId}/pings/{autoId}
export const pingsCol = (eventId: string, performanceId: string) => performanceDoc(eventId, performanceId).collection("pings");

// Utils
export const normalizeWeight = (w: number): number => {
  if (!isFinite(w)) return 0;
  if (w > 1) return Math.max(0, Math.min(100, w)) / 100; // treat as percent 0..100
  return Math.max(0, Math.min(1, w)); // clamp 0..1
};
