export interface PhoneAuthStartRequest {
  phone: string;
  recaptchaToken?: string;
}

export interface PhoneAuthStartResponse {
  sessionInfo: string;
  success: boolean;
}

export interface PhoneAuthVerifyRequest {
  sessionInfo: string;
  code: string;
}

export interface PhoneAuthVerifyResponse {
  idToken: string;
  refreshToken: string;
  user: {
    uid: string;
    phoneNumber: string;
  };
  success: boolean;
}

export interface SessionLoginRequest {
  idToken: string;
}

export interface SessionLoginResponse {
  success: boolean;
  expiresIn: number;
  message: string;
}

export interface UserProfile {
  uid: string;
  phoneNumber: string;
  email?: string;
  customClaims?: Record<string, unknown>;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  message?: string;
}

// Firebase Identity Toolkit API types
export interface FirebaseVerifyPhoneRequest {
  phoneNumber: string;
  recaptchaToken?: string;
}

export interface FirebaseVerifyPhoneResponse {
  sessionInfo: string;
}

export interface FirebaseVerifyCodeRequest {
  sessionInfo: string;
  code: string;
}

export interface FirebaseVerifyCodeResponse {
  idToken: string;
  refreshToken: string;
  localId: string;
  phoneNumber: string;
  isNewUser: boolean;
}

// Email/password auth request/response types
export interface EmailPasswordSignUpRequest {
  email: string;
  password: string;
  displayName?: string;
}

export interface EmailPasswordSignInRequest {
  email: string;
  password: string;
}

export interface AuthTokensResponse {
  accessToken: string;
  refreshToken: string;
  uid: string;
  email: string;
  expiresIn?: number;
}

// Firebase Identity Toolkit responses for email/password flows
export interface FirebaseEmailPassSignUpResponse {
  idToken: string;
  email: string;
  refreshToken: string;
  expiresIn: string; // seconds as string
  localId: string; // uid
}

export interface FirebaseEmailPassSignInResponse {
  idToken: string;
  email: string;
  refreshToken: string;
  expiresIn: string; // seconds as string
  localId: string; // uid
  registered: boolean;
}

export interface FirebaseRefreshResponse {
  access_token: string; // sometimes present
  id_token: string; // new ID token
  refresh_token: string; // new Refresh token
  expires_in: string; // seconds as string
  token_type: string;
  user_id: string;
  project_id: string;
}

export interface FirebaseError {
  error: {
    code: number;
    message: string;
    errors: Array<{
      message: string;
      domain: string;
      reason: string;
    }>;
  };
}