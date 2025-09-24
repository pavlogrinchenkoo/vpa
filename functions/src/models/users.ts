import {db} from "../app.js";
import admin from "firebase-admin";
import {FIREBASE_COLLECTIONS} from "../constants/firebase.js";
import {AppError} from "../utils/errors.js";

export interface IUser {
  id?: string; // Document ID equals Firebase UID
  name: string;
  email: string | null;
  phoneNumber: string | null;
  role: "host" | "judge" | "participant";
  createdAt?: admin.firestore.Timestamp;
  updatedAt?: admin.firestore.Timestamp;
}

export class UserModel {
  private get collection() {
    return db.instance.collection(FIREBASE_COLLECTIONS.USERS);
  }

  // Get all users
  async getAllUsers(): Promise<IUser[]> {
    try {
      const snapshot = await this.collection.get();
      const users: IUser[] = [];

      snapshot.forEach((doc: admin.firestore.QueryDocumentSnapshot) => {
        users.push({
          id: doc.id,
          ...doc.data(),
        } as IUser);
      });

      return users;
    } catch (error) {
      throw new AppError(`Failed to retrieve users: ${error}`, 500, "GET_USERS_ERROR");
    }
  }

  // Get user by ID (ID equals Firebase UID)
  async getUserById(id: string): Promise<IUser | null> {
    try {
      const doc = await this.collection.doc(id).get();

      if (!doc.exists) {
        return null;
      }

      return {
        id: doc.id,
        ...doc.data(),
      } as IUser;
    } catch (error) {
      throw new AppError(`Failed to retrieve user by ID: ${error}`, 500, "GET_USER_BY_ID_ERROR");
    }
  }

  // Get user by uid (document ID)
  async getUserByUid(uid: string): Promise<IUser | null> {
    try {
      const doc = await this.collection.doc(uid).get();

      if (!doc.exists) {
        return null;
      }

      return {
        id: doc.id,
        ...doc.data(),
      } as IUser;
    } catch (error) {
      throw new AppError(`Failed to retrieve user by UID: ${error}`, 500, "GET_USER_BY_UID_ERROR");
    }
  }

  // Create new user (document ID equals uid)
  async createUser(uid: string, userData: Omit<IUser, "id" | "createdAt" | "updatedAt">): Promise<IUser> {
    try {
      // Check if user with uid already exists
      const existingUser = await this.getUserByUid(uid);
      if (existingUser) {
        throw new AppError("User with this uid already exists", 409, "USER_EXISTS");
      }

      console.log("admin projectId =", admin.app().options.projectId);

      const userRef = this.collection.doc(uid);
      await userRef.set({
        ...userData,
        createdAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      const newUser = await this.getUserById(uid);

      if (!newUser) {
        throw new AppError("Failed to retrieve created user", 500, "USER_CREATION_FAILED");
      }

      return newUser;
    } catch (error) {
      // Re-throw AppError instances as-is
      if (error instanceof AppError) {
        throw error;
      }
      throw new AppError(`Failed to create user: ${error}`, 500, "CREATE_USER_ERROR");
    }
  }

  // Update user by ID
  async updateUser(
    id: string,
    userData: Partial<Omit<IUser, "id" | "createdAt">>
  ): Promise<IUser | null> {
    try {
      const userRef = this.collection.doc(id);
      const doc = await userRef.get();

      if (!doc.exists) {
        return null;
      }

      await userRef.update({
        ...userData,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });

      return await this.getUserById(id);
    } catch (error) {
      throw new AppError(`Failed to update user: ${error}`, 500, "UPDATE_USER_ERROR");
    }
  }

  // Update user by UID
  async updateUserByUid(
    uid: string,
    userData: Partial<Omit<IUser, "id" | "createdAt">>
  ): Promise<IUser | null> {
    try {
      const userRef = this.collection.doc(uid);
      const doc = await userRef.get();
      if (!doc.exists) {
        return null;
      }
      await userRef.update({
        ...userData,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
      return await this.getUserByUid(uid);
    } catch (error) {
      throw new AppError(`Failed to update user by UID: ${error}`, 500, "UPDATE_USER_BY_UID_ERROR");
    }
  }

  // Delete user
  async deleteUser(id: string): Promise<boolean> {
    try {
      const userRef = this.collection.doc(id);
      const doc = await userRef.get();

      if (!doc.exists) {
        return false;
      }

      await userRef.delete();
      return true;
    } catch (error) {
      throw new AppError(`Failed to delete user: ${error}`, 500, "DELETE_USER_ERROR");
    }
  }
}