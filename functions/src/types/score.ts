import type admin from "firebase-admin";

export type ScoreItem = {
  categoryId: string;
  score: number; // 0..100 (we will weight by category.weight)
  comment?: string;
};

export type ScoreDoc = {
  judgeUid: string;
  items: ScoreItem[];
  total: number; // weighted total 0..100
  comment?: string;
  audio?: {
    path: string; // Firebase Storage path, e.g., events/{eventId}/performances/{performanceId}/judges/{uid}/comment.webm
    durationSec?: number;
    offsetMs?: number; // start offset relative to performance.startedAt (milliseconds)
    mime?: string;
    size?: number; // bytes
  };
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
};
