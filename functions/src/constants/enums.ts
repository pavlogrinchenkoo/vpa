/**
 * Application enums and constants
 * Centralized enums to avoid hardcoded values throughout the codebase
 */

/**
 * Venue radius options
 */
export const VENUE_RADIUS = {
  SMALL: "small",
  MEDIUM: "medium", 
  LARGE: "large",
} as const;

export type VenueRadius = typeof VENUE_RADIUS[keyof typeof VENUE_RADIUS];

/**
 * User roles within venues
 */
export const USER_ROLE = {
  ADMIN: "admin",
  MODERATOR: "moderator",
  OWNER: "owner",
  USER: "user",
} as const;

export type UserRole = typeof USER_ROLE[keyof typeof USER_ROLE];

/**
 * Venue types
 */
export const VENUE_TYPE = {
  PUBLIC: "public",
  PRIVATE: "private"
} as const;

export type VenueType = typeof VENUE_TYPE[keyof typeof VENUE_TYPE];

/**
 * Helper functions to get enum values as arrays for Zod validation
 */
export function getVenueRadiusValues(): [VenueRadius, ...VenueRadius[]] {
  const values = Object.values(VENUE_RADIUS);
  return [values[0], ...values.slice(1)];
}

export function getUserRoleValues(): [UserRole, ...UserRole[]] {
  const values = Object.values(USER_ROLE);
  return [values[0], ...values.slice(1)];
}

export function getVenueTypeValues(): [VenueType, ...VenueType[]] {
  const values = Object.values(VENUE_TYPE);
  return [values[0], ...values.slice(1)];
}