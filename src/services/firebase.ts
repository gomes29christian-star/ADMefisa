import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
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

// Conecta ao Firestore usando o Database ID provisionado
export const db = firebaseConfigRaw.firestoreDatabaseId
  ? getFirestore(app, firebaseConfigRaw.firestoreDatabaseId)
  : getFirestore(app);

// Validação de conexão inicial com servidor (conforme especificação da integração)
export async function testConnection(): Promise<boolean> {
  try {
    const hojeIso = new Date().toISOString().split('T')[0];
    if (typeof window !== 'undefined' && localStorage.getItem('mefisa_firestore_quota_exhausted_date') === hojeIso) {
      return false;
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
      const hojeIso = new Date().toISOString().split('T')[0];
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
