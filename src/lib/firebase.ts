import { initializeApp, FirebaseApp } from 'firebase/app';
import {
  initializeAuth,
  // @ts-expect-error — getReactNativePersistence lives in firebase's React Native
  // build, which Metro resolves correctly at runtime via package.json "exports"
  // conditions; the published type defs just don't surface it for "firebase/auth".
  // See https://github.com/firebase/firebase-js-sdk/issues/7615
  getReactNativePersistence,
  GoogleAuthProvider,
  signInWithCredential,
  signOut as firebaseSignOut,
  Auth,
} from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BACKEND_URL } from './constants';

let app: FirebaseApp | null = null;
let auth: Auth | null = null;

// Fetches Firebase config from Bob's backend (/api/config) — same config the
// web app uses. No hardcoding of Firebase keys in this repo, matching how
// the backend was designed (see server.js /api/config route).
export async function initFirebase(): Promise<Auth> {
  if (auth) return auth;

  const res = await fetch(`${BACKEND_URL}/api/config`);
  if (!res.ok) {
    throw new Error(
      'Could not fetch Firebase config from backend. Check BACKEND_URL in src/lib/constants.ts'
    );
  }
  const firebaseConfig = await res.json();

  app = initializeApp(firebaseConfig);
  auth = initializeAuth(app, {
    persistence: getReactNativePersistence(AsyncStorage),
  });

  return auth;
}

export function getFirebaseAuth(): Auth {
  if (!auth) throw new Error('Firebase not initialized yet');
  return auth;
}

// Exchanges a Google id_token (from expo-auth-session) for a Firebase user —
// this is what makes "Sign in with Google" land in the exact same
// users/{userId} collection as email/password would have.
export async function signInWithGoogleIdToken(idToken: string) {
  const credential = GoogleAuthProvider.credential(idToken);
  return signInWithCredential(getFirebaseAuth(), credential);
}

export async function signOut() {
  return firebaseSignOut(getFirebaseAuth());
}
