// server.ts
import http from "http";
import type {Socket} from "node:net";
import admin from "firebase-admin";
import app, {gracefulState} from "./app.js";
import {queueSync} from "./services/queue-sync.service.js";

const PORT = Number(process.env.PORT || 3000);
const FORCE_EXIT_MS = Number(process.env.FORCE_EXIT_MS || 15000);

// Create HTTP server so we can close() it during shutdown
const server = http.createServer(app);

// Slightly extend timeouts to play nice with load balancers and keep-alive
server.keepAliveTimeout = 65_000; // should be > LB idleTimeout
server.headersTimeout = 66_000;
server.requestTimeout = 30_000;

const sockets = new Set<Socket>();
server.on("connection", (socket: Socket) => {
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
});

// Start listening
server.listen(PORT, () => {
  console.log(`[server] listening on ${PORT}`);
});

// Centralized graceful shutdown
async function gracefulShutdown(reason: string) {
  console.log(`[shutdown] ${reason}: start draining...`);

  try {
    // 1) Tell app to refuse new work and let LB drop us from rotation
    gracefulState.isShuttingDown = true;

    // 2) Stop background pollers (Spotify queue sync)
    queueSync.stopAll();

    // 3) Stop accepting new connections and wait for in-flight requests to finish
    const closeServer = new Promise<void>((resolve) => server.close(() => resolve()));

    // 4) Safety timer: after N ms, forcibly destroy any hanging sockets
    const forceTimer = setTimeout(() => {
      console.warn(`[shutdown] force closing ${sockets.size} sockets after ${FORCE_EXIT_MS}ms`);
      for (const s of sockets) s.destroy();
    }, FORCE_EXIT_MS);

    await closeServer;
    clearTimeout(forceTimer);

    // 5) Close Firebase Admin (if it was initialized)
    try {
      // If Firebase Admin was initialized, delete the default app
      if (admin.apps.length > 0) {
        await admin.app().delete();
        console.log("[shutdown] firebase admin app deleted");
      }
    } catch (e) {
      console.warn("[shutdown] firebase admin delete failed:", e);
    }

    console.log("[shutdown] completed cleanly. Exit 0");
    process.exit(0);
  } catch (err) {
    console.error("[shutdown] error during cleanup:", err);
    process.exit(1);
  }
}

// Handle termination signals
process.once("SIGTERM", () => void gracefulShutdown("SIGTERM"));
process.once("SIGINT", () => void gracefulShutdown("SIGINT"));

// Extra safety: log unexpected errors instead of hard-crashing immediately
process.on("unhandledRejection", (r) => {
  console.error("[unhandledRejection]", r);
});
process.on("uncaughtException", (e) => {
  console.error("[uncaughtException]", e);
  // Optional: attempt graceful shutdown, or exit(1) directly
  void gracefulShutdown("uncaughtException");
});