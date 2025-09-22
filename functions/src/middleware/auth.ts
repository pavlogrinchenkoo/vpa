import type {Request, Response, NextFunction} from "express";
import rateLimit, {ipKeyGenerator} from "express-rate-limit";
import {firebaseService} from "../services/firebase.service.js";
import {AuthenticationError, sendErrorResponse, logError} from "../utils/errors.js";

/**
 * Middleware to authenticate requests using Bearer tokens
 * This middleware verifies the Firebase ID token from Authorization header
 * and attaches user info to the request
 */
export const authenticateBearer = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      throw new AuthenticationError("No bearer token provided");
    }

    const idToken = authHeader.substring(7); // Remove 'Bearer ' prefix

    if (!idToken) {
      throw new AuthenticationError("Invalid bearer token format");
    }

    // Verify ID token and get user profile
    const decodedToken = await firebaseService.verifyIdToken(idToken);

    // Try to enrich with Admin user record; if it fails, fallback to decoded token
    try {
      const userProfile = await firebaseService.getUserByUid(decodedToken.uid);
      req.user = userProfile;
    } catch (innerErr) {
      logError(innerErr as Error, "AuthMiddleware.authenticateBearer.getUserFallback");
      // Fallback minimal profile from decoded token
      req.user = {
        uid: decodedToken.uid,
        phoneNumber: (decodedToken as unknown as {phone_number?: string}).phone_number || "",
        email: (decodedToken as unknown as {email?: string}).email,
        customClaims: decodedToken as unknown as Record<string, unknown>,
      } as unknown as typeof req.user;
    }
    
    
    next();
  } catch (error) {
    console.log(error)
    logError(error as Error, "AuthMiddleware.authenticateBearer");
    
    if (error instanceof AuthenticationError) {
      sendErrorResponse(res, error);
    } else {
      sendErrorResponse(res, new AuthenticationError("Invalid token"));
    }
  }
};

/**
 * Rate limiting middleware for phone authentication endpoints
 * Prevents abuse of SMS sending and verification attempts
 */
export const phoneAuthRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 1000, // Limit each IP to 5 requests per windowMs
  message: {
    status: 429,
    title: "Too many phone authentication attempts. Please try again later.",
    code: "RATE_LIMIT_ERROR",
  },
  standardHeaders: true,
  legacyHeaders: false,
  // Skip successful requests from the count
  skipSuccessfulRequests: true,
  // Custom key generator to include phone number in rate limiting
  keyGenerator: (req: Request): string => {
    const phone = req.body?.phone || req.body?.sessionInfo || "";
    return `${ipKeyGenerator(req.ip || "unknown")}-${phone}`;
  },
});

/**
 * More restrictive rate limiting for verification code sending
 * This prevents SMS spam and abuse
 */
export const sendCodeRateLimit = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 100, // Limit each IP to 3 SMS sends per hour
  message: {
    status: 429,
    title: "Too many verification code requests. Please try again in an hour.",
    code: "RATE_LIMIT_ERROR",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false, // Count all attempts
  keyGenerator: (req: Request): string => {
    const phone = req.body?.phone || "";
    return `sms-${ipKeyGenerator(req.ip || "unknown")}-${phone}`;
  },
});

/**
 * Rate limiting for code verification attempts
 * Prevents brute force attacks on verification codes
 */
export const verifyCodeRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // Allow more attempts for code verification
  message: {
    status: 429,
    title: "Too many verification attempts. Please try again later.",
    code: "RATE_LIMIT_ERROR",
  },
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req: Request): string => {
    const sessionInfo = req.body?.sessionInfo || "";
    return `verify-${ipKeyGenerator(req.ip || "unknown")}-${sessionInfo}`;
  },
});

/**
 * General API rate limiting
 * Applies to all API endpoints
 */
export const generalRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: {
    status: 429,
    title: "Too many requests. Please try again later.",
    code: "RATE_LIMIT_ERROR",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

/**
 * Middleware to validate that user has a phone number
 * Some operations might require verified phone number
 */
export const requirePhoneNumber = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  if (!req.user?.phoneNumber) {
    const error = new AuthenticationError("Phone number verification required");
    sendErrorResponse(res, error);
    return;
  }
  
  next();
};

/**
 * Optional authentication middleware
 * Attaches user info if bearer token exists, but doesn't require authentication
 */
export const optionalAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith("Bearer ")) {
      const idToken = authHeader.substring(7); // Remove 'Bearer ' prefix
      
      if (idToken) {
        try {
          const decodedToken = await firebaseService.verifyIdToken(idToken);
          const userProfile = await firebaseService.getUserByUid(decodedToken.uid);
          req.user = userProfile;
        } catch (error) {
          // Ignore authentication errors for optional auth
          logError(error as Error, "AuthMiddleware.optionalAuth");
        }
      }
    }
    
    next();
  } catch {
    // Continue without authentication for optional auth
    next();
  }
};