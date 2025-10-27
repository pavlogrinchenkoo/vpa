import admin from "firebase-admin";

export type PerformanceStatus = "Pending" | "In Progress" | "Evaluated";

export interface Event {
  id?: string;
  title: string;
  date: admin.firestore.Timestamp;
  public: boolean;
  hostId: string;
  released: boolean;
  // Optional event-level settings
  settings?: {
    blocksEnabled?: boolean;
    tieBreakBlockId?: string | null;
  };
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
}

export interface Category {
  id?: string;
  name: string;
  color: string;
  weight: number; // store normalized 0..1
  judgeId: string | null; // uid or null
  // Required block reference
  blockId: string;
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
}

// Event block (e.g., Music or Visual). User-managed list under events/{eventId}/blocks
export interface Block {
  id?: string;
  name: string; // display name
  key: string;  // stable key, unique per event (e.g., "music", "visual")
  order: number; // ordering within the event
  color?: string | null; // optional color used in UI headers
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
  // Scheduled start time of the performance (used for ordering in Host/Judge views)
  scheduledAt?: admin.firestore.Timestamp | null;
  startedAt?: admin.firestore.Timestamp | null;
  evaluatedAt?: admin.firestore.Timestamp | null;
  released?: boolean;
  // Optional classification key for leaderboard sections
  classification?: string | null;
  // Optional location display (shown in leaderboard rows)
  location?: string | null;
  // When status is In Progress, whether scoring (graph samples) is enabled.
  // If false, judges can continue recording audio comments but cannot change the slider.
  scoringEnabled?: boolean;
  // When scoring is disabled, store the exact timestamp (server) to allow final buffered samples
  // with t <= scoringEndedAt to be accepted by the backend.
  scoringEndedAt?: admin.firestore.Timestamp | null;
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
}
