/**
 * Firebase Firestore collection names
 * Centralized constants to avoid hardcoded collection names throughout the codebase
 */
export const FIREBASE_COLLECTIONS = {
  USERS: "users",
  EVENTS: "events",
  VENUES: "venues",
} as const;

/**
 * Type for Firebase collection names
 */
export type FirebaseCollection = typeof FIREBASE_COLLECTIONS[keyof typeof FIREBASE_COLLECTIONS];