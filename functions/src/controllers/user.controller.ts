import type {Request, Response} from "express";
import {z} from "zod";
import {UserModel} from "../models/users.js";
import type {IUser} from "../models/users.js";
import {AppError} from "../utils/errors.js";
import {withErrorHandling, createValidationOptions, createSimpleOptions} from "../utils/controller-wrapper.js";
import admin from "firebase-admin";
import {getAuth} from "../config/firebase.js";

// Validation schemas
const createUserSchema = z.object({
  uid: z.string().min(1),
  name: z.string().min(1).max(100),
  email: z.string().email(),
});

const updateUserSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  email: z.string().email().optional(),
});

const queryUsersSchema = z.object({
  page: z.string().transform((val, ctx) => {
    const parsed = parseInt(val, 10);
    if (isNaN(parsed) || parsed <= 0) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: "Page must be a positive number"});
      return z.NEVER;
    }
    return parsed;
  }).optional(),
  limit: z.string().transform((val, ctx) => {
    const parsed = parseInt(val, 10);
    if (isNaN(parsed) || parsed <= 0 || parsed > 100) {
      ctx.addIssue({code: z.ZodIssueCode.custom, message: "Limit must be between 1 and 100"});
      return z.NEVER;
    }
    return parsed;
  }).optional(),
  search: z.string().optional(),
});

export class UserController {
  private userModel = new UserModel();

  /**
   * GET /users
   * Get all users with optional pagination and filtering
   * Admin only endpoint
   */
  getAllUsers = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      // Check if user is admin
      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      // TODO: Add admin check here when custom claims are implemented
      // if (!req.user.customClaims?.admin) {
      //   throw new AppError("Admin access required", 403, "ADMIN_ACCESS_REQUIRED");
      // }

      // Validate query parameters
      const validatedQuery = queryUsersSchema.safeParse(req.query);
      if (!validatedQuery.success) {
        throw new AppError("Invalid query parameters", 400, "INVALID_QUERY_PARAMS");
      }

      const users = await this.userModel.getAllUsers();

      // Apply pagination and filtering if needed
      const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
      const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 10;
      const search = req.query.search as string | undefined;

      let filteredUsers = users;

      // Apply search filter if provided
      if (search) {
        const searchLower = search.toLowerCase();
        filteredUsers = users.filter(user =>
          user.name.toLowerCase().includes(searchLower) ||
          (user.email && user.email.toLowerCase().includes(searchLower)) ||
          (user.phoneNumber && user.phoneNumber.includes(search))
        );
      }

      const total = filteredUsers.length;
      const startIndex = (page - 1) * limit;
      const endIndex = startIndex + limit;
      const paginatedUsers = filteredUsers.slice(startIndex, endIndex);

      const response = {
        users: paginatedUsers,
        total,
        page,
        limit,
        hasNext: endIndex < total,
        hasPrev: page > 1,
      };

      res.status(200).json(response);
    },
    createSimpleOptions(
      "UserController.getAllUsers",
      "Failed to get users",
      "GET_USERS_ERROR"
    )
  );

  /**
   * GET /users/:id
   * Get user by ID
   */
  getUserById = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {id} = req.params;

      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      // Users can only view their own profile unless they are admin
      // TODO: Add admin check when custom claims are implemented
      if (id !== req.user.uid /* && !req.user.customClaims?.admin */) {
        throw new AppError("Access denied to this user profile", 403, "ACCESS_DENIED");
      }

      const user = await this.userModel.getUserById(id);

      if (!user) {
        throw new AppError("User not found", 404, "USER_NOT_FOUND");
      }

      res.status(200).json(user);
    },
    createSimpleOptions(
      "UserController.getUserById",
      "Failed to get user",
      "GET_USER_ERROR"
    )
  );

  /**
   * GET /users/me
   * Get current user profile
   */
  getMyProfile = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      const user = await this.userModel.getUserById(req.user.uid);

      if (!user) {
        throw new AppError("User profile not found", 404, "PROFILE_NOT_FOUND");
      }

      res.status(200).json(user);
    },
    createSimpleOptions(
      "UserController.getMyProfile",
      "Failed to get user profile",
      "GET_PROFILE_ERROR"
    )
  );

  /**
   * POST /users
   * Create new user
   */
  createUser = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      // Auth check (kept as before if route is protected)
      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      const {uid, name, email} = req.body as {uid: string; name: string; email: string};

      // Create user document in Firestore using provided uid
      const userData: Omit<IUser, "id" | "createdAt" | "updatedAt"> = {
        name,
        email,
        phoneNumber: null,
      };

      const newUser = await this.userModel.createUser(uid, userData);

      res.status(201).json(newUser);
    },
    createValidationOptions(
      createUserSchema,
      "UserController.createUser",
      "Failed to create user",
      "CREATE_USER_ERROR"
    )
  );

  /**
   * PUT /users/:id
   * Update user by ID
   */
  updateUser = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {id} = req.params;

      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      // Users can only update their own profile unless they are admin
      // TODO: Add admin check when custom claims are implemented
      if (id !== req.user.uid /* && !req.user.customClaims?.admin */) {
        throw new AppError("Permission denied to modify this user", 403, "MODIFY_PERMISSION_DENIED");
      }

      const userData = req.body;

      const updatedUser = await this.userModel.updateUser(id, userData);

      if (!updatedUser) {
        throw new AppError("User not found", 404, "USER_NOT_FOUND");
      }

      res.status(200).json(updatedUser);
    },
    createValidationOptions(
      updateUserSchema,
      "UserController.updateUser",
      "Failed to update user",
      "UPDATE_USER_ERROR"
    )
  );

  /**
   * DELETE /users/:id
   * Delete user by ID (admin only or self)
   */
  deleteUser = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {id} = req.params;

      if (!req.user?.uid) {
        throw new AppError("User not authenticated", 401, "NOT_AUTHENTICATED");
      }

      // Users can only delete their own account unless they are admin
      // TODO: Add admin check when custom claims are implemented
      if (id !== req.user.uid /* && !req.user.customClaims?.admin */) {
        throw new AppError("Permission denied to delete this user", 403, "DELETE_PERMISSION_DENIED");
      }

      // Check if user exists
      const user = await this.userModel.getUserById(id);
      if (!user) {
        throw new AppError("User not found", 404, "USER_NOT_FOUND");
      }

      // Delete user from Firebase Auth if they have an email
      if (user.email) {
        try {
          const auth = getAuth();
          await auth.deleteUser(id);
        } catch (error) {
          throw new AppError(`Failed to delete Firebase Auth user: ${error}`, 500, "FIREBASE_AUTH_ERROR");
        }
      }

      // Delete user from Firestore
      const deleted = await this.userModel.deleteUser(id);

      if (!deleted) {
        throw new AppError("Failed to delete user", 500, "DELETE_USER_ERROR");
      }

      res.status(200).json({
        success: true,
        message: "User deleted successfully",
      });
    },
    createSimpleOptions(
      "UserController.deleteUser",
      "Failed to delete user",
      "DELETE_USER_ERROR"
    )
  );

  /**
   * POST /users/register
   * Public endpoint for user registration
   */
  registerUser = withErrorHandling(
    async (req: Request, res: Response): Promise<void> => {
      const {name, email, password, phoneNumber} = req.body;

      if (!email || !password) {
        throw new AppError("Email and password are required", 400, "VALIDATION_ERROR");
      }

      // Create user in Firebase Auth
      let userRecord: admin.auth.UserRecord;
      try {
        const auth = getAuth();
        userRecord = await auth.createUser({
          email,
          password,
          displayName: name,
          phoneNumber,
        });
      } catch (error) {
        throw new AppError(`Failed to create Firebase Auth user: ${error}`, 500, "FIREBASE_AUTH_ERROR");
      }

      // Create user in Firestore
      const userData: Omit<IUser, "id" | "createdAt" | "updatedAt"> = {
        name,
        email,
        phoneNumber,
      };

      const newUser = await this.userModel.createUser(userRecord.uid, userData);

      // Generate tokens for auto-login
      const auth = getAuth();
      const idToken = await auth.createCustomToken(userRecord.uid);

      res.status(201).json({
        user: newUser,
        token: idToken,
      });
    },
    createValidationOptions(
      createUserSchema.extend({
        password: z.string().min(6), // Make password required for registration
      }),
      "UserController.registerUser",
      "Failed to register user",
      "REGISTER_USER_ERROR"
    )
  );
}

export const userController = new UserController();