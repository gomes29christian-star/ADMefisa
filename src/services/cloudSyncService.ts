/**
 * Serviço de Sincronização em Tempo Real via Firebase Cloud Firestore — Clínica Mefisa
 * Sincroniza Pacientes, Prestadores, Autorizações, Guias, Usuários e Configurações entre múltiplos dispositivos.
 * Possui fila persistente (Outbox) para zero perda de dados offline/erro, reconciliação de exclusões remotas,
 * recuperação automática após reset de cota diária e emissão de status em tempo real.
 */

import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  getDocsFromServer,
  QuerySnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db, OperationType, logFirestoreError, getLocalCalendarDateIso } from './firebase';
import { Paciente, Prestador, GuiaDigitacao } from '../types/clinic';
import { AutorizacaoV2 } from '../types/autorizacao';
import { DeletedRecordsService } from './deletedRecordsService';
import {
  reconstruirPrestadoresDePacientes,
  SEED_DEFAULT_PRESTADOR_IDS,
} from './prestadoresRecoveryService';

type SyncListener = () => void;
type StatusListener = (status: SyncStatusInfo) => void;

export type SyncCollectionName =
  | 'pacientes'
  | 'prestadores'
  | 'autorizacoes'
  | 'guias'
  | 'usuarios'
  | 'configuracoes'
  | 'consumed_backups';

export type SyncConnectionState =
  | 'conectado'
  | 'sincronizando'
  | 'offline'
  | 'cota_excedida'
  | 'erro';

export interface SyncStatusInfo {
  estado: SyncConnectionState;
  pendentesCount: number;
  ultimaSincronizacao: string | null;
  ultimoErro: string | null;
  listenersAtivos: number;
}

export interface SyncOutboxItem {
  key: string;
  collectionName: SyncCollectionName;
  docId: string;
  op: 'upsert' | 'delete';
  payload?: any;
  queuedAt: number;
  attempts: number;
  lastError?: string;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface SnapshotDocLike {
  id: string;
  data(): any;
}

export interface SnapshotChangeLike {
  type: 'added' | 'modified' | 'removed';
  doc: SnapshotDocLike;
}

export interface QuerySnapshotLike {
  empty: boolean;
  size: number;
  metadata?: { fromCache?: boolean };
  forEach(cb: (doc: SnapshotDocLike) => void): void;
  docChanges(): SnapshotChangeLike[];
}

export interface FirestoreSyncAdapter {
  setDocument(collectionName: SyncCollectionName, docId: string, data: Record<string, any>): Promise<void>;
  deleteDocument(collectionName: SyncCollectionName, docId: string): Promise<void>;
  getServerCollection(collectionName: SyncCollectionName): Promise<QuerySnapshotLike>;
  listenCollection(
    collectionName: SyncCollectionName,
    onNext: (snapshot: QuerySnapshotLike) => void,
    onError: (error: any) => void
  ): () => void;
}

export interface CloudSyncManagerOptions {
  adapter?: FirestoreSyncAdapter;
  storage?: StorageLike;
  eventTarget?: { dispatchEvent(event: any): boolean } | null;
  getTodayIso?: () => string;
  isNavigatorOnline?: () => boolean;
}

const QUOTA_EXHAUSTED_STORAGE_KEY = 'mefisa_firestore_quota_exhausted_date';
const OUTBOX_STORAGE_KEY = 'mefisa_sync_outbox_v1';
const LAST_SYNC_STORAGE_KEY = 'mefisa_cloud_last_sync_at_v1';
const SEED_DONE_PREFIX = 'mefisa_cloud_seed_done_v2_';

const CONFIG_STORAGE_MAP: Record<string, { storageKey: string; tipo: string }> = {
  procedimentos_tuss: { storageKey: 'mefisa_procedimentos_tuss_v1', tipo: 'PROCEDIMENTOS_TUSS' },
  feriados_config: { storageKey: 'mefisa_feriados_config_v1', tipo: 'FERIADOS_CONFIG' },
  deleted_records: { storageKey: 'clinica_mefisa_deleted_records_v1', tipo: 'DELETED_RECORDS' },
  preferencias_notificacao: { storageKey: 'mefisa_preferencias_notificacao_v1', tipo: 'PREFERENCIAS_NOTIFICACAO' },
  notificacoes_anomalia: { storageKey: 'mefisa_notificacoes_anomalia_v1', tipo: 'NOTIFICACOES_ANOMALIA' },
  duplicidades_confirmadas: { storageKey: 'mefisa_duplicidades_confirmadas_v1', tipo: 'DUPLICIDADES_CONFIRMADAS' },
  auditoria_geral: { storageKey: 'mefisa_auditoria_geral_v2', tipo: 'AUDITORIA_GERAL' },
  auditoria_pacientes: { storageKey: 'mefisa_auditoria_pacientes_v1', tipo: 'AUDITORIA_PACIENTES' },
  usuarios_deletados: { storageKey: 'clinica_mefisa_usuarios_deletados_v1', tipo: 'USUARIOS_DELETADOS' },
  prestadores_deletados: { storageKey: 'clinica_mefisa_prestadores_deletados_v1', tipo: 'PRESTADORES_DELETADOS' },
  adm_notif_deleted_access: { storageKey: 'clinica_mefisa_adm_notif_deleted_access_v1', tipo: 'ADM_NOTIF_DELETED_ACCESS' },
  app_release_info: { storageKey: 'mefisa_app_release_info_v1', tipo: 'APP_RELEASE_INFO' },
  intro_pdf_scanner_v1: { storageKey: 'mefisa_intro_pdf_scanner_v1_seen_by_user', tipo: 'INTRO_PDF_SCANNER_V1' },
};

/**
 * Garante ID seguro para documento Firestore (^[a-zA-Z0-9_-]{1,128}$)
 */
export function sanitizarDocId(rawId: string): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned || `doc_${Date.now()}`;
}

function limitarTextoRegra(valor: unknown, maxLen: number, fallback: string = ''): string {
  if (valor === null || valor === undefined) return fallback;
  const trimmed = String(valor).trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLen);
}

/**
 * Remove recursivamente propriedades undefined/function/NaN e trunca DataURLs gigantes (>200KB)
 * para garantir que setDoc nunca falhe por campo inválido ou limite de 1MB do Firestore.
 */
export function sanitizarParaFirestore<T>(valor: T): T {
  if (valor === null || valor === undefined) {
    return null as T;
  }
  if (typeof valor === 'number') {
    return (Number.isFinite(valor) ? valor : 0) as T;
  }
  if (typeof valor === 'string') {
    if (valor.startsWith('data:') && valor.length > 200000) {
      return '' as T;
    }
    return valor;
  }
  if (typeof valor === 'boolean') {
    return valor;
  }
  if (Array.isArray(valor)) {
    return valor
      .filter((item) => item !== undefined && typeof item !== 'function')
      .map((item) => sanitizarParaFirestore(item)) as T;
  }
  if (typeof valor === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(valor as Record<string, any>)) {
      if (v === undefined || typeof v === 'function') continue;
      out[k] = sanitizarParaFirestore(v);
    }
    return out as T;
  }
  return valor;
}

function serializarConfiguracaoCompacta(dados: unknown, maxBytes: number = 820000): string {
  const sanitized = sanitizarParaFirestore(dados);
  let json = JSON.stringify(sanitized ?? null);
  if (json.length <= maxBytes) return json;

  if (Array.isArray(sanitized)) {
    let arr = [...sanitized];
    while (arr.length > 1) {
      const nextLen = Math.max(1, Math.floor(arr.length * 0.75));
      arr = arr.slice(0, nextLen);
      json = JSON.stringify(arr);
      if (json.length <= maxBytes) return json;
    }
  }
  return json.slice(0, maxBytes);
}

function createDefaultFirestoreAdapter(): FirestoreSyncAdapter {
  return {
    async setDocument(collectionName, docId, data) {
      const ref = doc(db, collectionName, docId);
      await setDoc(ref, data, { merge: true });
    },
    async deleteDocument(collectionName, docId) {
      const ref = doc(db, collectionName, docId);
      await deleteDoc(ref);
    },
    async getServerCollection(collectionName) {
      const colRef = collection(db, collectionName);
      try {
        return await Promise.race([
          getDocsFromServer(colRef),
          new Promise<QuerySnapshot<DocumentData>>((_, reject) =>
            setTimeout(() => reject(new Error('timeout')), 6500)
          ),
        ]);
      } catch (err: any) {
        const msg = String(err?.message || '').toLowerCase();
        const code = String(err?.code || '').toLowerCase();
        // Se for erro de timeout/rede, propaga para sinalizar offline ao invés de ler cache obsoleto como verdade do servidor
        if (
          code.includes('unavailable') ||
          code.includes('resource-exhausted') ||
          msg.includes('offline') ||
          msg.includes('timeout') ||
          msg.includes('quota')
        ) {
          throw err;
        }
        return await getDocs(colRef);
      }
    },
    listenCollection(collectionName, onNext, onError) {
      return onSnapshot(
        collection(db, collectionName),
        { includeMetadataChanges: true },
        (snapshot) => onNext(snapshot),
        (error) => onError(error)
      );
    },
  };
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {}
  return null;
}

export class CloudSyncManager {
  private isInitialized = false;
  private listeners: SyncListener[] = [];
  private statusListeners: StatusListener[] = [];
  private unsubscribers: Array<() => void> = [];
  private quotaExceeded = false;
  private warnedQuotaThisSession = false;
  private pacientesSnapshotRecebido = false;
  private prestadoresSnapshotRecebido = false;
  private prestadoresRemotosTemReais = false;
  private autoRecoveryEmAndamento = false;
  private configuracoesServerChecked = false;
  private flushInFlight: Promise<{
    flushed: number;
    remaining: number;
    failedQuota: boolean;
    failedOffline: boolean;
  }> | null = null;
  private initialUploadExecuted = false;
  private lastResumeSyncAt = 0;

  private adapter: FirestoreSyncAdapter;
  private storageOverride?: StorageLike | null;
  private eventTargetOverride?: { dispatchEvent(event: any): boolean } | null;
  private getTodayIsoFn: () => string;
  private isNavigatorOnlineFn: () => boolean;

  private status: SyncStatusInfo = {
    estado: 'conectado',
    pendentesCount: 0,
    ultimaSincronizacao: null,
    ultimoErro: null,
    listenersAtivos: 0,
  };

  constructor(options: CloudSyncManagerOptions = {}) {
    this.adapter = options.adapter || createDefaultFirestoreAdapter();
    this.storageOverride = options.storage;
    this.eventTargetOverride = options.eventTarget;
    this.getTodayIsoFn = options.getTodayIso || (() => getLocalCalendarDateIso());
    this.isNavigatorOnlineFn =
      options.isNavigatorOnline ||
      (() => (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true));

    this.checkInitialQuotaState();
    this.refreshOutboxMetrics();
    const savedLastSync = this.readStorage(LAST_SYNC_STORAGE_KEY);
    if (savedLastSync) {
      this.status.ultimaSincronizacao = savedLastSync;
    }
  }

  private getStorage(): StorageLike | null {
    if (this.storageOverride !== undefined) return this.storageOverride;
    return getDefaultStorage();
  }

  private readStorage(key: string): string | null {
    try {
      return this.getStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }

  private writeStorage(key: string, value: string): void {
    try {
      this.getStorage()?.setItem(key, value);
    } catch {}
  }

  private removeStorage(key: string): void {
    try {
      this.getStorage()?.removeItem(key);
    } catch {}
  }

  private getHojeIso(): string {
    return this.getTodayIsoFn();
  }

  private checkInitialQuotaState(): void {
    const storedDate = this.readStorage(QUOTA_EXHAUSTED_STORAGE_KEY);
    if (storedDate && storedDate === this.getHojeIso()) {
      this.quotaExceeded = true;
      this.status.estado = 'cota_excedida';
    } else {
      this.quotaExceeded = false;
      if (storedDate && storedDate !== this.getHojeIso()) {
        this.removeStorage(QUOTA_EXHAUSTED_STORAGE_KEY);
      }
    }
  }

  public isQuotaExceeded(): boolean {
    const hoje = this.getHojeIso();
    const storedDate = this.readStorage(QUOTA_EXHAUSTED_STORAGE_KEY);

    if (storedDate && storedDate !== hoje) {
      // Virou o dia! Libera cota automaticamente para retomar a sincronização
      this.quotaExceeded = false;
      this.warnedQuotaThisSession = false;
      this.removeStorage(QUOTA_EXHAUSTED_STORAGE_KEY);
      if (this.status.estado === 'cota_excedida') {
        this.updateStatus({ estado: 'conectado', ultimoErro: null });
      }
      return false;
    }

    if (storedDate === hoje) {
      this.quotaExceeded = true;
      return true;
    }

    if (this.quotaExceeded) {
      // Caso a flag em memória tenha ficado presa de ontem sem storage
      return true;
    }

    return false;
  }

  private updateStatus(partial: Partial<SyncStatusInfo>): void {
    this.status = {
      ...this.status,
      ...partial,
      listenersAtivos: this.unsubscribers.length,
    };
    this.statusListeners.forEach((l) => {
      try {
        l({ ...this.status });
      } catch {}
    });
    this.dispatchWindowEvent('cloud_sync_status_changed');
  }

  public isConfiguracoesServerChecked(): boolean {
    return this.configuracoesServerChecked;
  }

  public getStatus(): SyncStatusInfo {
    const outbox = this.loadOutbox();
    return {
      ...this.status,
      pendentesCount: outbox.length,
      listenersAtivos: this.unsubscribers.length,
    };
  }

  public subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.push(listener);
    try {
      listener(this.getStatus());
    } catch {}
    return () => {
      this.statusListeners = this.statusListeners.filter((l) => l !== listener);
    };
  }

  private loadOutbox(): SyncOutboxItem[] {
    try {
      const raw = this.readStorage(OUTBOX_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private saveOutbox(items: SyncOutboxItem[]): void {
    this.writeStorage(OUTBOX_STORAGE_KEY, JSON.stringify(items));
    this.updateStatus({ pendentesCount: items.length });
  }

  private refreshOutboxMetrics(): void {
    const outbox = this.loadOutbox();
    this.status.pendentesCount = outbox.length;
    if (!this.isNavigatorOnlineFn()) {
      this.status.estado = 'offline';
    } else if (this.isQuotaExceeded()) {
      this.status.estado = 'cota_excedida';
    }
  }

  private enqueueOutbox(
    collectionName: SyncCollectionName,
    docId: string,
    op: 'upsert' | 'delete',
    payload?: any
  ): number {
    const key = `${collectionName}::${docId}`;
    const queuedAt = Date.now() + Math.random();
    const outbox = this.loadOutbox().filter((item) => item.key !== key);
    outbox.push({
      key,
      collectionName,
      docId,
      op,
      payload,
      queuedAt,
      attempts: 0,
    });
    this.saveOutbox(outbox);
    return queuedAt;
  }

  private dequeueOutboxIfMatching(collectionName: SyncCollectionName, docId: string, queuedAt: number): void {
    const key = `${collectionName}::${docId}`;
    const outbox = this.loadOutbox();
    const next = outbox.filter((item) => !(item.key === key && item.queuedAt === queuedAt));
    if (next.length !== outbox.length) {
      this.saveOutbox(next);
    }
  }

  private getPendingOutboxForCollection(collectionName: SyncCollectionName): {
    upserts: Map<string, any>;
    deletes: Set<string>;
  } {
    const outbox = this.loadOutbox();
    const upserts = new Map<string, any>();
    const deletes = new Set<string>();
    for (const item of outbox) {
      if (item.collectionName !== collectionName) continue;
      if (item.op === 'upsert' && item.payload) {
        upserts.set(item.docId, item.payload);
        if (item.payload.id) upserts.set(String(item.payload.id), item.payload);
      } else if (item.op === 'delete') {
        deletes.add(item.docId);
      }
    }
    return { upserts, deletes };
  }

  private isSeedDone(collectionName: SyncCollectionName): boolean {
    return this.readStorage(`${SEED_DONE_PREFIX}${collectionName}`) === 'true';
  }

  private markSeedDone(collectionName: SyncCollectionName): void {
    if (this.readStorage(`${SEED_DONE_PREFIX}${collectionName}`) !== 'true') {
      this.writeStorage(`${SEED_DONE_PREFIX}${collectionName}`, 'true');
    }
  }

  private markSyncSuccess(): void {
    const nowIso = new Date().toISOString();
    this.writeStorage(LAST_SYNC_STORAGE_KEY, nowIso);
    const remaining = this.loadOutbox().length;
    this.updateStatus({
      estado: remaining > 0 ? 'sincronizando' : 'conectado',
      pendentesCount: remaining,
      ultimaSincronizacao: nowIso,
      ultimoErro: null,
    });
  }

  private isOfflineOrTransientError(error: any): boolean {
    const code = String(error?.code || '').toLowerCase();
    const msg = String(error?.message || error || '').toLowerCase();
    return (
      code.includes('unavailable') ||
      code.includes('deadline-exceeded') ||
      code.includes('aborted') ||
      code.includes('cancelled') ||
      code.includes('network') ||
      msg.includes('unavailable') ||
      msg.includes('offline') ||
      msg.includes('timeout') ||
      msg.includes('failed to fetch') ||
      msg.includes('networkerror') ||
      msg.includes('the client is offline')
    );
  }

  private isQuotaError(error: any): boolean {
    const code = String(error?.code || '').toLowerCase();
    const msg = String(error?.message || error || '').toLowerCase();
    return (
      code.includes('resource-exhausted') ||
      msg.includes('resource-exhausted') ||
      msg.includes('quota limit exceeded') ||
      msg.includes('quota exceeded')
    );
  }

  private handleFirestoreError(
    error: any,
    operationType: OperationType = OperationType.WRITE,
    path: string | null = null
  ): 'quota' | 'offline' | 'error' {
    if (this.isQuotaError(error)) {
      this.quotaExceeded = true;
      this.writeStorage(QUOTA_EXHAUSTED_STORAGE_KEY, this.getHojeIso());

      if (!this.warnedQuotaThisSession) {
        this.warnedQuotaThisSession = true;
        console.warn(
          'Sincronização em nuvem pausada: Cota diária gratuita do Firestore esgotada. As alterações seguem salvas na fila local para reenvio automático.'
        );
      }
      this.unsubscribeAll();
      this.updateStatus({
        estado: 'cota_excedida',
        ultimoErro: 'Cota diária do Firestore atingida. Alterações pendentes salvas na fila local.',
      });
      return 'quota';
    }

    if (this.isOfflineOrTransientError(error) || !this.isNavigatorOnlineFn()) {
      this.updateStatus({
        estado: 'offline',
        ultimoErro: 'Sem conexão estável com a nuvem. Alterações aguardando reconexão.',
      });
      return 'offline';
    }

    logFirestoreError(error, operationType, path);
    this.updateStatus({
      estado: 'erro',
      ultimoErro: error instanceof Error ? error.message : String(error),
    });
    return 'error';
  }

  public unsubscribeAll(): void {
    this.unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {}
    });
    this.unsubscribers = [];
    this.updateStatus({});
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private dispatchWindowEvent(name: string): void {
    const target = this.eventTargetOverride !== undefined ? this.eventTargetOverride : typeof window !== 'undefined' ? window : null;
    if (!target) return;
    try {
      if (typeof CustomEvent !== 'undefined') {
        target.dispatchEvent(new CustomEvent(name));
      } else if (typeof Event !== 'undefined') {
        target.dispatchEvent(new Event(name));
      }
    } catch {}
  }

  private emitEvents(eventNames: string[]): void {
    eventNames.forEach((name) => this.dispatchWindowEvent(name));
    this.dispatchWindowEvent('cloud_sync_updated');
    const target = this.eventTargetOverride !== undefined ? this.eventTargetOverride : typeof window !== 'undefined' ? window : null;
    if (target) {
      try {
        if (typeof Event !== 'undefined') {
          target.dispatchEvent(new Event('storage'));
        }
      } catch {}
    }
    this.notify();
  }

  private notify() {
    this.listeners.forEach((l) => {
      try {
        l();
      } catch (e) {
        console.error('Erro em listener do CloudSync:', e);
      }
    });
  }

  private sanitizarPacientePayload(paciente: Paciente): Record<string, any> {
    const docId = sanitizarDocId(paciente.id);
    return sanitizarParaFirestore({
      ...paciente,
      id: docId,
      nome: limitarTextoRegra(paciente.nome, 200, 'Paciente Sem Nome'),
    });
  }

  private sanitizarPrestadorPayload(prestador: Prestador): Record<string, any> {
    const docId = sanitizarDocId(prestador.id);
    return sanitizarParaFirestore({
      ...prestador,
      id: docId,
      nome: limitarTextoRegra(prestador.nome, 200, 'Prestador'),
    });
  }

  private sanitizarAutorizacaoPayload(autorizacao: AutorizacaoV2): Record<string, any> {
    const docId = sanitizarDocId(autorizacao.id);
    return sanitizarParaFirestore({
      ...autorizacao,
      id: docId,
      pacienteNome: limitarTextoRegra(autorizacao.pacienteNome, 200, 'Paciente'),
    });
  }

  private sanitizarGuiaPayload(guia: GuiaDigitacao): Record<string, any> {
    const docId = sanitizarDocId(guia.id);
    return sanitizarParaFirestore({
      ...guia,
      id: docId,
      numeroGuia: limitarTextoRegra(guia.numeroGuia, 128, ''),
    });
  }

  private sanitizarUsuarioPayload(usuario: any): Record<string, any> {
    const docId = sanitizarDocId(usuario.id);
    return sanitizarParaFirestore({
      ...usuario,
      id: docId,
      nome: limitarTextoRegra(usuario.nome, 200, 'Usuário'),
    });
  }

  private async executarOperacaoNuvem(
    collectionName: SyncCollectionName,
    docId: string,
    op: 'upsert' | 'delete',
    payload?: any
  ): Promise<void> {
    const queuedAt = this.enqueueOutbox(collectionName, docId, op, payload);

    if (this.isQuotaExceeded()) {
      this.updateStatus({ estado: 'cota_excedida' });
      return;
    }

    if (!this.isNavigatorOnlineFn()) {
      this.updateStatus({ estado: 'offline' });
      return;
    }

    try {
      this.updateStatus({ estado: 'sincronizando' });
      if (op === 'upsert') {
        await this.adapter.setDocument(collectionName, docId, payload);
      } else {
        await this.adapter.deleteDocument(collectionName, docId);
      }
      this.dequeueOutboxIfMatching(collectionName, docId, queuedAt);
      this.markSeedDone(collectionName);
      this.markSyncSuccess();
    } catch (e: any) {
      const kind = this.handleFirestoreError(
        e,
        op === 'delete' ? OperationType.DELETE : OperationType.WRITE,
        `${collectionName}/${docId}`
      );
      if (kind === 'error') {
        // Incrementa contador de tentativa e registra último erro mantendo na fila por segurança até 5 falhas definitivas
        const outbox = this.loadOutbox();
        const updated = outbox
          .map((item) =>
            item.key === `${collectionName}::${docId}` && item.queuedAt === queuedAt
              ? { ...item, attempts: (item.attempts || 0) + 1, lastError: e?.message || String(e) }
              : item
          )
          .filter((item) => item.attempts < 5);
        this.saveOutbox(updated);
      }
    }
  }

  /**
   * Reenvia todas as alterações pendentes na fila local (Outbox) para o Firestore
   */
  public async flushOutbox(): Promise<{
    flushed: number;
    remaining: number;
    failedQuota: boolean;
    failedOffline: boolean;
  }> {
    if (this.flushInFlight) {
      return this.flushInFlight;
    }

    const runner = async () => {
      const outbox = this.loadOutbox();
      if (outbox.length === 0) {
        return { flushed: 0, remaining: 0, failedQuota: false, failedOffline: false };
      }

      if (this.isQuotaExceeded()) {
        this.updateStatus({ estado: 'cota_excedida' });
        return { flushed: 0, remaining: outbox.length, failedQuota: true, failedOffline: false };
      }

      if (!this.isNavigatorOnlineFn()) {
        this.updateStatus({ estado: 'offline' });
        return { flushed: 0, remaining: outbox.length, failedQuota: false, failedOffline: true };
      }

      this.updateStatus({ estado: 'sincronizando' });
      let flushed = 0;
      let failedQuota = false;
      let failedOffline = false;

      const CHUNK_SIZE = 10;
      for (let i = 0; i < outbox.length; i += CHUNK_SIZE) {
        if (this.isQuotaExceeded()) {
          failedQuota = true;
          break;
        }
        const batch = outbox.slice(i, i + CHUNK_SIZE);
        await Promise.all(
          batch.map(async (item) => {
            try {
              if (item.op === 'upsert') {
                await this.adapter.setDocument(item.collectionName, item.docId, item.payload);
              } else {
                await this.adapter.deleteDocument(item.collectionName, item.docId);
              }
              this.dequeueOutboxIfMatching(item.collectionName, item.docId, item.queuedAt);
              this.markSeedDone(item.collectionName);
              flushed++;
            } catch (err: any) {
              const kind = this.handleFirestoreError(
                err,
                item.op === 'delete' ? OperationType.DELETE : OperationType.WRITE,
                `${item.collectionName}/${item.docId}`
              );
              if (kind === 'quota') failedQuota = true;
              if (kind === 'offline') failedOffline = true;
              if (kind === 'error') {
                const current = this.loadOutbox()
                  .map((x) =>
                    x.key === item.key && x.queuedAt === item.queuedAt
                      ? { ...x, attempts: (x.attempts || 0) + 1, lastError: err?.message || String(err) }
                      : x
                  )
                  .filter((x) => x.attempts < 5);
                this.saveOutbox(current);
              }
            }
          })
        );
        if (failedQuota || failedOffline) break;
      }

      const remaining = this.loadOutbox().length;
      if (flushed > 0 && !failedQuota && !failedOffline) {
        this.markSyncSuccess();
      } else {
        this.updateStatus({ pendentesCount: remaining });
      }

      return { flushed, remaining, failedQuota, failedOffline };
    };

    this.flushInFlight = runner().finally(() => {
      this.flushInFlight = null;
    });
    return this.flushInFlight;
  }

  private getIdsPacientesDeletadosLixeira(): Set<string> {
    try {
      const raw = this.readStorage('clinica_mefisa_deleted_records_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return new Set(
            parsed
              .filter((r: any) => r?.tipo === 'paciente' && r?.dadosOriginais?.id)
              .map((r: any) => String(r.dadosOriginais.id))
          );
        }
      }
    } catch {}
    if (typeof window !== 'undefined') {
      try {
        const deletedRegs = DeletedRecordsService.obterRegistrosDeletados();
        return new Set(
          deletedRegs
            .filter((r) => r.tipo === 'paciente' && r.dadosOriginais?.id)
            .map((r) => String(r.dadosOriginais.id))
        );
      } catch {}
    }
    return new Set();
  }

  private getIdsPrestadoresExcluidos(): Set<string> {
    try {
      const rawDel = this.readStorage('clinica_mefisa_prestadores_deletados_v1');
      if (rawDel) {
        const arr = JSON.parse(rawDel);
        if (Array.isArray(arr)) return new Set(arr.filter(Boolean).map(String));
      }
    } catch {}
    return new Set();
  }

  private getIdsUsuariosExcluidos(): Set<string> {
    try {
      const rawDel = this.readStorage('clinica_mefisa_usuarios_deletados_v1');
      if (rawDel) {
        const arr = JSON.parse(rawDel);
        if (Array.isArray(arr)) return new Set(arr.filter((u: any) => u?.id).map((u: any) => String(u.id)));
      }
    } catch {}
    return new Set();
  }

  private aplicarSnapshotPacientes(snapshot: QuerySnapshotLike): boolean {
    const isAuthoritativeServer = snapshot.metadata?.fromCache !== true;
    const remotos: Paciente[] = [];
    const removidosIds = new Set<string>();

    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        const d = change.doc.data() as Paciente;
        removidosIds.add(d?.id || change.doc.id);
      }
    });

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Paciente;
      if (data && data.id && data.nome) {
        remotos.push(data);
      }
    });

    if (remotos.length > 0) {
      this.markSeedDone('pacientes');
    }

    const { upserts: pendingUpserts, deletes: pendingDeletes } = this.getPendingOutboxForCollection('pacientes');
    const localRaw = this.readStorage('mefisa_pacientes_v2');
    const localList: Paciente[] = localRaw ? JSON.parse(localRaw) : [];

    // Se servidor veio vazio e seed inicial nunca foi feito mas existem dados locais, não apaga dados locais antes do seed subir
    if (isAuthoritativeServer && remotos.length === 0 && removidosIds.size === 0 && !this.isSeedDone('pacientes')) {
      this.pacientesSnapshotRecebido = true;
      if (localList.length > 0) {
        this.dispararUploadInicialColecao('pacientes', localList).catch(() => {});
      }
      return false;
    }

    if (!isAuthoritativeServer && remotos.length === 0 && removidosIds.size === 0) {
      return false;
    }

    const idsDeletados = this.getIdsPacientesDeletadosLixeira();
    const remoteIds = new Set<string>();
    remotos.forEach((p) => {
      if (p?.id) {
        remoteIds.add(String(p.id));
        remoteIds.add(sanitizarDocId(p.id));
      }
    });

    const podePodarAusentesDoServidor =
      isAuthoritativeServer && (remotos.length > 0 || this.isSeedDone('pacientes') || removidosIds.size > 0);

    const map = new Map<string, Paciente>();

    localList.forEach((p) => {
      if (!p || !p.id) return;
      const pSanId = sanitizarDocId(p.id);
      if (idsDeletados.has(p.id) || removidosIds.has(p.id) || removidosIds.has(pSanId)) return;
      if (pendingDeletes.has(p.id) || pendingDeletes.has(pSanId)) return;

      const temAlteracaoPendente = pendingUpserts.has(p.id) || pendingUpserts.has(pSanId);
      if (podePodarAusentesDoServidor && !temAlteracaoPendente && !remoteIds.has(p.id) && !remoteIds.has(pSanId)) {
        // Excluído remotamente em outro computador
        return;
      }
      map.set(p.id, p);
    });

    remotos.forEach((p) => {
      if (!p || !p.id) return;
      const pSanId = sanitizarDocId(p.id);
      if (idsDeletados.has(p.id)) return;
      if (pendingDeletes.has(p.id) || pendingDeletes.has(pSanId)) return;
      if (pendingUpserts.has(p.id) || pendingUpserts.has(pSanId)) {
        const localPending = pendingUpserts.get(p.id) || pendingUpserts.get(pSanId);
        if (localPending) {
          map.set(localPending.id || p.id, localPending);
          return;
        }
      }
      map.set(p.id, p);
    });

    // Garante que qualquer item recém-adicionado offline no outbox também apareça
    pendingUpserts.forEach((localPending) => {
      if (localPending?.id && !idsDeletados.has(localPending.id) && !map.has(localPending.id)) {
        map.set(localPending.id, localPending);
      }
    });

    this.pacientesSnapshotRecebido = true;
    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    let mudou = false;
    if (localRaw !== nextJson) {
      this.writeStorage('mefisa_pacientes_v2', nextJson);
      this.emitEvents(['pacientes_updated', 'paciente_dados_globalmente_atualizados']);
      mudou = true;
    }
    this.verificarAutoRestauracaoPrestadores().catch(() => {});
    return mudou;
  }

  private aplicarSnapshotPrestadores(snapshot: QuerySnapshotLike): boolean {
    const isAuthoritativeServer = snapshot.metadata?.fromCache !== true;
    const remotos: Prestador[] = [];
    const removidosIds = new Set<string>();

    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        const d = change.doc.data() as Prestador;
        removidosIds.add(d?.id || change.doc.id);
      }
    });

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as Prestador;
      if (data && data.id && data.nome) {
        remotos.push(data);
      }
    });

    this.prestadoresSnapshotRecebido = true;
    this.prestadoresRemotosTemReais = remotos.some(
      (p) => p?.id && !SEED_DEFAULT_PRESTADOR_IDS.has(p.id)
    );

    if (remotos.length > 0) {
      this.markSeedDone('prestadores');
    }

    const { upserts: pendingUpserts, deletes: pendingDeletes } = this.getPendingOutboxForCollection('prestadores');
    const localRaw = this.readStorage('clinica_mefisa_prestadores_v2');
    const localList: Prestador[] = localRaw ? JSON.parse(localRaw) : [];

    if (remotos.length === 0 && removidosIds.size === 0) {
      if (isAuthoritativeServer && !this.isSeedDone('prestadores')) {
        const reaisLocais = localList.filter((pr) => pr?.id && !SEED_DEFAULT_PRESTADOR_IDS.has(pr.id));
        if (reaisLocais.length > 0) {
          this.dispararUploadInicialColecao('prestadores', reaisLocais).catch(() => {});
        }
      }
      this.verificarAutoRestauracaoPrestadores().catch(() => {});
      if (!isAuthoritativeServer || !this.isSeedDone('prestadores')) {
        return false;
      }
    }

    const excluidosIds = this.getIdsPrestadoresExcluidos();
    const remoteIds = new Set<string>();
    remotos.forEach((p) => {
      if (p?.id) {
        remoteIds.add(String(p.id));
        remoteIds.add(sanitizarDocId(p.id));
      }
    });

    const podePodarAusentesDoServidor =
      isAuthoritativeServer && (remotos.length > 0 || this.isSeedDone('prestadores') || removidosIds.size > 0);

    const map = new Map<string, Prestador>();
    localList.forEach((p) => {
      if (!p || !p.id) return;
      const pSanId = sanitizarDocId(p.id);
      if (removidosIds.has(p.id) || removidosIds.has(pSanId)) return;
      if (pendingDeletes.has(p.id) || pendingDeletes.has(pSanId)) return;
      if (excluidosIds.has(p.id)) return;
      if (this.prestadoresRemotosTemReais && SEED_DEFAULT_PRESTADOR_IDS.has(p.id) && !remoteIds.has(p.id)) return;

      const temAlteracaoPendente = pendingUpserts.has(p.id) || pendingUpserts.has(pSanId);
      if (
        podePodarAusentesDoServidor &&
        !temAlteracaoPendente &&
        !SEED_DEFAULT_PRESTADOR_IDS.has(p.id) &&
        !remoteIds.has(p.id) &&
        !remoteIds.has(pSanId)
      ) {
        return;
      }
      map.set(p.id, p);
    });

    remotos.forEach((p) => {
      if (!p || !p.id) return;
      const pSanId = sanitizarDocId(p.id);
      if (pendingDeletes.has(p.id) || pendingDeletes.has(pSanId)) return;
      if (pendingUpserts.has(p.id) || pendingUpserts.has(pSanId)) {
        const localPending = pendingUpserts.get(p.id) || pendingUpserts.get(pSanId);
        if (localPending) {
          map.set(localPending.id || p.id, localPending);
          return;
        }
      }
      map.set(p.id, p);
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    let mudou = false;
    if (localRaw !== nextJson) {
      this.writeStorage('clinica_mefisa_prestadores_v2', nextJson);
      this.emitEvents(['prestadores_updated']);
      mudou = true;
    }
    if (!this.prestadoresRemotosTemReais) {
      this.verificarAutoRestauracaoPrestadores().catch(() => {});
    }
    return mudou;
  }

  /**
   * Quando a coleção remota de prestadores não possui registros reais (ex: limpa/vazia após troca de navegador),
   * reconstrói automaticamente Doutores Mefisa e Prestadores a partir dos pacientes sincronizados
   * e envia em lotes controlados para o Firestore.
   */
  public async verificarAutoRestauracaoPrestadores(): Promise<number> {
    if (
      this.autoRecoveryEmAndamento ||
      !this.pacientesSnapshotRecebido ||
      !this.prestadoresSnapshotRecebido ||
      this.prestadoresRemotosTemReais
    ) {
      return 0;
    }

    let pacientes: Paciente[] = [];
    let autorizacoes: AutorizacaoV2[] = [];
    let existentes: Prestador[] = [];
    const excluidosIds = this.getIdsPrestadoresExcluidos();

    try {
      const rawPac = this.readStorage('mefisa_pacientes_v2');
      if (rawPac) pacientes = JSON.parse(rawPac);
    } catch {}
    if (!Array.isArray(pacientes) || pacientes.length === 0) return 0;

    try {
      const rawAut = this.readStorage('clinica_mefisa_autorizacoes_v2');
      if (rawAut) autorizacoes = JSON.parse(rawAut);
    } catch {}
    try {
      const rawPrest = this.readStorage('clinica_mefisa_prestadores_v2');
      if (rawPrest) existentes = JSON.parse(rawPrest);
    } catch {}

    const resultado = reconstruirPrestadoresDePacientes(
      pacientes,
      Array.isArray(existentes) ? existentes : [],
      excluidosIds,
      Array.isArray(autorizacoes) ? autorizacoes : []
    );

    const reaisReconstruidos = resultado.prestadores.filter(
      (p) => p?.id && !SEED_DEFAULT_PRESTADOR_IDS.has(p.id)
    );
    if (reaisReconstruidos.length === 0) return 0;

    this.autoRecoveryEmAndamento = true;
    try {
      const jsonNext = JSON.stringify(resultado.prestadores);
      this.writeStorage('clinica_mefisa_prestadores_v2', jsonNext);
      this.emitEvents(['prestadores_updated']);

      if (!this.isQuotaExceeded()) {
        const CHUNK_SIZE = 20;
        for (let i = 0; i < resultado.prestadores.length; i += CHUNK_SIZE) {
          if (this.isQuotaExceeded()) break;
          const lote = resultado.prestadores.slice(i, i + CHUNK_SIZE);
          await Promise.all(
            lote.map((pr) =>
              pr?.id && pr?.nome ? this.salvarPrestadorNuvem(pr).catch(() => {}) : Promise.resolve()
            )
          );
        }
        this.prestadoresRemotosTemReais = true;
      }

      return reaisReconstruidos.length;
    } finally {
      this.autoRecoveryEmAndamento = false;
    }
  }

  private aplicarSnapshotAutorizacoes(snapshot: QuerySnapshotLike): boolean {
    const isAuthoritativeServer = snapshot.metadata?.fromCache !== true;
    const remotos: AutorizacaoV2[] = [];
    const removidosIds = new Set<string>();

    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        const d = change.doc.data() as AutorizacaoV2;
        removidosIds.add(d?.id || change.doc.id);
      }
    });

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as AutorizacaoV2;
      if (data && data.id) {
        remotos.push(data);
      }
    });

    if (remotos.length > 0) {
      this.markSeedDone('autorizacoes');
    }

    const { upserts: pendingUpserts, deletes: pendingDeletes } = this.getPendingOutboxForCollection('autorizacoes');
    const localRaw = this.readStorage('clinica_mefisa_autorizacoes_v2');
    const localList: AutorizacaoV2[] = localRaw ? JSON.parse(localRaw) : [];

    if (isAuthoritativeServer && remotos.length === 0 && removidosIds.size === 0 && !this.isSeedDone('autorizacoes')) {
      if (localList.length > 0) {
        this.dispararUploadInicialColecao('autorizacoes', localList).catch(() => {});
      }
      return false;
    }

    if (!isAuthoritativeServer && remotos.length === 0 && removidosIds.size === 0) {
      return false;
    }

    const remoteIds = new Set<string>();
    remotos.forEach((a) => {
      if (a?.id) {
        remoteIds.add(String(a.id));
        remoteIds.add(sanitizarDocId(a.id));
      }
    });

    const podePodarAusentesDoServidor =
      isAuthoritativeServer && (remotos.length > 0 || this.isSeedDone('autorizacoes') || removidosIds.size > 0);

    const map = new Map<string, AutorizacaoV2>();
    localList.forEach((a) => {
      if (!a || !a.id) return;
      const aSanId = sanitizarDocId(a.id);
      if (removidosIds.has(a.id) || removidosIds.has(aSanId)) return;
      if (pendingDeletes.has(a.id) || pendingDeletes.has(aSanId)) return;

      const temAlteracaoPendente = pendingUpserts.has(a.id) || pendingUpserts.has(aSanId);
      if (podePodarAusentesDoServidor && !temAlteracaoPendente && !remoteIds.has(a.id) && !remoteIds.has(aSanId)) {
        // Excluída remotamente em outro computador
        return;
      }
      map.set(a.id, a);
    });

    remotos.forEach((a) => {
      if (!a || !a.id) return;
      const aSanId = sanitizarDocId(a.id);
      if (pendingDeletes.has(a.id) || pendingDeletes.has(aSanId)) return;
      if (pendingUpserts.has(a.id) || pendingUpserts.has(aSanId)) {
        const localPending = pendingUpserts.get(a.id) || pendingUpserts.get(aSanId);
        if (localPending) {
          map.set(localPending.id || a.id, localPending);
          return;
        }
      }
      map.set(a.id, a);
    });

    pendingUpserts.forEach((localPending) => {
      if (localPending?.id && !map.has(localPending.id)) {
        map.set(localPending.id, localPending);
      }
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    if (localRaw !== nextJson) {
      this.writeStorage('clinica_mefisa_autorizacoes_v2', nextJson);
      this.emitEvents(['autorizacoes_updated']);
      return true;
    }
    return false;
  }

  private aplicarSnapshotGuias(snapshot: QuerySnapshotLike): boolean {
    const isAuthoritativeServer = snapshot.metadata?.fromCache !== true;
    const remotos: GuiaDigitacao[] = [];
    const removidosIds = new Set<string>();

    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        const d = change.doc.data() as GuiaDigitacao;
        removidosIds.add(d?.id || change.doc.id);
      }
    });

    snapshot.forEach((docSnap) => {
      const data = docSnap.data() as GuiaDigitacao;
      if (data && data.id) {
        remotos.push(data);
      }
    });

    if (remotos.length > 0) {
      this.markSeedDone('guias');
    }

    const { upserts: pendingUpserts, deletes: pendingDeletes } = this.getPendingOutboxForCollection('guias');
    const localRaw = this.readStorage('clinica_mefisa_guias_faturamento_v2');
    const localList: GuiaDigitacao[] = localRaw ? JSON.parse(localRaw) : [];

    if (isAuthoritativeServer && remotos.length === 0 && removidosIds.size === 0 && !this.isSeedDone('guias')) {
      if (localList.length > 0) {
        this.dispararUploadInicialColecao('guias', localList).catch(() => {});
      }
      return false;
    }

    if (!isAuthoritativeServer && remotos.length === 0 && removidosIds.size === 0) {
      return false;
    }

    const remoteIds = new Set<string>();
    remotos.forEach((g) => {
      if (g?.id) {
        remoteIds.add(String(g.id));
        remoteIds.add(sanitizarDocId(g.id));
      }
    });

    const podePodarAusentesDoServidor =
      isAuthoritativeServer && (remotos.length > 0 || this.isSeedDone('guias') || removidosIds.size > 0);

    const map = new Map<string, GuiaDigitacao>();
    localList.forEach((g) => {
      if (!g || !g.id) return;
      const gSanId = sanitizarDocId(g.id);
      if (removidosIds.has(g.id) || removidosIds.has(gSanId)) return;
      if (pendingDeletes.has(g.id) || pendingDeletes.has(gSanId)) return;

      const temAlteracaoPendente = pendingUpserts.has(g.id) || pendingUpserts.has(gSanId);
      if (podePodarAusentesDoServidor && !temAlteracaoPendente && !remoteIds.has(g.id) && !remoteIds.has(gSanId)) {
        return;
      }
      map.set(g.id, g);
    });

    remotos.forEach((g) => {
      if (!g || !g.id) return;
      const gSanId = sanitizarDocId(g.id);
      if (pendingDeletes.has(g.id) || pendingDeletes.has(gSanId)) return;
      if (pendingUpserts.has(g.id) || pendingUpserts.has(gSanId)) {
        const localPending = pendingUpserts.get(g.id) || pendingUpserts.get(gSanId);
        if (localPending) {
          map.set(localPending.id || g.id, localPending);
          return;
        }
      }
      map.set(g.id, g);
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    if (localRaw !== nextJson) {
      this.writeStorage('clinica_mefisa_guias_faturamento_v2', nextJson);
      this.emitEvents(['guias_updated']);
      return true;
    }
    return false;
  }

  private aplicarSnapshotUsuarios(snapshot: QuerySnapshotLike): boolean {
    const isAuthoritativeServer = snapshot.metadata?.fromCache !== true;
    const remotos: any[] = [];
    const removidosIds = new Set<string>();

    snapshot.docChanges().forEach((change) => {
      if (change.type === 'removed') {
        const d = change.doc.data();
        removidosIds.add(d?.id || change.doc.id);
      }
    });

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data && data.id) {
        remotos.push(data);
      }
    });

    if (remotos.length === 0 && removidosIds.size === 0) return false;
    if (remotos.length > 0) {
      this.markSeedDone('usuarios');
    }

    const { upserts: pendingUpserts, deletes: pendingDeletes } = this.getPendingOutboxForCollection('usuarios');
    const localRaw = this.readStorage('clinica_mefisa_usuarios_custom_v1');
    const localList: any[] = localRaw ? JSON.parse(localRaw) : [];
    const usuariosDeletadosIds = this.getIdsUsuariosExcluidos();

    const remoteIds = new Set<string>();
    remotos.forEach((u) => {
      if (u?.id) {
        remoteIds.add(String(u.id));
        remoteIds.add(sanitizarDocId(u.id));
      }
    });

    const podePodarAusentesDoServidor =
      isAuthoritativeServer && (remotos.length > 0 || removidosIds.size > 0);

    const map = new Map<string, any>();
    localList.forEach((u) => {
      if (!u || !u.id) return;
      const uSanId = sanitizarDocId(u.id);
      if (removidosIds.has(u.id) || removidosIds.has(uSanId)) return;
      if (pendingDeletes.has(u.id) || pendingDeletes.has(uSanId)) return;
      if (usuariosDeletadosIds.has(u.id) && !pendingUpserts.has(u.id)) return;

      const temAlteracaoPendente = pendingUpserts.has(u.id) || pendingUpserts.has(uSanId);
      if (podePodarAusentesDoServidor && !temAlteracaoPendente && !remoteIds.has(u.id) && !remoteIds.has(uSanId)) {
        // Excluído remotamente ou mock local não publicado substitui-se pelo servidor autorizado
        return;
      }
      map.set(u.id, u);
    });

    remotos.forEach((u) => {
      if (!u || !u.id) return;
      const uSanId = sanitizarDocId(u.id);
      if (pendingDeletes.has(u.id) || pendingDeletes.has(uSanId)) return;
      if (usuariosDeletadosIds.has(u.id) && !pendingUpserts.has(u.id)) return;
      if (pendingUpserts.has(u.id) || pendingUpserts.has(uSanId)) {
        const localPending = pendingUpserts.get(u.id) || pendingUpserts.get(uSanId);
        if (localPending) {
          map.set(localPending.id || u.id, localPending);
          return;
        }
      }
      map.set(u.id, u);
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    if (localRaw !== nextJson) {
      this.writeStorage('clinica_mefisa_usuarios_custom_v1', nextJson);
      this.emitEvents(['usuarios_updated']);
      return true;
    }
    return false;
  }

  private aplicarSnapshotConfiguracoes(snapshot: QuerySnapshotLike): boolean {
    const isAuthoritativeServer = snapshot.metadata?.fromCache !== true;
    if (isAuthoritativeServer) {
      this.configuracoesServerChecked = true;
    }

    if (snapshot.empty) {
      if (isAuthoritativeServer) {
        this.dispatchWindowEvent('app_release_server_checked');
      }
      return false;
    }

    let mudouAlguma = false;
    let releaseAtualizada = false;
    const { upserts: pendingUpserts } = this.getPendingOutboxForCollection('configuracoes');

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const cfgId = data?.id || docSnap.id;
      const meta = CONFIG_STORAGE_MAP[cfgId];
      if (!meta || typeof data?.dadosJson !== 'string') return;

      // Não sobrescreve alteração local pendente que ainda não foi enviada ao servidor
      if (pendingUpserts.has(cfgId)) return;

      try {
        const parsedRemoto = JSON.parse(data.dadosJson);
        const atual = this.readStorage(meta.storageKey);

        if (
          cfgId === 'intro_pdf_scanner_v1' &&
          parsedRemoto &&
          typeof parsedRemoto === 'object' &&
          !Array.isArray(parsedRemoto)
        ) {
          let localObj: Record<string, string> = {};
          try {
            const parsedLocal = atual ? JSON.parse(atual) : null;
            if (parsedLocal && typeof parsedLocal === 'object' && !Array.isArray(parsedLocal)) {
              localObj = parsedLocal;
            }
          } catch {}
          const mergedObj = { ...parsedRemoto, ...localObj };
          const mergedJson = JSON.stringify(mergedObj);
          if (atual !== mergedJson) {
            this.writeStorage(meta.storageKey, mergedJson);
            mudouAlguma = true;
          }
          return;
        }

        if (atual !== data.dadosJson) {
          this.writeStorage(meta.storageKey, data.dadosJson);
          mudouAlguma = true;
          if (cfgId === 'app_release_info') {
            releaseAtualizada = true;
          }
        }
      } catch {}
    });

    if (mudouAlguma) {
      const events = ['configuracoes_updated'];
      if (releaseAtualizada) events.push('app_release_updated');
      this.emitEvents(events);
    }
    if (isAuthoritativeServer) {
      this.dispatchWindowEvent('app_release_server_checked');
    }
    return mudouAlguma;
  }

  private aplicarSnapshotConsumedBackups(snapshot: QuerySnapshotLike): void {
    if (snapshot.empty) return;
    const remotosIds: string[] = [];
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      if (data && data.backupId) {
        remotosIds.push(data.backupId);
      }
    });

    if (remotosIds.length > 0) {
      const localRaw = this.readStorage('mefisa_consumed_backups_v1');
      const localList: string[] = localRaw ? JSON.parse(localRaw) : [];
      const setIds = new Set([...localList, ...remotosIds]);
      this.writeStorage('mefisa_consumed_backups_v1', JSON.stringify(Array.from(setIds)));
    }
  }

  private async dispararUploadInicialColecao(
    collectionName: 'pacientes' | 'prestadores' | 'autorizacoes' | 'guias',
    itens: any[]
  ): Promise<void> {
    if (this.isSeedDone(collectionName) || this.isQuotaExceeded()) return;
    this.markSeedDone(collectionName);
    const CHUNK_SIZE = 20;
    for (let i = 0; i < itens.length; i += CHUNK_SIZE) {
      if (this.isQuotaExceeded()) break;
      const lote = itens.slice(i, i + CHUNK_SIZE);
      await Promise.all(
        lote.map((item) => {
          if (collectionName === 'pacientes' && item?.id && item?.nome) return this.salvarPacienteNuvem(item);
          if (collectionName === 'prestadores' && item?.id && item?.nome && !SEED_DEFAULT_PRESTADOR_IDS.has(item.id)) {
            return this.salvarPrestadorNuvem(item);
          }
          if (collectionName === 'autorizacoes' && item?.id) return this.salvarAutorizacaoNuvem(item);
          if (collectionName === 'guias' && item?.id) return this.salvarGuiaNuvem(item);
          return Promise.resolve();
        })
      );
    }
  }

  /**
   * Inicia os ouvintes em tempo real com Firestore (ou reconecta após recuperação de cota / rede)
   */
  public initRealtimeSync(forceReconnect: boolean = false): void {
    const precisaAnexarOuvintes = this.unsubscribers.length === 0;
    if (!forceReconnect && this.isInitialized && !precisaAnexarOuvintes) return;

    if (this.isQuotaExceeded()) {
      this.isInitialized = true;
      if (!this.warnedQuotaThisSession) {
        this.warnedQuotaThisSession = true;
        console.info(
          'Sincronização em nuvem Firestore em pausa devido à cota diária do projeto. Os dados locais continuam ativos.'
        );
      }
      this.updateStatus({ estado: 'cota_excedida' });
      return;
    }

    if (forceReconnect) {
      this.unsubscribeAll();
    }

    this.isInitialized = true;

    try {
      const handleSnapUpdate = (fromCache?: boolean) => {
        if (fromCache === false) {
          this.markSyncSuccess();
        }
      };

      // 1. Pacientes
      const unsubPacientes = this.adapter.listenCollection(
        'pacientes',
        (snapshot) => {
          this.aplicarSnapshotPacientes(snapshot);
          handleSnapUpdate(snapshot.metadata?.fromCache);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'pacientes');
        }
      );
      this.unsubscribers.push(unsubPacientes);

      // 2. Prestadores (Doutores & Credenciados)
      const unsubPrestadores = this.adapter.listenCollection(
        'prestadores',
        (snapshot) => {
          this.aplicarSnapshotPrestadores(snapshot);
          handleSnapUpdate(snapshot.metadata?.fromCache);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'prestadores');
        }
      );
      this.unsubscribers.push(unsubPrestadores);

      // 3. Autorizações
      const unsubAutorizacoes = this.adapter.listenCollection(
        'autorizacoes',
        (snapshot) => {
          this.aplicarSnapshotAutorizacoes(snapshot);
          handleSnapUpdate(snapshot.metadata?.fromCache);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'autorizacoes');
        }
      );
      this.unsubscribers.push(unsubAutorizacoes);

      // 4. Guias de Faturamento
      const unsubGuias = this.adapter.listenCollection(
        'guias',
        (snapshot) => {
          this.aplicarSnapshotGuias(snapshot);
          handleSnapUpdate(snapshot.metadata?.fromCache);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'guias');
        }
      );
      this.unsubscribers.push(unsubGuias);

      // 5. Usuários e Senhas do Sistema
      const unsubUsuarios = this.adapter.listenCollection(
        'usuarios',
        (snapshot) => {
          this.aplicarSnapshotUsuarios(snapshot);
          handleSnapUpdate(snapshot.metadata?.fromCache);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'usuarios');
        }
      );
      this.unsubscribers.push(unsubUsuarios);

      // 6. Configurações Gerais, Procedimentos, Feriados, Lixeira e Auditoria
      const unsubConfigs = this.adapter.listenCollection(
        'configuracoes',
        (snapshot) => {
          this.aplicarSnapshotConfiguracoes(snapshot);
          handleSnapUpdate(snapshot.metadata?.fromCache);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'configuracoes');
        }
      );
      this.unsubscribers.push(unsubConfigs);

      // 7. Tokens de Backups Inutilizados/Consumidos
      const unsubConsumed = this.adapter.listenCollection(
        'consumed_backups',
        (snapshot) => {
          this.aplicarSnapshotConsumedBackups(snapshot);
          handleSnapUpdate(snapshot.metadata?.fromCache);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'consumed_backups');
        }
      );
      this.unsubscribers.push(unsubConsumed);

      this.updateStatus({
        estado: this.isNavigatorOnlineFn() ? 'conectado' : 'offline',
      });

      // Reenvia imediatamente qualquer alteração local pendente na fila (ex: salva offline na sessão anterior)
      this.flushOutbox().catch(() => {});
    } catch (e) {
      this.handleFirestoreError(e, OperationType.LIST, 'initRealtimeSync');
    }
  }

  /**
   * Reconcilia fila local + ouvintes + dados frescos do servidor ao desbloquear sessão, voltar à aba ou reconectar
   */
  public async reconciliarAoRetomarSessao(forcePull: boolean = false): Promise<void> {
    const agora = Date.now();
    if (!forcePull && agora - this.lastResumeSyncAt < 30000) {
      // Ainda tenta descarregar outbox se houver pendências
      if (this.loadOutbox().length > 0) {
        await this.flushOutbox();
      }
      return;
    }
    this.lastResumeSyncAt = agora;

    if (this.isQuotaExceeded()) return;

    if (this.unsubscribers.length === 0) {
      this.initRealtimeSync(true);
    }

    await this.flushOutbox();

    if (forcePull) {
      await this.forcarPullDaNuvem();
    }
  }

  /**
   * Força uma busca imediata diretamente no servidor do Firestore para atualizar o navegador atual.
   */
  public async forcarPullDaNuvem(): Promise<{
    pacientes: number;
    prestadores: number;
    autorizacoes: number;
    guias: number;
    usuarios: number;
  }> {
    const counts = { pacientes: 0, prestadores: 0, autorizacoes: 0, guias: 0, usuarios: 0 };
    if (this.isQuotaExceeded()) return counts;

    if (this.unsubscribers.length === 0) {
      this.initRealtimeSync(true);
    }

    // Primeiro envia eventuais edições locais pendentes para o servidor não sobrescrever dados não enviados
    await this.flushOutbox();

    try {
      this.updateStatus({ estado: 'sincronizando' });
      const [pacSnap, prestSnap, autSnap, guiasSnap, usrSnap, cfgSnap, consumedSnap] = await Promise.all([
        this.adapter.getServerCollection('pacientes'),
        this.adapter.getServerCollection('prestadores'),
        this.adapter.getServerCollection('autorizacoes'),
        this.adapter.getServerCollection('guias'),
        this.adapter.getServerCollection('usuarios'),
        this.adapter.getServerCollection('configuracoes'),
        this.adapter.getServerCollection('consumed_backups'),
      ]);

      counts.pacientes = pacSnap.size;
      counts.prestadores = prestSnap.size;
      counts.autorizacoes = autSnap.size;
      counts.guias = guiasSnap.size;
      counts.usuarios = usrSnap.size;

      // Aplica configurações primeiro para que lixeiras/exclusões já estejam atualizadas antes das listas
      this.aplicarSnapshotConfiguracoes(cfgSnap);
      this.aplicarSnapshotPacientes(pacSnap);
      this.aplicarSnapshotPrestadores(prestSnap);
      this.aplicarSnapshotAutorizacoes(autSnap);
      this.aplicarSnapshotGuias(guiasSnap);
      this.aplicarSnapshotUsuarios(usrSnap);
      this.aplicarSnapshotConsumedBackups(consumedSnap);

      if (!this.prestadoresRemotosTemReais && pacSnap.size > 0) {
        const restaurados = await this.verificarAutoRestauracaoPrestadores();
        if (restaurados > 0) {
          counts.prestadores = restaurados;
        }
      }

      this.markSyncSuccess();
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.LIST, 'forcarPullDaNuvem');
    }
    return counts;
  }

  /**
   * Sincroniza um paciente individualmente na nuvem
   */
  public async salvarPacienteNuvem(paciente: Paciente): Promise<void> {
    if (!paciente?.id) return;
    const docId = sanitizarDocId(paciente.id);
    const payload = this.sanitizarPacientePayload(paciente);
    await this.executarOperacaoNuvem('pacientes', docId, 'upsert', payload);
  }

  /**
   * Deleta paciente da nuvem
   */
  public async removerPacienteNuvem(pacienteId: string): Promise<void> {
    if (!pacienteId) return;
    const docId = sanitizarDocId(pacienteId);
    await this.executarOperacaoNuvem('pacientes', docId, 'delete');
  }

  /**
   * Sincroniza autorização individualmente na nuvem
   */
  public async salvarAutorizacaoNuvem(autorizacao: AutorizacaoV2): Promise<void> {
    if (!autorizacao?.id) return;
    const docId = sanitizarDocId(autorizacao.id);
    const payload = this.sanitizarAutorizacaoPayload(autorizacao);
    await this.executarOperacaoNuvem('autorizacoes', docId, 'upsert', payload);
  }

  /**
   * Remove autorização da nuvem
   */
  public async removerAutorizacaoNuvem(autorizacaoId: string): Promise<void> {
    if (!autorizacaoId) return;
    const docId = sanitizarDocId(autorizacaoId);
    await this.executarOperacaoNuvem('autorizacoes', docId, 'delete');
  }

  /**
   * Sincroniza guia de faturamento individualmente na nuvem
   */
  public async salvarGuiaNuvem(guia: GuiaDigitacao): Promise<void> {
    if (!guia?.id) return;
    const docId = sanitizarDocId(guia.id);
    const payload = this.sanitizarGuiaPayload(guia);
    await this.executarOperacaoNuvem('guias', docId, 'upsert', payload);
  }

  /**
   * Remove guia da nuvem
   */
  public async removerGuiaNuvem(guiaId: string): Promise<void> {
    if (!guiaId) return;
    const docId = sanitizarDocId(guiaId);
    await this.executarOperacaoNuvem('guias', docId, 'delete');
  }

  /**
   * Sincroniza prestador na nuvem
   */
  public async salvarPrestadorNuvem(prestador: Prestador): Promise<void> {
    if (!prestador?.id || !prestador?.nome) return;
    const docId = sanitizarDocId(prestador.id);
    const payload = this.sanitizarPrestadorPayload(prestador);
    await this.executarOperacaoNuvem('prestadores', docId, 'upsert', payload);
  }

  /**
   * Remove prestador da nuvem
   */
  public async removerPrestadorNuvem(prestadorId: string): Promise<void> {
    if (!prestadorId) return;
    const docId = sanitizarDocId(prestadorId);
    await this.executarOperacaoNuvem('prestadores', docId, 'delete');
  }

  /**
   * Sincroniza usuário e senha na nuvem
   */
  public async salvarUsuarioNuvem(usuario: any): Promise<void> {
    if (!usuario?.id || !usuario?.nome) return;
    const docId = sanitizarDocId(usuario.id);
    const payload = this.sanitizarUsuarioPayload(usuario);
    await this.executarOperacaoNuvem('usuarios', docId, 'upsert', payload);
  }

  /**
   * Remove usuário da nuvem
   */
  public async removerUsuarioNuvem(usuarioId: string): Promise<void> {
    if (!usuarioId) return;
    const docId = sanitizarDocId(usuarioId);
    await this.executarOperacaoNuvem('usuarios', docId, 'delete');
  }

  /**
   * Sincroniza um bloco de configuração/regras/lixeira/auditoria na coleção configuracoes
   */
  public async salvarConfiguracaoNuvem(configId: string, tipo: string, dados: unknown): Promise<void> {
    if (!configId) return;
    const docId = sanitizarDocId(configId);
    const payload = {
      id: docId,
      tipo: String(tipo || docId).slice(0, 128),
      dadosJson: serializarConfiguracaoCompacta(dados, 820000),
      atualizadoEm: new Date().toISOString(),
    };
    await this.executarOperacaoNuvem('configuracoes', docId, 'upsert', payload);
  }

  /**
   * Sincroniza token de backup inutilizado na nuvem
   */
  public async salvarBackupConsumidoNuvem(backupId: string): Promise<void> {
    if (!backupId) return;
    const docId = sanitizarDocId(backupId);
    const payload = {
      backupId: limitarTextoRegra(backupId, 128, docId),
      consumedAt: new Date().toISOString(),
    };
    await this.executarOperacaoNuvem('consumed_backups', docId, 'upsert', payload);
  }

  /**
   * Envia todos os dados atuais do LocalStorage para o Firestore em lotes paralelos (ex: após restaurar um backup .json)
   */
  public async sincronizarTudoLocalParaNuvem(): Promise<void> {
    if (this.isQuotaExceeded()) return;
    const CHUNK_SIZE = 25;
    const runInChunks = async <T>(items: T[], worker: (item: T) => Promise<void>) => {
      for (let i = 0; i < items.length; i += CHUNK_SIZE) {
        if (this.isQuotaExceeded()) break;
        const batch = items.slice(i, i + CHUNK_SIZE);
        await Promise.all(batch.map((item) => worker(item).catch(() => {})));
      }
    };

    try {
      const localPacRaw = this.readStorage('mefisa_pacientes_v2');
      if (localPacRaw) {
        const pacientes: Paciente[] = JSON.parse(localPacRaw);
        await runInChunks(
          pacientes.filter((p) => Boolean(p?.id && p?.nome)),
          (p) => this.salvarPacienteNuvem(p)
        );
      }

      const localPrestRaw = this.readStorage('clinica_mefisa_prestadores_v2');
      if (localPrestRaw) {
        const prestadores: Prestador[] = JSON.parse(localPrestRaw);
        await runInChunks(
          prestadores.filter((pr) => Boolean(pr?.id && pr?.nome)),
          (pr) => this.salvarPrestadorNuvem(pr)
        );
      }

      const localAutRaw = this.readStorage('clinica_mefisa_autorizacoes_v2');
      if (localAutRaw) {
        const autorizacoes: AutorizacaoV2[] = JSON.parse(localAutRaw);
        await runInChunks(
          autorizacoes.filter((a) => Boolean(a?.id)),
          (a) => this.salvarAutorizacaoNuvem(a)
        );
      }

      const localGuiasRaw = this.readStorage('clinica_mefisa_guias_faturamento_v2');
      if (localGuiasRaw) {
        const guias: GuiaDigitacao[] = JSON.parse(localGuiasRaw);
        await runInChunks(
          guias.filter((g) => Boolean(g?.id)),
          (g) => this.salvarGuiaNuvem(g)
        );
      }

      const localUsrRaw = this.readStorage('clinica_mefisa_usuarios_custom_v1');
      if (localUsrRaw) {
        const usuarios: any[] = JSON.parse(localUsrRaw);
        await runInChunks(
          usuarios.filter((u) => Boolean(u?.id && u?.nome)),
          (u) => this.salvarUsuarioNuvem(u)
        );
      }

      const configEntries = Object.entries(CONFIG_STORAGE_MAP);
      await Promise.all(
        configEntries.map(async ([cfgId, meta]) => {
          if (cfgId === 'app_release_info' || this.isQuotaExceeded()) return;
          const raw = this.readStorage(meta.storageKey);
          if (raw) {
            try {
              await this.salvarConfiguracaoNuvem(cfgId, meta.tipo, JSON.parse(raw));
            } catch {}
          }
        })
      );
    } catch (err: any) {
      this.handleFirestoreError(err, OperationType.WRITE, 'sincronizarTudoLocalParaNuvem');
    }
  }

  /**
   * Se este navegador já possui dados cadastrados no LocalStorage e alguma coleção da nuvem estiver vazia,
   * sobe os dados locais automaticamente para a nuvem de forma controlada.
   */
  public async uploadDadosLocaisParaNuvemSeNecessario(): Promise<void> {
    if (this.initialUploadExecuted || this.isQuotaExceeded()) return;
    this.initialUploadExecuted = true;
    try {
      // 1. Pacientes
      const pacSnap = await this.adapter.getServerCollection('pacientes');
      if (pacSnap.empty) {
        const localPacRaw = this.readStorage('mefisa_pacientes_v2');
        if (localPacRaw) {
          const pacientes: Paciente[] = JSON.parse(localPacRaw);
          await this.dispararUploadInicialColecao(
            'pacientes',
            pacientes.filter((p) => Boolean(p?.id && p?.nome))
          );
        }
      } else {
        this.markSeedDone('pacientes');
      }

      if (this.isQuotaExceeded()) return;

      // 2. Prestadores (somente sobe se houver registros reais, evitando subir apenas defaults de semente)
      const prestSnap = await this.adapter.getServerCollection('prestadores');
      if (prestSnap.empty) {
        const localPrestRaw = this.readStorage('clinica_mefisa_prestadores_v2');
        if (localPrestRaw) {
          const prestadores: Prestador[] = JSON.parse(localPrestRaw);
          const reais = prestadores.filter((pr) => pr?.id && !SEED_DEFAULT_PRESTADOR_IDS.has(pr.id));
          if (reais.length > 0) {
            await this.dispararUploadInicialColecao('prestadores', reais);
          }
        }
      } else {
        this.markSeedDone('prestadores');
      }

      if (this.isQuotaExceeded()) return;

      // 3. Autorizações
      const autSnap = await this.adapter.getServerCollection('autorizacoes');
      if (autSnap.empty) {
        const localAutRaw = this.readStorage('clinica_mefisa_autorizacoes_v2');
        if (localAutRaw) {
          const autorizacoes: AutorizacaoV2[] = JSON.parse(localAutRaw);
          await this.dispararUploadInicialColecao(
            'autorizacoes',
            autorizacoes.filter((a) => Boolean(a?.id))
          );
        }
      } else {
        this.markSeedDone('autorizacoes');
      }

      if (this.isQuotaExceeded()) return;

      // 4. Guias
      const guiasSnap = await this.adapter.getServerCollection('guias');
      if (guiasSnap.empty) {
        const localGuiasRaw = this.readStorage('clinica_mefisa_guias_faturamento_v2');
        if (localGuiasRaw) {
          const guias: GuiaDigitacao[] = JSON.parse(localGuiasRaw);
          await this.dispararUploadInicialColecao(
            'guias',
            guias.filter((g) => Boolean(g?.id))
          );
        }
      } else {
        this.markSeedDone('guias');
      }
    } catch (err: any) {
      this.handleFirestoreError(err, OperationType.WRITE, 'uploadDadosLocaisParaNuvemSeNecessario');
    }
  }
}

export const CloudSyncService = new CloudSyncManager();
