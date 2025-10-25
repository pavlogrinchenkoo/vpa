import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import admin from "firebase-admin";
import {initializeFirebaseAdmin, getFirestore} from "./config/firebase.js";
// import {generalRateLimit} from "./middleware/auth.js";
import authRoutes from "./routes/auth.js";
import userRoutes from "./routes/user.js";
import eventRoutes from "./routes/event.js";
import {specs, swaggerUi} from "./config/swagger.js";
import {AppError, sendErrorResponse, logError} from "./utils/errors.js";
import {getAllowedOrigins} from "./config/sse.js";

// Lazy initialization for Firebase Admin and Firestore
let _firebaseInitialized = false;
let _db: admin.firestore.Firestore | null = null;

const ensureFirebaseInitialized = () => {
  if (!_firebaseInitialized) {
    initializeFirebaseAdmin();
    _firebaseInitialized = true;
  }
};

// Export lazy-loaded Firestore database
export const db = {
  get instance(): admin.firestore.Firestore {
    if (!_db) {
      ensureFirebaseInitialized();
      _db = getFirestore();
    }
    return _db;
  }
};

// Create Express app
const app = express();

/**
 * Graceful shutdown toggle.
 * The HTTP server (in server.ts) will flip this flag to true before closing,
 * so new requests are rejected with 503 and keep-alive connections can drain.
 */
export const gracefulState = {isShuttingDown: false};

// Trust proxy for rate limiting and IP detection
app.set("trust proxy", 1);

// Security middleware
app.use(
  helmet({
    crossOriginResourcePolicy: {policy: "cross-origin"},
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"],
      },
    },
  })
);

// CORS configuration
const corsOptions = {
  origin: getAllowedOrigins(),
  credentials: false, // No cookies used with bearer tokens
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  // Let cors package reflect Access-Control-Request-Headers automatically
  // (prevents missing headers like accept-language, sec-ch-ua, etc.)
  // allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
  maxAge: 86400, // 24 hours
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
// Ensure preflight requests (OPTIONS) get proper CORS headers
app.options(/.*/, cors(corsOptions));

// General rate limiting disabled per request
// app.use(generalRateLimit);

// Logging
app.use(morgan(process.env.NODE_ENV === "production" ? "combined" : "dev"));

/**
 * Drain middleware.
 * When gracefulState.isShuttingDown === true, immediately respond 503 and
 * instruct clients/LB to close the connection.
 */
app.use((req: express.Request, res: express.Response, next: express.NextFunction): void => {
  // If shutting down, reject new requests and ask clients/LB to close keep-alive
  if (gracefulState.isShuttingDown) {
    res.setHeader("Connection", "close");   // use setHeader to avoid any type shadowing
    res.status(503).json({error: "Server is shutting down"});
    return; // early exit
  }

  // Proceed normally
  next();
});

// Body parsing middleware
app.use(express.json({limit: "10mb"}));
app.use(express.urlencoded({extended: true, limit: "10mb"}));

// Swagger Documentation
app.get("/api-docs/swagger.json", (_req, res) => {
  res.setHeader("Content-Type", "application/json");
  res.send(specs);
});

app.use(
  "/api-docs",
  swaggerUi.serve,
  swaggerUi.setup(specs, {
    explorer: true,
    customCss: ".swagger-ui .topbar { display: none }",
    customSiteTitle: "Jukebox Backend API Documentation",
    swaggerOptions: {url: "/api-docs/swagger.json"},
  })
);

// Routes
app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/events", eventRoutes);

/**
 * @swagger
 * /health:
 *   get:
 *     summary: Health check
 *     description: Check if the server is running and healthy
 *     tags: [System]
 *     responses:
 *       200:
 *         description: Server is healthy
 */
app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "healthy",
    timestamp: new Date().toISOString(),
    environment: process.env.NODE_ENV || "development",
  });
});

/**
 * @swagger
 * /:
 *   get:
 *     summary: API information
 *     description: Get basic information about the API and available endpoints
 *     tags: [System]
 *     responses:
 *       200:
 *         description: API information retrieved successfully
 */
app.get("/", (_req, res) => {
  res.status(200).json({
    name: "Firebase Phone Authentication API",
    version: "1.0.0",
    endpoints: {
      auth: {
        "POST /auth/phone/start": "Send verification code to phone",
        "POST /auth/phone/verify": "Verify SMS code and get Firebase tokens",
        "POST /auth/logout": "Revoke refresh tokens (requires bearer token)",
        "GET /auth/status": "Check authentication status",
        "GET /auth/me": "Get user profile (requires bearer token)",
      },
      users: {
        "POST /users": "Create new user account (registration)",
        "GET /users/me": "Get current user profile (requires bearer token)",
        "PUT /users/me": "Update current user profile (requires bearer token)",
        "DELETE /users/me": "Delete current user account (requires bearer token)",
        "GET /users": "Get all users",
        "GET /users/{id}": "Get user by ID",
        "PUT /users/{id}": "Update user by ID",
        "DELETE /users/{id}": "Delete user by ID",
      },
      health: "GET /health",
    },
    documentation: "See /api-docs for Swagger documentation",
  });
});

// 404 handler
app.use((_req, res) => {
  const error = new AppError("Route not found", 404, "NOT_FOUND");
  sendErrorResponse(res, error);
});

// Global error handling middleware
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  logError(err, "GlobalErrorHandler");

  if (err instanceof AppError) {
    sendErrorResponse(res, err);
  } else {
    const appError = new AppError(
      process.env.NODE_ENV === "production" ? "Internal server error" : err.message,
      500,
      "INTERNAL_ERROR",
      false
    );
    sendErrorResponse(res, appError);
  }
});

export default app;
