// Load environment variables first, before any other imports
import dotenv from "dotenv";
dotenv.config();

import * as functions from "firebase-functions";
import app from "./app.js";

// For local development
if (process.env.NODE_ENV !== "production") {
  const PORT = process.env.APP_PORT || 3000;
  app.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
    console.log(`Health check: http://localhost:${PORT}/health`);
  });
}

// Export for Firebase Functions
export const api = functions.https.onRequest(app);