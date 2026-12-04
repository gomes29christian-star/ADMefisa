/**
 * Serviço de Detecção de Atualizações em Tempo Real — Clínica Mefisa
 * Detecta automaticamente novas atualizações do sistema via Firebase Firestore (entre todos os dispositivos vinculados)
 * e via verificação periódica do manifesto estático (./version.json), recomendando ao usuário reiniciar sua sessão.
 */

import { CloudSyncService } from './cloudSyncService';

export interface AppReleaseInfo {
  codeHash: string;
  buildTimestamp: number;
  releaseIso: string;
}

export type UpdateEvaluationResult = 'none' | 'should_publish_local' | 'update_available';

export interface AppUpdateState {
  updateAvailable: boolean;
  latestRelease: AppReleaseInfo | null;
  source: 'cloud_sync' | 'server_bundle' | null;
}

declare const __APP_RELEASE_INFO__: AppReleaseInfo | undefined;

export const APP_RELEASE_STORAGE_KEY = 'mefisa_app_release_info_v1';
export const APP_RELEASE_ACK_HASH_KEY = 'mefisa_ack_release_hash_v1';

export function getLocalReleaseInfo(): AppReleaseInfo {
  try {
    if (typeof __APP_RELEASE_INFO__ !== 'undefined' && __APP_RELEASE_INFO__) {
      return __APP_RELEASE_INFO__;
    }
  } catch {}
  return {
    codeHash: '',
    buildTimestamp: 0,
    releaseIso: '',
  };
}

export function parseReleaseInfo(raw: unknown): AppReleaseInfo | null {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object') return null;
    const codeHash = typeof (obj as any).codeHash === 'string' ? (obj as any).codeHash.trim() : '';
    const buildTimestamp = Number((obj as any).buildTimestamp || 0);
    const releaseIso = typeof (obj as any).releaseIso === 'string' ? (obj as any).releaseIso : '';
    if (!codeHash || !Number.isFinite(buildTimestamp) || buildTimestamp <= 0) {
      return null;
    }
    return { codeHash, buildTimestamp, releaseIso };
  } catch {
    return null;
  }
}

/**
 * Avalia de forma determinística se existe atualização disponível ou se o build atual deve ser publicado na nuvem.
 * Garante que versões antigas nunca sobrescrevam versões mais novas e evita loops de recarregamento cross-origin.
 */
export function avaliarStatusAtualizacao(
  local: AppReleaseInfo,
  remote: AppReleaseInfo | null,
  fromSameOriginFile: boolean,
  ackHash?: string | null
): UpdateEvaluationResult {
  if (!local?.codeHash || !Number.isFinite(local.buildTimestamp) || local.buildTimestamp <= 0) {
    return 'none';
  }

  if (!remote || !remote.codeHash || !Number.isFinite(remote.buildTimestamp) || remote.buildTimestamp <= 0) {
    return fromSameOriginFile ? 'none' : 'should_publish_local';
  }

  if (remote.codeHash === local.codeHash) {
    return 'none';
  }

  if (local.buildTimestamp > remote.buildTimestamp) {
    return fromSameOriginFile ? 'none' : 'should_publish_local';
  }

  if (remote.buildTimestamp > local.buildTimestamp) {
    if (!fromSameOriginFile && ackHash && ackHash === remote.codeHash) {
      return 'none';
    }
    return 'update_available';
  }

  // Mesmo timestamp mas hash diferente em arquivo servido no mesmo host
  if (fromSameOriginFile) {
    return 'update_available';
  }

  return 'none';
}

type UpdateListener = (state: AppUpdateState) => void;

export class AppUpdateManager {
  private listeners: UpdateListener[] = [];
  private isStarted = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private initialTimer: ReturnType<typeof setTimeout> | null = null;
  private publishedHashThisSession: string | null = null;
  private state: AppUpdateState = {
    updateAvailable: false,
    latestRelease: null,
    source: null,
  };

  private cleanupCallbacks: Array<() => void> = [];

  public getState(): AppUpdateState {
    return { ...this.state };
  }

  public subscribe(listener: UpdateListener): () => void {
    this.listeners.push(listener);
    try {
      listener(this.getState());
    } catch {}
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private setUpdateAvailable(release: AppReleaseInfo, source: 'cloud_sync' | 'server_bundle'): void {
    const prev = this.state;
    // Prioriza manter detecção same-origin caso já exista ou atualizar para versão mais recente
    const isNewer =
      !prev.latestRelease ||
      release.buildTimestamp > prev.latestRelease.buildTimestamp ||
      (source === 'server_bundle' && prev.source !== 'server_bundle');

    if (prev.updateAvailable && !isNewer && prev.latestRelease?.codeHash === release.codeHash) {
      return;
    }

    this.state = {
      updateAvailable: true,
      latestRelease: release,
      source: source === 'server_bundle' || prev.source !== 'server_bundle' ? source : prev.source,
    };
    this.notify();
  }

  private notify(): void {
    const snapshot = this.getState();
    this.listeners.forEach((l) => {
      try {
        l(snapshot);
      } catch {}
    });
  }

  public reconciliarComNuvem(allowPublish: boolean = false): void {
    if (typeof window === 'undefined' || !window.localStorage) return;

    const local = getLocalReleaseInfo();
    if (!local.codeHash || local.buildTimestamp <= 0) return;

    const remote = parseReleaseInfo(localStorage.getItem(APP_RELEASE_STORAGE_KEY));
    const ackHash = localStorage.getItem(APP_RELEASE_ACK_HASH_KEY);

    // Se a versão local já corresponde ou superou a reconhecida, limpa ack antigo
    if (ackHash && ackHash === local.codeHash) {
      try {
        localStorage.removeItem(APP_RELEASE_ACK_HASH_KEY);
      } catch {}
    }

    const decision = avaliarStatusAtualizacao(local, remote, false, ackHash);

    if (decision === 'update_available' && remote) {
      this.setUpdateAvailable(remote, 'cloud_sync');
      return;
    }

    if (
      decision === 'should_publish_local' &&
      (allowPublish || CloudSyncService.isConfiguracoesServerChecked()) &&
      this.publishedHashThisSession !== local.codeHash &&
      !CloudSyncService.isQuotaExceeded()
    ) {
      this.publishedHashThisSession = local.codeHash;
      try {
        localStorage.setItem(APP_RELEASE_STORAGE_KEY, JSON.stringify(local));
      } catch {}
      CloudSyncService.salvarConfiguracaoNuvem('app_release_info', 'APP_RELEASE_INFO', local).catch(() => {});
    }
  }

  public async verificarVersionJsonServidor(): Promise<boolean> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return false;
    const local = getLocalReleaseInfo();
    if (!local.codeHash || local.buildTimestamp <= 0) return false;

    try {
      const response = await fetch(`./version.json?t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      });
      if (!response.ok) return false;

      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json') && !contentType.includes('text/plain')) {
        return false;
      }

      const data = await response.json();
      const serverInfo = parseReleaseInfo(data);
      if (!serverInfo) return false;

      const decision = avaliarStatusAtualizacao(local, serverInfo, true, null);
      if (decision === 'update_available') {
        this.setUpdateAvailable(serverInfo, 'server_bundle');
        return true;
      }
    } catch {
      // Silencioso quando offline ou em rotas sem version.json
    }
    return false;
  }

  public iniciarMonitoramento(): void {
    if (this.isStarted || typeof window === 'undefined') return;
    this.isStarted = true;

    const handleCloudReleaseUpdated = () => {
      this.reconciliarComNuvem(false);
    };
    const handleServerChecked = () => {
      this.reconciliarComNuvem(true);
    };
    const handleFocusOrOnline = () => {
      this.reconciliarComNuvem(CloudSyncService.isConfiguracoesServerChecked());
      this.verificarVersionJsonServidor().catch(() => {});
    };
    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        handleFocusOrOnline();
      }
    };

    window.addEventListener('app_release_updated', handleCloudReleaseUpdated);
    window.addEventListener('app_release_server_checked', handleServerChecked);
    window.addEventListener('configuracoes_updated', handleCloudReleaseUpdated);
    window.addEventListener('focus', handleFocusOrOnline);
    window.addEventListener('online', handleFocusOrOnline);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    this.cleanupCallbacks.push(() => {
      window.removeEventListener('app_release_updated', handleCloudReleaseUpdated);
      window.removeEventListener('app_release_server_checked', handleServerChecked);
      window.removeEventListener('configuracoes_updated', handleCloudReleaseUpdated);
      window.removeEventListener('focus', handleFocusOrOnline);
      window.removeEventListener('online', handleFocusOrOnline);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    });

    // Checa imediatamente caso o servidor de configurações já tenha respondido
    if (CloudSyncService.isConfiguracoesServerChecked()) {
      this.reconciliarComNuvem(true);
    } else {
      this.reconciliarComNuvem(false);
    }

    // Verifica version.json após 3s e depois a cada 30s
    this.initialTimer = setTimeout(() => {
      this.verificarVersionJsonServidor().catch(() => {});
    }, 3000);

    this.pollTimer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        this.verificarVersionJsonServidor().catch(() => {});
      }
    }, 30000);
  }

  public pararMonitoramento(): void {
    this.cleanupCallbacks.forEach((fn) => {
      try {
        fn();
      } catch {}
    });
    this.cleanupCallbacks = [];
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.isStarted = false;
  }

  public async reiniciarSessaoComAtualizacao(): Promise<void> {
    const latest = this.state.latestRelease;
    if (latest?.codeHash && this.state.source === 'cloud_sync') {
      try {
        localStorage.setItem(APP_RELEASE_ACK_HASH_KEY, latest.codeHash);
      } catch {}
    }

    // Garante que alterações locais pendentes sejam enviadas antes de reiniciar a sessão
    try {
      await Promise.race([
        CloudSyncService.flushOutbox(),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]);
    } catch {}

    // Limpa caches HTTP/ServiceWorker caso existam para buscar o bundle novo
    try {
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((k) => window.caches.delete(k)));
      }
    } catch {}

    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  }
}

export const AppUpdateService = new AppUpdateManager();
