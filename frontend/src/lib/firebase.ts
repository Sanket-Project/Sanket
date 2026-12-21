/**
 * Firebase initialisation.
 *
 * Deployments may inject public runtime config via sanket-config.js. Local
 * builds can supply VITE_FIREBASE_* variables. When they are absent
 * (local dev) `firebaseEnabled` is false and the app falls back to the backend
 * dev-login endpoint — no Firebase project required.
 *
 * Only public, non-secret config is read here; it is safe in the browser bundle.
 */
import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";

type FirebaseWebSettings = {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  appId?: string;
};

declare global {
  interface Window {
    __SANKET_CONFIG__?: { firebase?: FirebaseWebSettings };
  }
}

const runtimeConfig = typeof window === "undefined" ? undefined : window.__SANKET_CONFIG__?.firebase;
const config = runtimeConfig ?? {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

/** True when real Firebase credentials are configured for the frontend. */
export const firebaseEnabled = Boolean(config.apiKey && config.projectId);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

if (firebaseEnabled) {
  app = initializeApp({
    apiKey: config.apiKey,
    authDomain: config.authDomain || `${config.projectId}.firebaseapp.com`,
    projectId: config.projectId,
    appId: config.appId || undefined,
  });
  auth = getAuth(app);
}

/** Firebase Auth instance, or null in dev-fallback mode. */
export const firebaseAuth = auth;
