import type {Request, Response, NextFunction} from "express";
import {verifyGroupAccess} from "../services/token.service.js";
import {AppError, sendErrorResponse, logError} from "../utils/errors.js";

/**
 * Middleware to verify participant group-access token.
 * Accepts either Authorization: Bearer <token> header or ?access= query param.
 * Ensures token matches path params eventId/performanceId.
 */
export async function participantAccess(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization || "";
    const bearer = authHeader.startsWith("Bearer ") ? authHeader.substring(7) : undefined;
    const queryToken = typeof req.query.access === "string" ? req.query.access : undefined;
    const token = bearer || queryToken;
    if (!token) {
      throw new AppError("Missing access token", 401, "expired_token");
    }
    const payload = verifyGroupAccess(token);
    if (!payload) {
      throw new AppError("Invalid or expired token", 401, "expired_token");
    }
    const {eventId, performanceId} = req.params as {eventId: string; performanceId: string};
    if (!eventId || !performanceId) {
      throw new AppError("Missing route params", 400, "validation_error");
    }
    if (payload.eventId !== eventId || payload.performanceId !== performanceId) {
      throw new AppError("Forbidden: audience mismatch", 403, "forbidden");
    }
    // Attach minimal participant role context if needed in future
    (req as any).participant = {role: payload.role};
    next();
  } catch (error) {
    logError(error as Error, "participantAccess");
    if (error instanceof AppError) return sendErrorResponse(res, error);
    return sendErrorResponse(res, new AppError("Invalid token", 401, "expired_token"));
  }
}
