export const API_BASE =
  // Prefer explicit env vars. Support both names to match docs.
  ((): string => {
    const envBase = (process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_FUNCTIONS_BASE_URL || "").trim();
    if (envBase) return envBase.replace(/\/+$/, ""); // strip trailing slashes
    if (typeof window !== "undefined" && typeof window.location !== "undefined") {
      // Fallback to current origin in browser
      return window.location.origin.replace(/\/+$/, "");
    }
    // Node/SSR fallback
    return "http://localhost:3000";
  })();