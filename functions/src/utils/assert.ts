import {eventDoc} from "./firestore.js";
import {AppError} from "./errors.js";
import type {PerformanceStatus, Performance} from "../types/event.js";

/**
 * Ensure the caller is the host of the event.
 * Throws AppError(404) if event doesn't exist, AppError(403) if uid != hostId.
 */
export const assertHost = async (eventId: string, uid: string): Promise<void> => {
  const snap = await eventDoc(eventId).get();
  if (!snap.exists) {
    throw new AppError("Event not found", 404, "EVENT_NOT_FOUND");
  }
  const data = snap.data() as { hostId?: string } | undefined;
  if (!data?.hostId) {
    throw new AppError("Event host is not set", 500, "EVENT_HOST_MISSING");
  }
  if (data.hostId !== uid) {
    throw new AppError("Only the host can perform this action", 403, "HOST_ONLY");
  }
};

/**
 * Ensure the performance status is one of the allowed states.
 * Throws AppError(409) if current status is not allowed.
 */
export const assertStatus = (
  perf: Pick<Performance, "status">,
  allowed: PerformanceStatus[]
): void => {
  if (!allowed.includes(perf.status)) {
    throw new AppError(
      `Invalid status: ${perf.status}. Allowed: ${allowed.join(", ")}`,
      409,
      "INVALID_STATUS"
    );
  }
};
