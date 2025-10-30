export const API_BASE =
  // Prefer explicit env vars. Support both names to match docs.
  ((): string => {
    // return "https://api-xs5c3pc6da-uc.a.run.app";
    const envBaseRaw = (process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_FUNCTIONS_BASE_URL || "").trim();
    if (envBaseRaw) return envBaseRaw.replace(/\/+$/, ""); // strip trailing slashes
    // Default by environment: production -> Cloud Run; local -> same-origin /api
    if (process.env.NODE_ENV === "production") {
      return "https://api-xs5c3pc6da-uc.a.run.app";
    }
    // Default to relative API path so Hosting/Next dev can proxy to backend
    return "/api";
  })();