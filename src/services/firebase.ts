import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  getDocFromServer,
  Firestore,
} from 'firebase/firestore';
import firebaseConfigRaw from '../../firebase-applet-config.json';

export const firebaseConfig = {
  apiKey: firebaseConfigRaw.apiKey,
  authDomain: firebaseConfigRaw.authDomain,
  projectId: firebaseConfigRaw.projectId,
  storageBucket: firebaseConfigRaw.storageBucket,
  messagingSenderId: firebaseConfigRaw.messagingSenderId,
  appId: firebaseConfigRaw.appId,
  measurementId: firebaseConfigRaw.measurementId,
};

export function getLocalCalendarDateIso(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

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

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: null,
      email: null,
      emailVerified: null,
      isAnonymous: null,
      tenantId: null,
      providerInfo: [],
    },
  };
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = logFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

// Inicializa o app Firebase (singleton)
export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();

// Conecta ao Firestore usando o Database ID provisionado com cache persistente offline-first
function createFirestoreInstance(): Firestore {
  const dbId = firebaseConfigRaw.firestoreDatabaseId || undefined;
  if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
    try {
      return initializeFirestore(
        app,
        {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager(),
          }),
        },
        dbId
      );
    } catch {
      // Fallback caso já tenha sido inicializado (ex: HMR) ou ambiente restrito
    }
  }
  return dbId ? getFirestore(app, dbId) : getFirestore(app);
}

export const db: Firestore = createFirestoreInstance();

// Validação de conexão inicial com servidor (conforme especificação da integração)
export async function testConnection(): Promise<boolean> {
  try {
    const hojeIso = getLocalCalendarDateIso();
    if (typeof window !== 'undefined') {
      const quotaDate = localStorage.getItem('mefisa_firestore_quota_exhausted_date');
      if (quotaDate && quotaDate !== hojeIso) {
        try {
          localStorage.removeItem('mefisa_firestore_quota_exhausted_date');
        } catch {}
      } else if (quotaDate === hojeIso) {
        return false;
      }
    }
    const docRef = doc(db, 'test', 'connection');
    await Promise.race([
      getDocFromServer(docRef),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4000)),
    ]);
    return true;
  } catch (error: any) {
    const msg = String(error?.message || '');
    const code = String(error?.code || '');
    if (code.includes('resource-exhausted') || msg.includes('resource-exhausted') || msg.includes('Quota limit exceeded')) {
      const hojeIso = getLocalCalendarDateIso();
      try {
        localStorage.setItem('mefisa_firestore_quota_exhausted_date', hojeIso);
      } catch {}
      return false;
    }
    if (
      code.includes('unavailable') ||
      msg.includes('unavailable') ||
      msg.includes('timeout') ||
      msg.includes('offline') ||
      msg.includes('the client is offline')
    ) {
      console.warn('Firebase client is offline or backend connection is unavailable. Operating in local mode.');
      return false;
    }
    logFirestoreError(error, OperationType.GET, 'test/connection');
    return false;
  }
}

// Testa na inicialização apenas no navegador
if (typeof window !== 'undefined') {
  testConnection().catch((err) => {
    console.debug('Verificação inicial Firebase:', err);
  });
}
