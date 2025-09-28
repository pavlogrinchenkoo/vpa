/**
 * Firebase Firestore collection names
 * Centralized constants to avoid hardcoded collection names throughout the codebase
 */
export const FIREBASE_COLLECTIONS = {
  USERS: "users",
  EVENTS: "events",
  VENUES: "venues",
  // SSE-related collections
  SSE_REVOCATIONS: "sse_revocations", // stores revoked token jtis (with TTL)
  SSE_TOKEN_ISSUE: "sse_token_issue", // per-minute token issuance counters
  SSE_PRESENCE: "sse_presence", // active SSE connections presence (best-effort)
} as const;

/**
 * Type for Firebase collection names
 */
export type FirebaseCollection = typeof FIREBASE_COLLECTIONS[keyof typeof FIREBASE_COLLECTIONS];