import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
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

let cachedAuth: Auth | null = null;
let initPromise: Promise<Auth | null> | null = null;

export async function ensureFirebaseAuth(): Promise<Auth | null> {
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

    const app: FirebaseApp =
      getApps().length > 0 ? getApps()[0] : initializeApp(res.data);
    cachedAuth = getAuth(app);
    return cachedAuth;
  })();

  return initPromise;
}

export function resetFirebaseClient() {
  cachedAuth = null;
  initPromise = null;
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

export async function setPasswordAndSignInDesktopUser(
  email: string,
  password: string,
): Promise<User> {
  const auth = await ensureFirebaseAuth();
  if (!auth) {
    throw new Error(
      'Unable to fetch Firebase config from backend (/api/config). Check Backend URL in Settings.',
    );
  }
  const res = await window.bobDesktop.apiRequest<{ customToken?: string; error?: string }>({
    path: '/api/auth/set-password',
    method: 'POST',
    body: { email: email.trim(), password },
  });
  if (!res.ok || !res.data?.customToken) {
    throw new Error(res.error || res.data?.error || 'Failed to set password on server.');
  }
  const cred = await signInWithCustomToken(auth, res.data.customToken);
  return cred.user;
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
