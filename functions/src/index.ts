// Load environment variables first, before any other imports
import dotenv from "dotenv";
dotenv.config();

import {setGlobalOptions} from "firebase-functions/v2";
import {onRequest} from "firebase-functions/v2/https";
import app from "./app.js";

// For local development
if (process.env.NODE_ENV !== "production") {
  const PORT = process.env.APP_PORT || 3000;
  const server = app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/health`);
  });
  // Extend keep-alive timeouts in dev to improve SSE stability
  try {
    // @ts-ignore Node HTTP server options
    server.keepAliveTimeout = 62000;
    // @ts-ignore Node HTTP server options
    server.headersTimeout = 65000;
  } catch {
    // ignore if the runtime does not expose these fields
  }
}

// Configure global runtime options (Gen2)
setGlobalOptions({
  region: process.env.FUNCTIONS_REGION || "us-central1",
  timeoutSeconds: 540,
  memory: "512MiB",
  minInstances: process.env.NODE_ENV === "production" ? 1 : 0,
});

// Export for Firebase Functions (Gen2)
export const api = onRequest(app);