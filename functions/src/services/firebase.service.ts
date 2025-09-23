import axios from "axios";
import type {AxiosResponse} from "axios";
import admin from "firebase-admin";
import {getAuth, getFirebaseClientConfig} from "../config/firebase.js";
import type {
  FirebaseVerifyPhoneRequest,
  FirebaseVerifyPhoneResponse,
  FirebaseVerifyCodeRequest,
  FirebaseVerifyCodeResponse,
  FirebaseEmailPassSignUpResponse,
  FirebaseEmailPassSignInResponse,
  FirebaseRefreshResponse,
  UserProfile,
} from "../types/auth.js";
import {handleFirebaseError, logError} from "../utils/errors.js";

export class FirebaseService {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly secureTokenUrl: string;

  constructor() {
    // Use client config for API key to avoid requiring service account env vars
    const clientCfg = getFirebaseClientConfig();
    this.apiKey = clientCfg.apiKey;

    const useEmulator = process.env.USE_FIREBASE_EMULATOR === "true";
    const authEmulatorHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;

    if (useEmulator && authEmulatorHost) {
      this.baseUrl = `http://${authEmulatorHost}/identitytoolkit.googleapis.com/v1`;
      this.secureTokenUrl = `http://${authEmulatorHost}/securetoken.googleapis.com/v1`;
    } else {
      this.baseUrl = "https://identitytoolkit.googleapis.com/v1";
      this.secureTokenUrl = "https://securetoken.googleapis.com/v1";
    }


    // Validate API key configuration
    if (!this.apiKey || this.apiKey.trim() === "") {
      throw new Error(
        "Firebase API key is not configured. Please check your Firebase configuration."
      );
    }

    if (!this.apiKey.startsWith("AIza")) {
      console.warn(
        "[FirebaseService] Warning: API key format may be incorrect. Expected format: AIza..."
      );
    }

    console.log(`[FirebaseService] Initialized with API key length: ${this.apiKey.length}`);
  }

  /**
   * Send verification code to phone number using Firebase Identity Toolkit REST API
   * This is used instead of client SDK to maintain server-side control
   */
  async sendVerificationCode(phoneNumber: string, recaptchaToken?: string): Promise<string> {
    try {
      const url = `${this.baseUrl}/accounts:sendVerificationCode?key=${this.apiKey}`;

      const requestData: FirebaseVerifyPhoneRequest = {
        phoneNumber,
        ...(recaptchaToken && {recaptchaToken}),
      };

      // Log request details for debugging (without exposing sensitive data)
      console.log(
        "[FirebaseService.sendVerificationCode] Making request to:",
        `${this.baseUrl}/accounts:sendVerificationCode`
      );
      console.log(`[FirebaseService.sendVerificationCode] API Key present: ${!!this.apiKey}`);
      console.log(
        `[FirebaseService.sendVerificationCode] API Key length: ${this.apiKey?.length || 0}`
      );
      console.log(
        "[FirebaseService.sendVerificationCode] Phone number format:",
        phoneNumber.replace(/\d(?=\d{4})/g, "*")
      );
      console.log(
        `[FirebaseService.sendVerificationCode] Has recaptcha token: ${!!recaptchaToken}`
      );

      const response: AxiosResponse<FirebaseVerifyPhoneResponse> = await axios.post(
        url,
        requestData,
        {
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      console.log(`[FirebaseService.sendVerificationCode] Verification code sent to ${phoneNumber.replace(/\d(?=\d{4})/g, "*")}`);

      console.log("[FirebaseService.sendVerificationCode] Success: Session info received");
      return response.data.sessionInfo;
    } catch (error: unknown) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const axiosError = error as any; // Type assertion for axios error properties
      console.error("[FirebaseService.sendVerificationCode] Error occurred:", {
        status: axiosError.response?.status,
        statusText: axiosError.response?.statusText,
        data: axiosError.response?.data,
        message: axiosError.message
      });

      // Provide specific error messages for common issues
      if (axiosError.response?.status === 403) {
        console.error("[FirebaseService.sendVerificationCode] 403 Forbidden - Possible causes:");
        console.error("- Phone Authentication not enabled in Firebase Console");
        console.error("- API key lacks Identity Toolkit permissions");
        console.error("- API key restrictions blocking the request");
        console.error("- Project quota exceeded");
      } else if (axiosError.response?.status === 400) {
        console.error("[FirebaseService.sendVerificationCode] 400 Bad Request - Possible causes:");
        console.error("- Phone Authentication not enabled in Firebase Console");
        console.error("- Invalid phone number format (must be E.164 format: +1234567890)");
        console.error("- reCAPTCHA verification required but not provided");
        console.error("- reCAPTCHA configuration not set up in Firebase Console");
        console.error("- Phone number already registered or blocked");
        console.error("- SMS quota exceeded or billing not enabled");

        // Log the specific error details from Firebase
        if (axiosError.response?.data?.error) {
          console.error("[FirebaseService.sendVerificationCode] Firebase error details:", {
            code: axiosError.response.data.error.code,
            message: axiosError.response.data.error.message,
            errors: axiosError.response.data.error.errors
          });

          // Check for specific regional SMS restriction error
          const errorMessage = axiosError.response.data.error.message;
          if (errorMessage?.includes("OPERATION_NOT_ALLOWED") &&
            errorMessage?.includes("SMS unable to be sent until this region enabled")) {
            console.error(
              "[FirebaseService.sendVerificationCode] 🚨 REGIONAL SMS RESTRICTION DETECTED:"
            );
            console.error("- SMS sending is not enabled for this region/country");
            console.error("- Go to Firebase Console → Authentication → Settings → Phone");
            console.error("- Enable SMS for the target country/region");
            console.error(
              "- Check Firebase Console → Authentication → Usage for supported regions"
            );
            console.error("- Ensure billing is enabled (Blaze plan required for SMS)");
            console.error("- Consider using test phone numbers for development");
          }
        }
      }

      logError(error as Error, "FirebaseService.sendVerificationCode");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Verify the SMS code and get ID token
   */
  async verifyCode(sessionInfo: string, code: string): Promise<FirebaseVerifyCodeResponse> {
    try {
      const url = `${this.baseUrl}/accounts:signInWithPhoneNumber?key=${this.apiKey}`;

      const requestData: FirebaseVerifyCodeRequest = {
        sessionInfo,
        code,
      };

      const response: AxiosResponse<FirebaseVerifyCodeResponse> = await axios.post(
        url,
        requestData,
        {
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      return response.data;
    } catch (error) {
      logError(error as Error, "FirebaseService.verifyCode");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Sign up a user using email and password via Firebase Identity Toolkit
   */
  async signUpWithEmailPassword(
    email: string,
    password: string,
    displayName?: string
  ): Promise<FirebaseEmailPassSignUpResponse> {
    try {
      const url = `${this.baseUrl}/accounts:signUp?key=${this.apiKey}`;
      const payload = {
        email,
        password,
        returnSecureToken: true,
        ...(displayName ? {displayName} : {}),
      };
      const response = await axios.post<FirebaseEmailPassSignUpResponse>(url, payload, {
        headers: {"Content-Type": "application/json"},
      });
      return response.data;
    } catch (error) {
      logError(error as Error, "FirebaseService.signUpWithEmailPassword");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Sign in a user using email and password via Firebase Identity Toolkit
   */
  async signInWithEmailPassword(
    email: string,
    password: string
  ): Promise<FirebaseEmailPassSignInResponse> {
    try {
      const url = `${this.baseUrl}/accounts:signInWithPassword?key=${this.apiKey}`;
      const payload = {
        email,
        password,
        returnSecureToken: true,
      };
      const response = await axios.post<FirebaseEmailPassSignInResponse>(url, payload, {
        headers: {"Content-Type": "application/json"},
      });
      return response.data;
    } catch (error) {
      logError(error as Error, "FirebaseService.signInWithEmailPassword");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Exchange a refresh token for a new ID token via Secure Token API
   */
  async refreshIdToken(refreshToken: string): Promise<FirebaseRefreshResponse> {
    try {
      const url = `${this.secureTokenUrl}/token?key=${this.apiKey}`;
      const payload = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
      });
      const response = await axios.post<FirebaseRefreshResponse>(url, payload.toString(), {
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
      });
      return response.data;
    } catch (error) {
      logError(error as Error, "FirebaseService.refreshIdToken");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Create a session cookie from ID token using Firebase Admin SDK
   * Session cookies are more secure for server-side authentication
   */
  async createSessionCookie(
    idToken: string,
    expiresIn: number = 5 * 24 * 60 * 60 * 1000
  ): Promise<string> {
    try {
      const auth = getAuth();

      // Verify the ID token first
      await auth.verifyIdToken(idToken);

      // Create session cookie
      const sessionCookie = await auth.createSessionCookie(idToken, {expiresIn});

      return sessionCookie;
    } catch (error) {
      logError(error as Error, "FirebaseService.createSessionCookie");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Verify session cookie and return user profile
   */
  async verifySessionCookie(sessionCookie: string): Promise<UserProfile> {
    try {
      const auth = getAuth();

      // Verify session cookie
      const decodedClaims = await auth.verifySessionCookie(sessionCookie, true);

      // Get user record for additional information
      const userRecord = await auth.getUser(decodedClaims.uid);

      return {
        uid: userRecord.uid,
        phoneNumber: userRecord.phoneNumber || "",
        email: userRecord.email || undefined,
        customClaims: userRecord.customClaims,
      };
    } catch (error) {
      logError(error as Error, "FirebaseService.verifySessionCookie");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Revoke all refresh tokens for a user (logout)
   */
  async revokeRefreshTokens(uid: string): Promise<void> {
    try {
      const auth = getAuth();
      await auth.revokeRefreshTokens(uid);
    } catch (error) {
      logError(error as Error, "FirebaseService.revokeRefreshTokens");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Verify ID token (used for additional validation)
   */
  async verifyIdToken(idToken: string): Promise<admin.auth.DecodedIdToken> {
    try {
      const auth = getAuth();
      const decodedToken = await auth.verifyIdToken(idToken);
      return decodedToken;
    } catch (error) {
      logError(error as Error, "FirebaseService.verifyIdToken");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Get user by UID
   */
  async getUserByUid(uid: string): Promise<UserProfile> {
    try {
      const auth = getAuth();
      const userRecord = await auth.getUser(uid);

      return {
        uid: userRecord.uid,
        phoneNumber: userRecord.phoneNumber || "",
        email: userRecord.email || undefined,
        customClaims: userRecord.customClaims,
      };
    } catch (error) {
      logError(error as Error, "FirebaseService.getUserByUid");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Verify Firebase UID
   * @param uid
   */
  async validateFirebaseUid(uid: string): Promise<boolean> {
    try {
      const auth = getAuth();
      await auth.getUser(uid);
      return true;
    } catch (error) {
      logError(error as Error, "FirebaseService.validateFirebaseUid");
      return false;
    }
  }

  /**
   * Create a new user with Firebase Admin SDK
   * @param email User email
   * @param password User password
   * @param userProps Additional user properties
   */
  async createUser(email: string, password: string, userProps?: {
    displayName?: string;
    phoneNumber?: string;
  }): Promise<admin.auth.UserRecord> {
    try {
      const auth = getAuth();
      const userRecord = await auth.createUser({
        email,
        password,
        displayName: userProps?.displayName,
        phoneNumber: userProps?.phoneNumber,
      });
      return userRecord;
    } catch (error) {
      logError(error as Error, "FirebaseService.createUser");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Delete a user by UID
   * @param uid User ID to delete
   */
  async deleteUser(uid: string): Promise<void> {
    try {
      const auth = getAuth();
      await auth.deleteUser(uid);
    } catch (error) {
      logError(error as Error, "FirebaseService.deleteUser");
      throw handleFirebaseError(error);
    }
  }

  /**
   * Create a custom token for a user
   * @param uid User ID
   * @param claims Optional custom claims
   */
  async createCustomToken(uid: string, claims?: Record<string, unknown>): Promise<string> {
    try {
      const auth = getAuth();
      return await auth.createCustomToken(uid, claims);
    } catch (error) {
      logError(error as Error, "FirebaseService.createCustomToken");
      throw handleFirebaseError(error);
    }
  }
}

// Lazy initialization to ensure environment variables are loaded
let _firebaseService: FirebaseService | null = null;

export const firebaseService = {
  get instance(): FirebaseService {
    if (!_firebaseService) {
      _firebaseService = new FirebaseService();
    }
    return _firebaseService;
  },

  // Proxy all methods to the lazy-loaded instance
  async sendVerificationCode(phoneNumber: string, recaptchaToken?: string): Promise<string> {
    return this.instance.sendVerificationCode(phoneNumber, recaptchaToken);
  },

  async verifyCode(sessionInfo: string, code: string): Promise<FirebaseVerifyCodeResponse> {
    return this.instance.verifyCode(sessionInfo, code);
  },

  async signUpWithEmailPassword(email: string, password: string, displayName?: string) {
    return this.instance.signUpWithEmailPassword(email, password, displayName);
  },

  async signInWithEmailPassword(email: string, password: string) {
    return this.instance.signInWithEmailPassword(email, password);
  },

  async refreshIdToken(refreshToken: string) {
    return this.instance.refreshIdToken(refreshToken);
  },

  async createSessionCookie(idToken: string, expiresIn?: number): Promise<string> {
    return this.instance.createSessionCookie(idToken, expiresIn);
  },

  async verifySessionCookie(sessionCookie: string): Promise<UserProfile> {
    return this.instance.verifySessionCookie(sessionCookie);
  },

  async revokeRefreshTokens(uid: string): Promise<void> {
    return this.instance.revokeRefreshTokens(uid);
  },

  async verifyIdToken(idToken: string): Promise<admin.auth.DecodedIdToken> {
    return this.instance.verifyIdToken(idToken);
  },

  async getUserByUid(uid: string): Promise<UserProfile> {
    return this.instance.getUserByUid(uid);
  },

  async validateFirebaseUid(uid: string): Promise<boolean> {
    return this.instance.validateFirebaseUid(uid);
  },

  async createUser(email: string, password: string, userProps?: {
    displayName?: string;
    phoneNumber?: string;
  }): Promise<admin.auth.UserRecord> {
    return this.instance.createUser(email, password, userProps);
  },

  async deleteUser(uid: string): Promise<void> {
    return this.instance.deleteUser(uid);
  },

  async createCustomToken(uid: string, claims?: Record<string, unknown>): Promise<string> {
    return this.instance.createCustomToken(uid, claims);
  }
};