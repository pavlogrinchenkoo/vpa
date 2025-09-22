import type {Response} from "express";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly isOperational: boolean;

  constructor(message: string, statusCode: number, code: string, isOperational = true) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = isOperational;

    Error.captureStackTrace(this, this.constructor);
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400, "VALIDATION_ERROR");
  }
}

export class AuthenticationError extends AppError {
  constructor(message: string) {
    super(message, 401, "AUTHENTICATION_ERROR");
  }
}

export class AuthorizationError extends AppError {
  constructor(message: string) {
    super(message, 403, "AUTHORIZATION_ERROR");
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) {
    super(message, 404, "NOT_FOUND_ERROR");
  }
}

export class RateLimitError extends AppError {
  constructor(message: string) {
    super(message, 429, "RATE_LIMIT_ERROR");
  }
}

export class FirebaseError extends AppError {
  constructor(message: string, statusCode = 500) {
    super(message, statusCode, "FIREBASE_ERROR");
  }
}

export const handleFirebaseError = (error: unknown): AppError => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const err = error as any; // Type assertion for error properties
  // First, handle HTTP errors from Firebase REST API via Axios
  if (err?.response?.data?.error) {
    const firebaseError = err.response.data.error;
    const message = firebaseError.message || "Firebase API error";
    
    switch (firebaseError.message) {
    case "INVALID_PHONE_NUMBER":
      return new ValidationError("Invalid phone number format");
    case "INVALID_CODE":
      return new ValidationError("Invalid verification code");
    case "SESSION_EXPIRED":
      return new ValidationError("Verification session has expired");
    case "QUOTA_EXCEEDED":
      return new RateLimitError("SMS quota exceeded. Please try again later");
    // Email/Password specific errors from Identity Toolkit
    case "EMAIL_EXISTS":
      return new ValidationError("Email already in use");
    case "OPERATION_NOT_ALLOWED":
      return new AppError("Email/password sign-in is disabled in Firebase console", 400, "OPERATION_NOT_ALLOWED");
    case "TOO_MANY_ATTEMPTS_TRY_LATER":
      return new RateLimitError("Too many attempts. Please try again later");
    case "INVALID_PASSWORD":
      return new AuthenticationError("Invalid password");
    case "EMAIL_NOT_FOUND":
      return new AuthenticationError("Email not found");
    case "USER_DISABLED":
      return new AuthenticationError("User account has been disabled");
    case "INVALID_EMAIL":
      return new ValidationError("Invalid email address");
    case "WEAK_PASSWORD":
      return new ValidationError("Password is too weak");
    default:
      return new FirebaseError(message, err.response?.status || 500);
    }
  }

  // If it's an Axios error with a response but without the usual { error: { ... } } shape
  if (err?.response) {
    const status = err.response?.status || 500;
    const message = err.response?.data?.message || err.message || "HTTP error";
    return new FirebaseError(message, status);
  }

  // Handle Firebase Admin SDK Auth errors (only codes that start with 'auth/')
  if (typeof err?.code === "string" && err.code.startsWith("auth/")) {
    switch (err.code) {
    case "auth/invalid-phone-number":
      return new ValidationError("Invalid phone number format");
    case "auth/invalid-verification-code":
      return new ValidationError("Invalid verification code");
    case "auth/code-expired":
      return new ValidationError("Verification code has expired");
    case "auth/session-cookie-expired":
      return new AuthenticationError("Session has expired");
    case "auth/session-cookie-revoked":
      return new AuthenticationError("Session has been revoked");
    case "auth/id-token-expired":
      return new AuthenticationError("ID token has expired");
    case "auth/id-token-revoked":
      return new AuthenticationError("ID token has been revoked");
    case "auth/invalid-id-token":
      return new AuthenticationError("Invalid ID token");
    case "auth/argument-error":
      return new AuthenticationError("Invalid token format or missing token");
    case "auth/user-not-found":
      return new NotFoundError("User not found");
    case "auth/too-many-requests":
      return new RateLimitError("Too many requests. Please try again later");
    default:
      return new FirebaseError(`Firebase error: ${err.message}`);
    }
  }

  return new AppError("Internal server error", 500, "INTERNAL_ERROR");
};

export const sendErrorResponse = (res: Response, error: AppError): void => {
  const response = {
    status: error.statusCode,
    title: error.message,
    code: error.code,
  };

  // Don't expose internal error details in production
  if (process.env.NODE_ENV === "production" && !error.isOperational) {
    response.title = "Internal server error";
  }

  res.status(error.statusCode).json(response);
};

export const logError = (error: Error, context?: string): void => {
  const timestamp = new Date().toISOString();
  const logContext = context ? `[${context}] ` : "";

  // Attempt to unwrap Axios-like error details
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyErr = error as any;
  const axiosInfo = anyErr?.response
    ? {
      axios: {
        status: anyErr.response?.status,
        statusText: anyErr.response?.statusText,
        data: anyErr.response?.data,
        url: anyErr.config?.url,
        method: anyErr.config?.method,
      }
    }
    : {};

  console.error(`${timestamp} ${logContext}Error:`, {
    message: error.message,
    stack: error.stack,
    ...(error instanceof AppError && {
      statusCode: error.statusCode,
      code: error.code,
      isOperational: error.isOperational,
    }),
    ...axiosInfo,
  });
};