import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";
import { getStorage } from "firebase/storage";

// const envMap = {
//   apiKey: "NEXT_PUBLIC_FB_API_KEY",
//   authDomain: "NEXT_PUBLIC_FB_AUTH_DOMAIN",
//   projectId: "NEXT_PUBLIC_FB_PROJECT_ID",
//   storageBucket: "NEXT_PUBLIC_FB_STORAGE_BUCKET",
//   messagingSenderId: "NEXT_PUBLIC_FB_MESSAGING_SENDER_ID",
//   appId: "NEXT_PUBLIC_FB_APP_ID",
// } as const;

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FB_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FB_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FB_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FB_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FB_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FB_APP_ID,
} as const;

// const missingKeys = Object.entries(firebaseConfig)
//   .filter(([, v]) => !v)
//   .map(([k]) => (envMap as Record<string, string>)[k]);
//
// if (missingKeys.length) {
//   const names = missingKeys.join(", ");
//   throw new Error(
//     `Firebase config is missing required env variables: ${names}.
//
// Add them to a .env.local file at the project root and restart the dev server.
//
// How to get values:
// - Firebase Console: Project settings → General → Your apps (Web) → "SDK setup and configuration"
// - or CLI: firebase apps:list && firebase apps:sdkconfig web <APP_ID>
//
// See README.md → "Environment setup" for details.`
//   );
// }

const app: FirebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig as unknown as Record<string, string>);

const auth = getAuth(app);
const db = getFirestore(app);
const functions = getFunctions(app, "us-central1");
const storage = getStorage(app);

export { app, auth, db, functions, storage };
