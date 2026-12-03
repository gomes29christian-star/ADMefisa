/**
 * Serviço de Sincronização em Tempo Real via Firebase Cloud Firestore — Clínica Mefisa
 * Sincroniza Pacientes, Prestadores, Autorizações, Guias, Usuários e Configurações entre múltiplos dispositivos.
 * Possui sanitização de payload (remove undefined), proteção contra estouro de cota diária e emissão de eventos reativos.
 */

import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  getDocs,
  QuerySnapshot,
  DocumentData,
} from 'firebase/firestore';
import { db, OperationType, logFirestoreError } from './firebase';
import { Paciente, Prestador, GuiaDigitacao } from '../types/clinic';
import { AutorizacaoV2 } from '../types/autorizacao';
import { DeletedRecordsService } from './deletedRecordsService';
import {
  reconstruirPrestadoresDePacientes,
  SEED_DEFAULT_PRESTADOR_IDS,
} from './prestadoresRecoveryService';

type SyncListener = () => void;

const QUOTA_EXHAUSTED_STORAGE_KEY = 'mefisa_firestore_quota_exhausted_date';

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

class CloudSyncManager {
  private isInitialized = false;
  private listeners: SyncListener[] = [];
  private unsubscribers: Array<() => void> = [];
  private quotaExceeded = false;
  private warnedQuotaThisSession = false;
  private pacientesSnapshotRecebido = false;
  private prestadoresSnapshotRecebido = false;
  private prestadoresRemotosTemReais = false;
  private autoRecoveryEmAndamento = false;

  constructor() {
    this.checkInitialQuotaState();
  }

  private getHojeIso(): string {
    return new Date().toISOString().split('T')[0];
  }

  private checkInitialQuotaState(): void {
    if (typeof window !== 'undefined') {
      try {
        const storedDate = localStorage.getItem(QUOTA_EXHAUSTED_STORAGE_KEY);
        if (storedDate === this.getHojeIso()) {
          this.quotaExceeded = true;
        }
      } catch {}
    }
  }

  public isQuotaExceeded(): boolean {
    if (this.quotaExceeded) return true;
    if (typeof window !== 'undefined') {
      try {
        const storedDate = localStorage.getItem(QUOTA_EXHAUSTED_STORAGE_KEY);
        if (storedDate === this.getHojeIso()) {
          this.quotaExceeded = true;
          return true;
        }
      } catch {}
    }
    return false;
  }

  private handleFirestoreError(
    error: any,
    operationType: OperationType = OperationType.WRITE,
    path: string | null = null
  ): boolean {
    const code = String(error?.code || '');
    const msg = String(error?.message || error || '');
    if (
      code.includes('resource-exhausted') ||
      msg.includes('resource-exhausted') ||
      msg.includes('Quota limit exceeded')
    ) {
      this.quotaExceeded = true;
      try {
        localStorage.setItem(QUOTA_EXHAUSTED_STORAGE_KEY, this.getHojeIso());
      } catch {}

      if (!this.warnedQuotaThisSession) {
        this.warnedQuotaThisSession = true;
        console.warn(
          'Sincronização em nuvem pausada: Cota diária gratuita do Firestore esgotada. O sistema opera normalmente através do armazenamento local.'
        );
      }
      this.unsubscribeAll();
      return true;
    }
    if (code.includes('unavailable') || msg.includes('unavailable') || msg.includes('offline')) {
      if (!this.warnedQuotaThisSession) {
        console.warn(
          'Sincronização em tempo real aguardando reconectividade com o servidor do Firestore. Operando via cache e armazenamento local.'
        );
      }
      return true;
    }
    logFirestoreError(error, operationType, path);
    return false;
  }

  public unsubscribeAll(): void {
    this.unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {}
    });
    this.unsubscribers = [];
  }

  public subscribe(listener: SyncListener): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private emitEvents(eventNames: string[]): void {
    if (typeof window !== 'undefined') {
      eventNames.forEach((name) => {
        try {
          window.dispatchEvent(new CustomEvent(name));
        } catch {}
      });
      try {
        window.dispatchEvent(new CustomEvent('cloud_sync_updated'));
        window.dispatchEvent(new Event('storage'));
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

  private aplicarSnapshotPacientes(snapshot: QuerySnapshot<DocumentData>): boolean {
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

    if (remotos.length === 0 && removidosIds.size === 0) return false;

    const localRaw = localStorage.getItem('mefisa_pacientes_v2');
    const localList: Paciente[] = localRaw ? JSON.parse(localRaw) : [];

    const deletedRegs = DeletedRecordsService.obterRegistrosDeletados();
    const idsDeletados = new Set(
      deletedRegs
        .filter((r) => r.tipo === 'paciente' && r.dadosOriginais?.id)
        .map((r) => r.dadosOriginais.id)
    );

    const map = new Map<string, Paciente>();
    localList.forEach((p) => {
      if (p && p.id && !idsDeletados.has(p.id) && !removidosIds.has(p.id)) {
        map.set(p.id, p);
      }
    });
    remotos.forEach((p) => {
      if (p && p.id && !idsDeletados.has(p.id)) {
        map.set(p.id, p);
      }
    });

    this.pacientesSnapshotRecebido = true;
    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    let mudou = false;
    if (localRaw !== nextJson) {
      localStorage.setItem('mefisa_pacientes_v2', nextJson);
      this.emitEvents(['pacientes_updated', 'paciente_dados_globalmente_atualizados']);
      mudou = true;
    }
    this.verificarAutoRestauracaoPrestadores().catch(() => {});
    return mudou;
  }

  private aplicarSnapshotPrestadores(snapshot: QuerySnapshot<DocumentData>): boolean {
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

    if (remotos.length === 0 && removidosIds.size === 0) {
      this.verificarAutoRestauracaoPrestadores().catch(() => {});
      return false;
    }

    const localRaw = localStorage.getItem('clinica_mefisa_prestadores_v2');
    const localList: Prestador[] = localRaw ? JSON.parse(localRaw) : [];

    const map = new Map<string, Prestador>();
    localList.forEach((p) => {
      if (!p || !p.id || removidosIds.has(p.id)) return;
      if (this.prestadoresRemotosTemReais && SEED_DEFAULT_PRESTADOR_IDS.has(p.id)) return;
      map.set(p.id, p);
    });
    remotos.forEach((p) => {
      if (p && p.id) map.set(p.id, p);
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    let mudou = false;
    if (localRaw !== nextJson) {
      localStorage.setItem('clinica_mefisa_prestadores_v2', nextJson);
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
      typeof window === 'undefined' ||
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
    const excluidosIds = new Set<string>();

    try {
      const rawPac = localStorage.getItem('mefisa_pacientes_v2');
      if (rawPac) pacientes = JSON.parse(rawPac);
    } catch {}
    if (!Array.isArray(pacientes) || pacientes.length === 0) return 0;

    try {
      const rawAut = localStorage.getItem('clinica_mefisa_autorizacoes_v2');
      if (rawAut) autorizacoes = JSON.parse(rawAut);
    } catch {}
    try {
      const rawPrest = localStorage.getItem('clinica_mefisa_prestadores_v2');
      if (rawPrest) existentes = JSON.parse(rawPrest);
    } catch {}
    try {
      const rawDel = localStorage.getItem('clinica_mefisa_prestadores_deletados_v1');
      if (rawDel) {
        const arr = JSON.parse(rawDel);
        if (Array.isArray(arr)) arr.forEach((id) => id && excluidosIds.add(id));
      }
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
      localStorage.setItem('clinica_mefisa_prestadores_v2', jsonNext);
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

  private aplicarSnapshotAutorizacoes(snapshot: QuerySnapshot<DocumentData>): boolean {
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

    if (remotos.length === 0 && removidosIds.size === 0) return false;

    const localRaw = localStorage.getItem('clinica_mefisa_autorizacoes_v2');
    const localList: AutorizacaoV2[] = localRaw ? JSON.parse(localRaw) : [];

    const map = new Map<string, AutorizacaoV2>();
    localList.forEach((a) => {
      if (a && a.id && !removidosIds.has(a.id)) map.set(a.id, a);
    });
    remotos.forEach((a) => {
      if (a && a.id) map.set(a.id, a);
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    if (localRaw !== nextJson) {
      localStorage.setItem('clinica_mefisa_autorizacoes_v2', nextJson);
      this.emitEvents(['autorizacoes_updated']);
      return true;
    }
    return false;
  }

  private aplicarSnapshotGuias(snapshot: QuerySnapshot<DocumentData>): boolean {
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

    if (remotos.length === 0 && removidosIds.size === 0) return false;

    const localRaw = localStorage.getItem('clinica_mefisa_guias_faturamento_v2');
    const localList: GuiaDigitacao[] = localRaw ? JSON.parse(localRaw) : [];

    const map = new Map<string, GuiaDigitacao>();
    localList.forEach((g) => {
      if (g && g.id && !removidosIds.has(g.id)) map.set(g.id, g);
    });
    remotos.forEach((g) => {
      if (g && g.id) map.set(g.id, g);
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    if (localRaw !== nextJson) {
      localStorage.setItem('clinica_mefisa_guias_faturamento_v2', nextJson);
      this.emitEvents(['guias_updated']);
      return true;
    }
    return false;
  }

  private aplicarSnapshotUsuarios(snapshot: QuerySnapshot<DocumentData>): boolean {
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

    const localRaw = localStorage.getItem('clinica_mefisa_usuarios_custom_v1');
    const localList: any[] = localRaw ? JSON.parse(localRaw) : [];

    const map = new Map<string, any>();
    localList.forEach((u) => {
      if (u && u.id && !removidosIds.has(u.id)) map.set(u.id, u);
    });
    remotos.forEach((u) => {
      if (u && u.id) map.set(u.id, u);
    });

    const merged = Array.from(map.values());
    const nextJson = JSON.stringify(merged);
    if (localRaw !== nextJson) {
      localStorage.setItem('clinica_mefisa_usuarios_custom_v1', nextJson);
      this.emitEvents(['usuarios_updated']);
      return true;
    }
    return false;
  }

  private aplicarSnapshotConfiguracoes(snapshot: QuerySnapshot<DocumentData>): boolean {
    if (snapshot.empty) return false;
    let mudouAlguma = false;

    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const cfgId = data?.id || docSnap.id;
      const meta = CONFIG_STORAGE_MAP[cfgId];
      if (!meta || typeof data?.dadosJson !== 'string') return;

      try {
        // Valida JSON antes de gravar
        JSON.parse(data.dadosJson);
        const atual = localStorage.getItem(meta.storageKey);
        if (atual !== data.dadosJson) {
          localStorage.setItem(meta.storageKey, data.dadosJson);
          mudouAlguma = true;
        }
      } catch {}
    });

    if (mudouAlguma) {
      this.emitEvents(['configuracoes_updated']);
    }
    return mudouAlguma;
  }

  /**
   * Inicia os ouvintes em tempo real com Firestore
   */
  public initRealtimeSync(): void {
    if (this.isInitialized || typeof window === 'undefined') return;
    this.isInitialized = true;

    if (this.isQuotaExceeded()) {
      if (!this.warnedQuotaThisSession) {
        this.warnedQuotaThisSession = true;
        console.info(
          'Sincronização em nuvem Firestore em pausa devido à cota diária do projeto. Os dados locais continuam ativos.'
        );
      }
      return;
    }

    try {
      // 1. Pacientes
      const unsubPacientes = onSnapshot(
        collection(db, 'pacientes'),
        (snapshot) => {
          this.aplicarSnapshotPacientes(snapshot);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'pacientes');
        }
      );
      this.unsubscribers.push(unsubPacientes);

      // 2. Prestadores (Doutores & Credenciados)
      const unsubPrestadores = onSnapshot(
        collection(db, 'prestadores'),
        (snapshot) => {
          this.aplicarSnapshotPrestadores(snapshot);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'prestadores');
        }
      );
      this.unsubscribers.push(unsubPrestadores);

      // 3. Autorizações
      const unsubAutorizacoes = onSnapshot(
        collection(db, 'autorizacoes'),
        (snapshot) => {
          this.aplicarSnapshotAutorizacoes(snapshot);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'autorizacoes');
        }
      );
      this.unsubscribers.push(unsubAutorizacoes);

      // 4. Guias de Faturamento
      const unsubGuias = onSnapshot(
        collection(db, 'guias'),
        (snapshot) => {
          this.aplicarSnapshotGuias(snapshot);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'guias');
        }
      );
      this.unsubscribers.push(unsubGuias);

      // 5. Usuários e Senhas do Sistema
      const unsubUsuarios = onSnapshot(
        collection(db, 'usuarios'),
        (snapshot) => {
          this.aplicarSnapshotUsuarios(snapshot);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'usuarios');
        }
      );
      this.unsubscribers.push(unsubUsuarios);

      // 6. Configurações Gerais, Procedimentos, Feriados, Lixeira e Auditoria
      const unsubConfigs = onSnapshot(
        collection(db, 'configuracoes'),
        (snapshot) => {
          this.aplicarSnapshotConfiguracoes(snapshot);
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'configuracoes');
        }
      );
      this.unsubscribers.push(unsubConfigs);

      // 7. Tokens de Backups Inutilizados/Consumidos
      const unsubConsumed = onSnapshot(
        collection(db, 'consumed_backups'),
        (snapshot) => {
          if (!snapshot.empty) {
            const remotosIds: string[] = [];
            snapshot.forEach((docSnap) => {
              const data = docSnap.data();
              if (data && data.backupId) {
                remotosIds.push(data.backupId);
              }
            });

            if (remotosIds.length > 0) {
              const localRaw = localStorage.getItem('mefisa_consumed_backups_v1');
              const localList: string[] = localRaw ? JSON.parse(localRaw) : [];
              const setIds = new Set([...localList, ...remotosIds]);
              localStorage.setItem('mefisa_consumed_backups_v1', JSON.stringify(Array.from(setIds)));
            }
          }
        },
        (error) => {
          this.handleFirestoreError(error, OperationType.LIST, 'consumed_backups');
        }
      );
      this.unsubscribers.push(unsubConsumed);

      // Seed controlado caso alguma coleção esteja vazia na nuvem
      this.uploadDadosLocaisParaNuvemSeNecessario();
    } catch (e) {
      this.handleFirestoreError(e, OperationType.LIST, 'initRealtimeSync');
    }
  }

  /**
   * Força uma busca imediata de todas as coleções na nuvem para atualizar o navegador atual.
   */
  public async forcarPullDaNuvem(): Promise<{
    pacientes: number;
    prestadores: number;
    autorizacoes: number;
    guias: number;
    usuarios: number;
  }> {
    const counts = { pacientes: 0, prestadores: 0, autorizacoes: 0, guias: 0, usuarios: 0 };
    if (this.isQuotaExceeded() || typeof window === 'undefined') return counts;

    try {
      const [pacSnap, prestSnap, autSnap, guiasSnap, usrSnap, cfgSnap] = await Promise.all([
        getDocs(collection(db, 'pacientes')),
        getDocs(collection(db, 'prestadores')),
        getDocs(collection(db, 'autorizacoes')),
        getDocs(collection(db, 'guias')),
        getDocs(collection(db, 'usuarios')),
        getDocs(collection(db, 'configuracoes')),
      ]);

      counts.pacientes = pacSnap.size;
      counts.prestadores = prestSnap.size;
      counts.autorizacoes = autSnap.size;
      counts.guias = guiasSnap.size;
      counts.usuarios = usrSnap.size;

      this.aplicarSnapshotPacientes(pacSnap);
      this.aplicarSnapshotPrestadores(prestSnap);
      this.aplicarSnapshotAutorizacoes(autSnap);
      this.aplicarSnapshotGuias(guiasSnap);
      this.aplicarSnapshotUsuarios(usrSnap);
      this.aplicarSnapshotConfiguracoes(cfgSnap);

      if (!this.prestadoresRemotosTemReais && pacSnap.size > 0) {
        const restaurados = await this.verificarAutoRestauracaoPrestadores();
        if (restaurados > 0) {
          counts.prestadores = restaurados;
        }
      }
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.LIST, 'forcarPullDaNuvem');
    }
    return counts;
  }

  /**
   * Sincroniza um paciente individualmente na nuvem
   */
  public async salvarPacienteNuvem(paciente: Paciente): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !paciente?.id) return;
    const docId = sanitizarDocId(paciente.id);
    try {
      const ref = doc(db, 'pacientes', docId);
      await setDoc(ref, sanitizarParaFirestore({ ...paciente, id: paciente.id }), { merge: true });
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.WRITE, `pacientes/${docId}`);
    }
  }

  /**
   * Deleta paciente da nuvem
   */
  public async removerPacienteNuvem(pacienteId: string): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !pacienteId) return;
    const docId = sanitizarDocId(pacienteId);
    try {
      const ref = doc(db, 'pacientes', docId);
      await deleteDoc(ref);
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.DELETE, `pacientes/${docId}`);
    }
  }

  /**
   * Sincroniza autorização individualmente na nuvem
   */
  public async salvarAutorizacaoNuvem(autorizacao: AutorizacaoV2): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !autorizacao?.id) return;
    const docId = sanitizarDocId(autorizacao.id);
    try {
      const ref = doc(db, 'autorizacoes', docId);
      await setDoc(
        ref,
        sanitizarParaFirestore({
          ...autorizacao,
          id: autorizacao.id,
          pacienteNome: autorizacao.pacienteNome || 'Paciente',
        }),
        { merge: true }
      );
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.WRITE, `autorizacoes/${docId}`);
    }
  }

  /**
   * Remove autorização da nuvem
   */
  public async removerAutorizacaoNuvem(autorizacaoId: string): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !autorizacaoId) return;
    const docId = sanitizarDocId(autorizacaoId);
    try {
      await deleteDoc(doc(db, 'autorizacoes', docId));
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.DELETE, `autorizacoes/${docId}`);
    }
  }

  /**
   * Sincroniza guia de faturamento individualmente na nuvem
   */
  public async salvarGuiaNuvem(guia: GuiaDigitacao): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !guia?.id) return;
    const docId = sanitizarDocId(guia.id);
    try {
      const ref = doc(db, 'guias', docId);
      await setDoc(
        ref,
        sanitizarParaFirestore({
          ...guia,
          id: guia.id,
          numeroGuia: guia.numeroGuia ?? '',
        }),
        { merge: true }
      );
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.WRITE, `guias/${docId}`);
    }
  }

  /**
   * Remove guia da nuvem
   */
  public async removerGuiaNuvem(guiaId: string): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !guiaId) return;
    const docId = sanitizarDocId(guiaId);
    try {
      await deleteDoc(doc(db, 'guias', docId));
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.DELETE, `guias/${docId}`);
    }
  }

  /**
   * Sincroniza prestador na nuvem
   */
  public async salvarPrestadorNuvem(prestador: Prestador): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !prestador?.id || !prestador?.nome) return;
    const docId = sanitizarDocId(prestador.id);
    try {
      const ref = doc(db, 'prestadores', docId);
      await setDoc(ref, sanitizarParaFirestore({ ...prestador, id: prestador.id }), { merge: true });
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.WRITE, `prestadores/${docId}`);
    }
  }

  /**
   * Remove prestador da nuvem
   */
  public async removerPrestadorNuvem(prestadorId: string): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !prestadorId) return;
    const docId = sanitizarDocId(prestadorId);
    try {
      await deleteDoc(doc(db, 'prestadores', docId));
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.DELETE, `prestadores/${docId}`);
    }
  }

  /**
   * Sincroniza usuário e senha na nuvem
   */
  public async salvarUsuarioNuvem(usuario: any): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !usuario?.id || !usuario?.nome) return;
    const docId = sanitizarDocId(usuario.id);
    try {
      const ref = doc(db, 'usuarios', docId);
      await setDoc(ref, sanitizarParaFirestore({ ...usuario, id: usuario.id }), { merge: true });
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.WRITE, `usuarios/${docId}`);
    }
  }

  /**
   * Remove usuário da nuvem
   */
  public async removerUsuarioNuvem(usuarioId: string): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !usuarioId) return;
    const docId = sanitizarDocId(usuarioId);
    try {
      await deleteDoc(doc(db, 'usuarios', docId));
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.DELETE, `usuarios/${docId}`);
    }
  }

  /**
   * Sincroniza um bloco de configuração/regras/lixeira/auditoria na coleção configuracoes
   */
  public async salvarConfiguracaoNuvem(configId: string, tipo: string, dados: unknown): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !configId) return;
    const docId = sanitizarDocId(configId);
    try {
      const payload = {
        id: docId,
        tipo,
        dadosJson: JSON.stringify(dados),
        atualizadoEm: new Date().toISOString(),
      };
      if (payload.dadosJson.length > 850000) return; // Respeita limite de 1MB do Firestore
      await setDoc(doc(db, 'configuracoes', docId), payload, { merge: true });
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.WRITE, `configuracoes/${docId}`);
    }
  }

  /**
   * Sincroniza token de backup inutilizado na nuvem
   */
  public async salvarBackupConsumidoNuvem(backupId: string): Promise<void> {
    if (typeof window === 'undefined' || this.isQuotaExceeded() || !backupId) return;
    const docId = sanitizarDocId(backupId);
    try {
      const ref = doc(db, 'consumed_backups', docId);
      await setDoc(ref, { backupId, consumedAt: new Date().toISOString() }, { merge: true });
    } catch (e: any) {
      this.handleFirestoreError(e, OperationType.WRITE, `consumed_backups/${docId}`);
    }
  }

  /**
   * Envia todos os dados atuais do LocalStorage para o Firestore em lotes paralelos (ex: após restaurar um backup .json)
   */
  public async sincronizarTudoLocalParaNuvem(): Promise<void> {
    if (this.isQuotaExceeded() || typeof window === 'undefined') return;
    const CHUNK_SIZE = 25;
    const runInChunks = async <T>(items: T[], worker: (item: T) => Promise<void>) => {
      for (let i = 0; i < items.length; i += CHUNK_SIZE) {
        if (this.isQuotaExceeded()) break;
        const batch = items.slice(i, i + CHUNK_SIZE);
        await Promise.all(batch.map((item) => worker(item).catch(() => {})));
      }
    };

    try {
      const localPacRaw = localStorage.getItem('mefisa_pacientes_v2');
      if (localPacRaw) {
        const pacientes: Paciente[] = JSON.parse(localPacRaw);
        await runInChunks(
          pacientes.filter((p) => Boolean(p?.id && p?.nome)),
          (p) => this.salvarPacienteNuvem(p)
        );
      }

      const localPrestRaw = localStorage.getItem('clinica_mefisa_prestadores_v2');
      if (localPrestRaw) {
        const prestadores: Prestador[] = JSON.parse(localPrestRaw);
        await runInChunks(
          prestadores.filter((pr) => Boolean(pr?.id && pr?.nome)),
          (pr) => this.salvarPrestadorNuvem(pr)
        );
      }

      const localAutRaw = localStorage.getItem('clinica_mefisa_autorizacoes_v2');
      if (localAutRaw) {
        const autorizacoes: AutorizacaoV2[] = JSON.parse(localAutRaw);
        await runInChunks(
          autorizacoes.filter((a) => Boolean(a?.id)),
          (a) => this.salvarAutorizacaoNuvem(a)
        );
      }

      const localGuiasRaw = localStorage.getItem('clinica_mefisa_guias_faturamento_v2');
      if (localGuiasRaw) {
        const guias: GuiaDigitacao[] = JSON.parse(localGuiasRaw);
        await runInChunks(
          guias.filter((g) => Boolean(g?.id)),
          (g) => this.salvarGuiaNuvem(g)
        );
      }

      const localUsrRaw = localStorage.getItem('clinica_mefisa_usuarios_custom_v1');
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
          if (this.isQuotaExceeded()) return;
          const raw = localStorage.getItem(meta.storageKey);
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
    if (this.isQuotaExceeded() || typeof window === 'undefined') return;
    try {
      // 1. Pacientes
      const pacSnap = await getDocs(collection(db, 'pacientes'));
      if (pacSnap.empty) {
        const localPacRaw = localStorage.getItem('mefisa_pacientes_v2');
        if (localPacRaw) {
          const pacientes: Paciente[] = JSON.parse(localPacRaw);
          for (const p of pacientes) {
            if (this.isQuotaExceeded()) break;
            if (p?.id && p?.nome) {
              await this.salvarPacienteNuvem(p);
            }
          }
        }
      }

      if (this.isQuotaExceeded()) return;

      // 2. Prestadores (somente sobe se houver registros reais, evitando subir apenas defaults de semente)
      const prestSnap = await getDocs(collection(db, 'prestadores'));
      if (prestSnap.empty) {
        const localPrestRaw = localStorage.getItem('clinica_mefisa_prestadores_v2');
        if (localPrestRaw) {
          const prestadores: Prestador[] = JSON.parse(localPrestRaw);
          const temReais = prestadores.some((pr) => pr?.id && !SEED_DEFAULT_PRESTADOR_IDS.has(pr.id));
          if (temReais) {
            for (const pr of prestadores) {
              if (this.isQuotaExceeded()) break;
              if (pr?.id && pr?.nome && !SEED_DEFAULT_PRESTADOR_IDS.has(pr.id)) {
                await this.salvarPrestadorNuvem(pr);
              }
            }
          }
        }
      }

      if (this.isQuotaExceeded()) return;

      // 3. Autorizações
      const autSnap = await getDocs(collection(db, 'autorizacoes'));
      if (autSnap.empty) {
        const localAutRaw = localStorage.getItem('clinica_mefisa_autorizacoes_v2');
        if (localAutRaw) {
          const autorizacoes: AutorizacaoV2[] = JSON.parse(localAutRaw);
          for (const a of autorizacoes) {
            if (this.isQuotaExceeded()) break;
            if (a?.id) {
              await this.salvarAutorizacaoNuvem(a);
            }
          }
        }
      }

      if (this.isQuotaExceeded()) return;

      // 4. Guias
      const guiasSnap = await getDocs(collection(db, 'guias'));
      if (guiasSnap.empty) {
        const localGuiasRaw = localStorage.getItem('clinica_mefisa_guias_faturamento_v2');
        if (localGuiasRaw) {
          const guias: GuiaDigitacao[] = JSON.parse(localGuiasRaw);
          for (const g of guias) {
            if (this.isQuotaExceeded()) break;
            if (g?.id) {
              await this.salvarGuiaNuvem(g);
            }
          }
        }
      }
    } catch (err: any) {
      this.handleFirestoreError(err, OperationType.WRITE, 'uploadDadosLocaisParaNuvemSeNecessario');
    }
  }
}

export const CloudSyncService = new CloudSyncManager();
