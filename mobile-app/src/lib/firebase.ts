import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  getAuth,
  // @ts-expect-error — getReactNativePersistence lives in firebase's React Native build
  getReactNativePersistence,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithCustomToken as fbSignInWithCustomToken,
  signInWithEmailAndPassword as fbSignInWithEmail,
  createUserWithEmailAndPassword as fbCreateUserWithEmail,
  sendPasswordResetEmail as fbSendPasswordResetEmail,
  signOut as fbSignOut,
  Auth,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BACKEND_URL } from './constants';

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

// Fallback config matching backend env in case network or Vercel cold-start fails
const FALLBACK_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCjbVNMc1GTnBVpvLONAoFn-mIdDIiLcaw',
  authDomain: 'bob-3ff28.firebaseapp.com',
  projectId: 'bob-3ff28',
  storageBucket: 'bob-3ff28.firebasestorage.app',
  messagingSenderId: '180416673423',
  appId: '1:180416673423:web:258a36eeee081c7081a2fa',
};

/**
 * Initializes Firebase with persistence on mobile.
 * Tries to fetch latest config from backend, and falls back to baked config seamlessly.
 */
export async function initFirebase(): Promise<Auth> {
  if (auth) return auth;

  if (getApps().length > 0) {
    app = getApp();
    try {
      auth = initializeAuth(app, {
        persistence: getReactNativePersistence(AsyncStorage),
      });
    } catch {
      auth = getAuth(app);
    }
    return auth;
  }

  let firebaseConfig = FALLBACK_FIREBASE_CONFIG;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${BACKEND_URL}/api/config`, { signal: controller.signal });
    if (res.ok) {
      const remoteConfig = await res.json();
      if (remoteConfig && remoteConfig.apiKey) {
        firebaseConfig = remoteConfig;
      }
    }
  } catch {
    console.log('[Firebase] Backend /api/config fetch timed out or offline, using fallback client config');
  } finally {
    clearTimeout(timer);
  }

  app = initializeApp(firebaseConfig);
  try {
    auth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } catch (e) {
    auth = getAuth(app);
  }

  return auth;
}

export function getFirebaseAuth(): Auth {
  if (!auth) {
    if (getApps().length > 0) {
      auth = getAuth(getApp());
      return auth;
    }
    throw new Error('Firebase not initialized yet');
  }
  return auth;
}

export async function signInWithEmail(email: string, pass: string) {
  return fbSignInWithEmail(getFirebaseAuth(), email.trim(), pass);
}

export async function registerWithEmail(email: string, pass: string) {
  return fbCreateUserWithEmail(getFirebaseAuth(), email.trim(), pass);
}

export async function sendPasswordReset(email: string) {
  return fbSendPasswordResetEmail(getFirebaseAuth(), email.trim());
}

export async function signInWithCustomToken(token: string) {
  return fbSignInWithCustomToken(getFirebaseAuth(), token);
}

/**
 * Directly sets / links a password for an existing Google account via backend admin API
 * and signs in immediately with the returned custom token.
 */
export async function setPasswordAndLogin(email: string, pass: string) {
  const cleanEmail = email.trim().toLowerCase();
  const res = await fetch(`${BACKEND_URL}/api/auth/set-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: cleanEmail, password: pass }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Failed to set password (${res.status})`);
  }

  if (data.customToken) {
    return signInWithCustomToken(data.customToken);
  }
  return signInWithEmail(cleanEmail, pass);
}

export async function signInWithGoogleIdToken(idToken: string) {
  const credential = GoogleAuthProvider.credential(idToken);
  return signInWithCredential(getFirebaseAuth(), credential);
}

export async function signOut() {
  return fbSignOut(getFirebaseAuth());
}
