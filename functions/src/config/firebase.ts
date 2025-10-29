// config/firebase.ts
import admin from "firebase-admin";
import {getFirestore as _getFirestore} from "firebase-admin/firestore";
import {getAuth as _getAuth} from "firebase-admin/auth";

export interface FirebaseConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
  apiKey: string;
}

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
  measurementId: string;
}

export const getFirebaseClientConfig = (): FirebaseClientConfig => {
  return {
    apiKey: "AIzaSyCu7iTABvvDoEzoTTCeVesj_EfpkJxW-Eg",
    authDomain: "visual-performance-assessment.firebaseapp.com",
    projectId: "visual-performance-assessment",
    // visual-performance-assessment.firebasestorage.app
    // Use the actual GCS bucket name from Firebase Console.
    // For your project, the bucket is visual-performance-assessment.firebasestorage.app
    storageBucket: "visual-performance-assessment.firebasestorage.app",
    messagingSenderId: "183537729862",
    appId: "1:183537729862:web:7c57db66cf3f04ad8ea547",
    measurementId: "G-2D7ZLPMGEV"
  };
};

export const getFirebaseConfig = (): FirebaseConfig => {
  if (process.env.FUNCTIONS_EMULATOR === "true" || process.env.GCLOUD_PROJECT) {
    return {
      projectId: process.env.GCLOUD_PROJECT || process.env.FB_PROJECT_ID || "visual-performance-assessment",
      clientEmail: "",
      privateKey: "",
      apiKey: process.env.FB_API_KEY || "AIzaSyCu7iTABvvDoEzoTTCeVesj_EfpkJxW-Eg",
    };
  }

  const projectId = process.env.FB_PROJECT_ID;
  const clientEmail = process.env.FB_CLIENT_EMAIL;
  const privateKey = process.env.FB_PRIVATE_KEY?.replace(/\\n/g, "\n");
  const apiKey = process.env.FB_API_KEY;

  const missing: string[] = [];
  if (!projectId) missing.push("FB_PROJECT_ID");
  if (!clientEmail) missing.push("FB_CLIENT_EMAIL");
  if (!privateKey) missing.push("FB_PRIVATE_KEY");
  if (!apiKey) missing.push("FB_API_KEY");
  if (missing.length) {
    throw new Error(`Missing Firebase env vars: ${missing.join(", ")}`);
  }

  return {
    projectId: projectId!,
    clientEmail: clientEmail!,
    privateKey: privateKey!,
    apiKey: apiKey!,
  };
};

export const initializeFirebaseAdmin = (): void => {
  if (admin.apps.length > 0) return;
  const useEmulator = process.env.FUNCTIONS_EMULATOR === "true";
  const gcloudProject = process.env.GCLOUD_PROJECT;

  try {
    if (useEmulator || gcloudProject) {
      // Prefer explicit projectId when available
      const projectId = gcloudProject || process.env.FB_PROJECT_ID || getFirebaseClientConfig().projectId;
      admin.initializeApp({projectId});
      return;
    }

    // Try service account credentials first (for prod or when provided locally)
    const cfg = getFirebaseConfig();
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: cfg.projectId,
        clientEmail: cfg.clientEmail,
        privateKey: cfg.privateKey,
      }),
      projectId: cfg.projectId,
    });
  } catch {
    // Fallback: initialize with projectId only so verifyIdToken works locally without service account
    const client = getFirebaseClientConfig();
    admin.initializeApp({projectId: client.projectId});
  }
};

export const getAuth = () => {
  if (admin.apps.length === 0) initializeFirebaseAdmin();
  return _getAuth();
};

export const getFirestore = () => {
  if (admin.apps.length === 0) initializeFirebaseAdmin();
  const databaseId = process.env.FIRESTORE_DB_ID;
  // If FIRESTORE_DB_ID is not set, use the default Firestore database by omitting the databaseId param
  // For explicit configuration, the default database ID is "(default)" in Firebase Admin SDK.
  if (!databaseId) {
    return _getFirestore(admin.app());
  }
  const effectiveDbId = databaseId === "default" ? "(default)" : databaseId;
  return _getFirestore(admin.app(), effectiveDbId);
};