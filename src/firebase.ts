import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const;
export type OperationType = (typeof OperationType)[keyof typeof OperationType];

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

export async function signInWithGoogleCloudSync(): Promise<User | null> {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  if (!user) return null;
  const userPath = `users/${user.uid}`;
  try {
    const existing = await getDoc(doc(db, 'users', user.uid));
    if (!existing.exists()) {
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        displayName: (user.displayName || 'WinPari Player').slice(0, 80),
        country: 'TZ',
        currency: 'TZS',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
  return user;
}

export async function signOutGoogleCloudSync(): Promise<void> {
  await signOut(auth);
}

export interface SyncedUserPreferences {
  lang: 'EN' | 'SW';
  darkTheme: boolean;
  favoriteGameIds: string[];
  recentGameIds: string[];
  favoriteLeagueIds: string[];
  masterSoundEnabled: boolean;
}

/**
 * Syncs non-financial player preferences (favourites, recent games, sound settings)
 * to Firestore when signed in via verified Google Auth. Financial balances remain
 * strictly server-authoritative and cannot be written from the browser.
 */
export async function saveCloudPreferences(
  uid: string,
  prefs: SyncedUserPreferences
): Promise<void> {
  const prefPath = `users/${uid}/preferences/settings`;
  try {
    await setDoc(doc(db, 'users', uid, 'preferences', 'settings'), {
      uid,
      lang: prefs.lang,
      darkTheme: Boolean(prefs.darkTheme),
      favoriteGameIds: prefs.favoriteGameIds.slice(0, 30),
      recentGameIds: prefs.recentGameIds.slice(0, 20),
      favoriteLeagueIds: prefs.favoriteLeagueIds.slice(0, 30),
      masterSoundEnabled: Boolean(prefs.masterSoundEnabled),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, prefPath);
  }
}

export async function loadCloudPreferences(
  uid: string
): Promise<SyncedUserPreferences | null> {
  const prefPath = `users/${uid}/preferences/settings`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'preferences', 'settings'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      lang: d.lang === 'SW' ? 'SW' : 'EN',
      darkTheme: Boolean(d.darkTheme),
      favoriteGameIds: Array.isArray(d.favoriteGameIds) ? d.favoriteGameIds : [],
      recentGameIds: Array.isArray(d.recentGameIds) ? d.recentGameIds : [],
      favoriteLeagueIds: Array.isArray(d.favoriteLeagueIds) ? d.favoriteLeagueIds : [],
      masterSoundEnabled: Boolean(d.masterSoundEnabled),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, prefPath);
  }
}
