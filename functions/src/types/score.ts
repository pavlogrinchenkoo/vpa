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
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
};
