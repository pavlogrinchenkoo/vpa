import admin from "firebase-admin";

export type PerformanceStatus = "Pending" | "In Progress" | "Evaluated";

export interface Event {
  id?: string;
  title: string;
  date: admin.firestore.Timestamp;
  public: boolean;
  hostId: string;
  released: boolean;
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
}

export interface Category {
  id?: string;
  name: string;
  color: string;
  weight: number; // store normalized 0..1
  judgeId: string | null; // uid or null
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
}

export interface Performance {
  id?: string;
  name: string;
  status: PerformanceStatus;
  groupPasswordHash: string;
  videoUrl?: string | null;
  videoStartTs?: number | null;
  startedAt?: admin.firestore.Timestamp | null;
  evaluatedAt?: admin.firestore.Timestamp | null;
  released?: boolean;
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
}
