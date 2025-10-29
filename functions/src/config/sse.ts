// src/config/sse.ts

/**
 * Centralized SSE configuration
 * Keeps non-secret runtime flags in one place for reuse by routes/controllers.
 */

const toInt = (v: string | undefined, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : d;
};

export const SSE_MAX_CONNECTIONS_PER_USER: number = toInt(process.env.SSE_MAX_CONNECTIONS_PER_USER, 10);
export const SSE_HEARTBEAT_MS: number = toInt(process.env.SSE_HEARTBEAT_MS, 25000);
// Presence document TTL in seconds; should be slightly above heartbeat to avoid false expirations
export const SSE_PRESENCE_TTL_SEC: number = toInt(process.env.SSE_PRESENCE_TTL_SEC, 45);

/**
 * Returns array of allowed origins for CORS.
 * Falls back to existing ALLOWED_ORIGINS if provided, otherwise common localhost dev hosts.
 */
export const getAllowedOrigins = (): string[] => {
  // Always allow override via env in any environment
  const raw = process.env.ALLOWED_ORIGINS?.trim();
  if (raw) return raw.split(",").map((s) => s.trim()).filter(Boolean);

  if (process.env.NODE_ENV === "production") {
    // Allow Firebase Hosting domains for this project
    return [
      "https://visual-performance-assessment.web.app",
      "https://visual-performance-assessment.firebasestorage.app",
    ];
  }
  return [
    "http://localhost:3000",
    "http://localhost:3001",
    "http://localhost:3002",
    "http://127.0.0.1:3000",
    "http://192.168.0.215:3001",
  ];
};

