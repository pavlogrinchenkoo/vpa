import admin from "firebase-admin";
import { z } from "zod";

// Results document stored under events/{eventId}/results/{performanceId}
export interface ResultCategoryEntry {
  categoryId: string;
  categoryName: string;
  color: string;
  weight: number; // normalized 0..1
  // UI-friendly display (e.g., "25%"), optional in storage but recommended
  weightDisplay?: string;
  judgeId: string;
  // Back-compat: some clients used judgeName
  judgeName?: string | null;
  // Preferred: judge display name
  judgeDisplayName?: string | null;
  score: number; // final judge score 0..100
}

export interface PerformanceResultDoc {
  performanceId: string;
  performanceName?: string;
  classification?: string | null;
  categories: ResultCategoryEntry[];
  // Optional blocks if configured in event.settings
  blocks?: Record<string, number>;
  total: number; // weighted sum 0..100 (rounded to 2 decimals)
  computedAt: admin.firestore.Timestamp;
}

// Leaderboard document stored under events/{eventId}/leaderboard/{performanceId}
export interface LeaderboardDoc {
  // Doc ID equals performanceId (deterministic, idempotent)
  performanceId: string;
  performanceName: string;
  classification?: string | null;
  total: number;
  // Optional blocks if configured
  blocks?: Record<string, number>;
  // Optional placements per block (1-based ranks within each block)
  blockPlaces?: Record<string, number>;
  placeOverall: number;
  placeInClass?: number;
  released?: boolean;
  updatedAt?: admin.firestore.Timestamp;
}

// Zod schemas
export const ResultCategoryEntrySchema = z.object({
  categoryId: z.string(),
  categoryName: z.string(),
  color: z.string(),
  weight: z.number().min(0).max(1),
  judgeId: z.string(),
  judgeName: z.string().optional(),
  score: z.number().min(0).max(100),
});

export const PerformanceResultDocSchema = z.object({
  performanceId: z.string(),
  categories: z.array(ResultCategoryEntrySchema),
  blocks: z.record(z.string(), z.number().min(0).max(100)).optional(),
  total: z.number().min(0).max(100),
  computedAt: z.any(), // admin.firestore.Timestamp at runtime
});

export const LeaderboardDocSchema = z.object({
  performanceId: z.string(),
  performanceName: z.string(),
  classification: z.string().nullable().optional(),
  total: z.number().min(0).max(100),
  blocks: z.record(z.string(), z.number().min(0).max(100)).optional(),
  blockPlaces: z.record(z.string(), z.number().int().min(1)).optional(),
  placeOverall: z.number().int().min(1),
  placeInClass: z.number().int().min(1).optional(),
});

export type PerformanceResult = PerformanceResultDoc;
export type LeaderboardEntry = LeaderboardDoc;
