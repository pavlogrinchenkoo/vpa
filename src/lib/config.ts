export const API_BASE =
  // Prefer explicit env vars. Support both names to match docs.
  ((): string => {
    // return "https://api-xs5c3pc6da-uc.a.run.app/"
    const envBase = (process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_FUNCTIONS_BASE_URL || "").trim();
    if (envBase) return envBase.replace(/\/+$/, ""); // strip trailing slashes
    // Default to relative API path so Hosting rewrite proxies to Functions
    return "/api";
  })();