import {Router} from "express";
import {authController} from "../controllers/auth.controller.js";
import {
  authenticateBearer,
  optionalAuth,
} from "../middleware/auth.js";

const router = Router();

/**
 * @swagger
 * /auth/sign-up:
 *   post:
 *     summary: Sign up with email and password
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *               displayName:
 *                 type: string
 *     responses:
 *       200:
 *         description: Signed up successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 access: {type: string}
 *                 refresh: {type: string}
 *                 uid: {type: string}
 *                 email: {type: string}
 */
router.post("/sign-up", authController.signUp);

/**
 * @swagger
 * /auth/sign-in:
 *   post:
 *     summary: Sign in with email and password
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email:
 *                 type: string
 *                 format: email
 *               password:
 *                 type: string
 *     responses:
 *       200:
 *         description: Signed in successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 access: {type: string}
 *                 refresh: {type: string}
 *                 uid: {type: string}
 *                 email: {type: string}
 */
router.post("/sign-in", authController.signIn);

/**
 * @swagger
 * /auth/refresh:
 *   post:
 *     summary: Refresh access token using refresh token
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [refreshToken]
 *             properties:
 *               refreshToken:
 *                 type: string
 *     responses:
 *       200:
 *         description: Token refreshed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 access: {type: string}
 *                 refresh: {type: string}
 *                 uid: {type: string}
 *                 email: {type: string}
 */
router.post("/refresh", authController.refreshToken);

/**
 * @swagger
 * /auth/logout:
 *   post:
 *     summary: Revoke refresh tokens
 *     description: Revoke all refresh tokens for the authenticated user. 
 *       Requires valid bearer token.
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Tokens revoked successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       401:
 *         description: Unauthorized - invalid or missing token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.post("/logout", optionalAuth, authController.logout);

/**
 * @swagger
 * /auth/status:
 *   get:
 *     summary: Check authentication status
 *     description: Check if the user has a valid session without requiring authentication. 
 *       Optional bearer token.
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *       - {}
 *     responses:
 *       200:
 *         description: Authentication status retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/AuthStatusResponse'
 *       500:
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.get("/status", optionalAuth, authController.getAuthStatus);

/**
 * @swagger
 * /auth/me:
 *   get:
 *     summary: Get current user profile
 *     description: Get the current authenticated user's profile. Requires valid bearer token.
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/UserProfile'
 *       401:
 *         description: Unauthorized - invalid or missing token
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 *       500:
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.get("/me", authenticateBearer, authController.getProfile);

/**
 * @swagger
 * /auth/config:
 *   get:
 *     summary: Get Firebase client configuration
 *     description: Get Firebase client SDK configuration for frontend applications. 
 *       This endpoint provides the necessary configuration to initialize Firebase SDK 
 *       on the client side.
 *     tags: [Authentication]
 *     responses:
 *       200:
 *         description: Firebase configuration retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/ApiResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: object
 *                       properties:
 *                         apiKey:
 *                           type: string
 *                           description: Firebase API key
 *                         authDomain:
 *                           type: string
 *                           description: Firebase auth domain
 *                         projectId:
 *                           type: string
 *                           description: Firebase project ID
 *                         storageBucket:
 *                           type: string
 *                           description: Firebase storage bucket
 *                         messagingSenderId:
 *                           type: string
 *                           description: Firebase messaging sender ID
 *                         appId:
 *                           type: string
 *                           description: Firebase app ID
 *                         measurementId:
 *                           type: string
 *                           description: Firebase measurement ID for Analytics
 *       500:
 *         description: Internal server error
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ErrorResponse'
 */
router.get("/config", authController.getFirebaseConfig);

export default router;