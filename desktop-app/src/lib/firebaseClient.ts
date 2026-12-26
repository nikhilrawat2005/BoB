import { deleteApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  type Auth,
  type User,
} from 'firebase/auth';

interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId: string;
}

const DESKTOP_APP_NAME = 'bob-desktop';
let cachedApp: FirebaseApp | null = null;
let cachedAuth: Auth | null = null;
let initPromise: Promise<Auth | null> | null = null;
let resetPromise: Promise<void> | null = null;

export async function ensureFirebaseAuth(): Promise<Auth | null> {
  if (resetPromise) {
    await resetPromise;
  }
  if (cachedAuth) return cachedAuth;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const res = await window.bobDesktop.apiRequest<FirebaseClientConfig>({
      path: '/api/config',
      method: 'GET',
    });

    if (!res.ok || !res.data || !res.data.apiKey) {
      initPromise = null;
      return null;
    }

    const existing = getApps().find((a) => a.name === DESKTOP_APP_NAME);
    const app: FirebaseApp = existing || initializeApp(res.data, DESKTOP_APP_NAME);
    cachedApp = app;
    cachedAuth = getAuth(app);
    return cachedAuth;
  })();

  return initPromise;
}

export function resetFirebaseClient() {
  const appToDelete = cachedApp || getApps().find((a) => a.name === DESKTOP_APP_NAME) || null;
  cachedApp = null;
  cachedAuth = null;
  initPromise = null;
  if (appToDelete) {
    resetPromise = deleteApp(appToDelete)
      .catch(() => {})
      .finally(() => {
        resetPromise = null;
      });
  }
}

export async function signInDesktopUser(email: string, password: string): Promise<User> {
  const auth = await ensureFirebaseAuth();
  if (!auth) {
    throw new Error(
      'Unable to fetch Firebase config from backend (/api/config). Check Backend URL in Settings.',
    );
  }
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

export async function sendPasswordResetDesktopUser(email: string): Promise<void> {
  const auth = await ensureFirebaseAuth();
  if (!auth) {
    throw new Error(
      'Unable to fetch Firebase config from backend (/api/config). Check Backend URL in Settings.',
    );
  }
  await sendPasswordResetEmail(auth, email.trim());
}

export async function updateAuthenticatedDesktopPassword(newPassword: string): Promise<void> {
  const auth = await ensureFirebaseAuth();
  if (!auth?.currentUser) {
    throw new Error('Sign in first before updating your password.');
  }
  await updatePassword(auth.currentUser, newPassword);
}

export async function signOutDesktopUser(): Promise<void> {
  if (cachedAuth) {
    await signOut(cachedAuth);
  }
}

export async function getDesktopIdToken(): Promise<string | undefined> {
  const auth = await ensureFirebaseAuth();
  if (!auth?.currentUser) return undefined;
  return auth.currentUser.getIdToken();
}

export async function subscribeAuthUser(cb: (user: User | null) => void): Promise<() => void> {
  const auth = await ensureFirebaseAuth();
  if (!auth) {
    cb(null);
    return () => {};
  }
  return onAuthStateChanged(auth, cb);
}
