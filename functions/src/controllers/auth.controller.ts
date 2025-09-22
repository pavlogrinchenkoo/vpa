import type {Request, Response} from "express";
import {z} from "zod";
import {firebaseService} from "../services/firebase.service.js";
import {getFirebaseClientConfig} from "../config/firebase.js";
import type {
  AuthTokensResponse,
} from "../types/auth.js";
import {AppError} from "../utils/errors.js";
import {withErrorHandling, createValidationOptions, createSimpleOptions} from "../utils/controller-wrapper.js";

// Email/password auth schemas
const signUpSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  displayName: z.string().min(1).max(100).optional(),
});

const signInSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});


export class AuthController {
  /**
   * POST /auth/sign-up
   * Create a user using email/password and return tokens
   */
  signUp = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {email, password, displayName} = req.body;

      const data = await firebaseService.signUpWithEmailPassword(email, password, displayName);

      const response: AuthTokensResponse = {
        accessToken: data.idToken,
        refreshToken: data.refreshToken,
        uid: data.localId,
        email: data.email,
        expiresIn: Number(data.expiresIn),
      };

      res.status(200).json(response);
    },
    createValidationOptions(
      signUpSchema,
      "AuthController.signUp",
      "Failed to sign up",
      "SIGN_UP_ERROR"
    )
  );

  /**
   * POST /auth/sign-in
   * Sign in via email/password and return tokens
   */
  signIn = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {email, password} = req.body;

      const data = await firebaseService.signInWithEmailPassword(email, password);

      const response: AuthTokensResponse = {
        accessToken: data.idToken,
        refreshToken: data.refreshToken,
        uid: data.localId,
        email: data.email,
        expiresIn: Number(data.expiresIn),
      };

      res.status(200).json(response);
    },
    createValidationOptions(
      signInSchema,
      "AuthController.signIn",
      "Failed to sign in",
      "SIGN_IN_ERROR"
    )
  );

  /**
   * POST /auth/refresh
   * Exchange refresh token for a new access (ID) token
   */
  refreshToken = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {refreshToken} = req.body;

      const data = await firebaseService.refreshIdToken(refreshToken);

      // Try to determine email from the new ID token; fall back to user lookup
      let email = "";
      try {
        const decoded = await firebaseService.verifyIdToken(data.id_token);
        email = (decoded as unknown as {email?: string}).email || "";
      } catch {
        // Decode failed; try fetching user by id
        try {
          const profile = await firebaseService.getUserByUid(data.user_id);
          email = profile.email || "";
        } catch {
          // ignore; email will remain empty
        }
      }

      const response: AuthTokensResponse = {
        accessToken: data.id_token,
        refreshToken: data.refresh_token,
        uid: data.user_id,
        email,
        expiresIn: Number(data.expires_in),
      };

      res.status(200).json(response);
    },
    createValidationOptions(
      refreshSchema,
      "AuthController.refreshToken",
      "Failed to refresh token",
      "REFRESH_TOKEN_ERROR"
    )
  );

  /**
   * POST /auth/logout
   * Revoke refresh tokens for the authenticated user
   */
  logout = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      // If user is authenticated, revoke their refresh tokens
      if (req.user?.uid) {
        try {
          await firebaseService.revokeRefreshTokens(req.user.uid);
        } catch (error) {
          // Log error but don't fail the logout process
          console.error("Failed to revoke tokens during logout:", error);
        }
      }

      const response = {
        success: true,
      };

      res.status(200).json(response);
    },
    createSimpleOptions(
      "AuthController.logout",
      "Failed to logout",
      "LOGOUT_ERROR"
    )
  );

  /**
   * GET /me
   * Get current user profile from session
   */
  getProfile = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      if (!req.user) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      res.status(200).json(req.user);
    },
    createSimpleOptions(
      "AuthController.getProfile",
      "Failed to get profile",
      "PROFILE_ERROR"
    )
  );

  /**
   * GET /auth/status
   * Check authentication status without requiring authentication
   */
  getAuthStatus = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const isAuthenticated = !!req.user;
      
      const response = {
        isAuthenticated,
        user: req.user || null,
      };

      res.status(200).json(response);
    },
    createSimpleOptions(
      "AuthController.getAuthStatus",
      "Failed to check auth status",
      "AUTH_STATUS_ERROR"
    )
  );

  /**
   * GET /auth/config
   * Get Firebase client configuration for frontend applications
   */
  getFirebaseConfig = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const firebaseConfig = getFirebaseClientConfig();
      
      res.status(200).json(firebaseConfig);
    },
    createSimpleOptions(
      "AuthController.getFirebaseConfig",
      "Failed to get Firebase configuration",
      "CONFIG_ERROR"
    )
  );
}

export const authController = new AuthController();