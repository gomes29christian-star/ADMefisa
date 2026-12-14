import { CloudSyncService, StorageLike } from './cloudSyncService';

export const INTRO_PDF_SCANNER_STORAGE_KEY = 'mefisa_intro_pdf_scanner_v1_seen_by_user';
export const INTRO_PDF_SCANNER_CONFIG_ID = 'intro_pdf_scanner_v1';

function getBrowserStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {}
  return null;
}

export function mesclarMapasIntroVisto(
  localMap: Record<string, string>,
  remoteMap: Record<string, string>
): Record<string, string> {
  return {
    ...(remoteMap || {}),
    ...(localMap || {}),
  };
}

export function lerMapaIntroVisto(storage?: StorageLike | null): Record<string, string> {
  const store = storage === undefined ? getBrowserStorage() : storage;
  if (!store) return {};
  try {
    const raw = store.getItem(INTRO_PDF_SCANNER_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, string>;
    }
  } catch {}
  return {};
}

export function usuarioJaViuIntroPdfScanner(
  usuarioId?: string,
  storage?: StorageLike | null
): boolean {
  if (!usuarioId) return true;
  const mapa = lerMapaIntroVisto(storage);
  return Boolean(mapa[usuarioId]);
}

export function marcarIntroPdfScannerComoVisto(
  usuarioId?: string,
  storage?: StorageLike | null,
  syncToCloud = true
): Record<string, string> {
  if (!usuarioId) return lerMapaIntroVisto(storage);
  const store = storage === undefined ? getBrowserStorage() : storage;
  const mapaAtual = lerMapaIntroVisto(store);
  const novoMapa: Record<string, string> = {
    ...mapaAtual,
    [usuarioId]: mapaAtual[usuarioId] || new Date().toISOString(),
  };

  if (store) {
    try {
      store.setItem(INTRO_PDF_SCANNER_STORAGE_KEY, JSON.stringify(novoMapa));
    } catch {}
  }

  if (syncToCloud) {
    CloudSyncService.salvarConfiguracaoNuvem(
      INTRO_PDF_SCANNER_CONFIG_ID,
      'INTRO_PDF_SCANNER_V1',
      novoMapa
    ).catch(() => {});
  }

  return novoMapa;
}

export const INTRO_REPLAY_ONCE_STORAGE_KEY = 'mefisa_intro_pdf_scanner_replay_once';
export const INTRO_REPLAY_ONCE_TOKEN = 'apresentacao-2026-12-10-v1';

export function deveExibirReplayApresentacaoUmaVez(storage?: StorageLike | null): boolean {
  const store = storage === undefined ? getBrowserStorage() : storage;
  if (!store) return false;
  try {
    return store.getItem(INTRO_REPLAY_ONCE_STORAGE_KEY) !== INTRO_REPLAY_ONCE_TOKEN;
  } catch {
    return false;
  }
}

export function consumirReplayApresentacaoUmaVez(storage?: StorageLike | null): void {
  const store = storage === undefined ? getBrowserStorage() : storage;
  if (!store) return;
  try {
    store.setItem(INTRO_REPLAY_ONCE_STORAGE_KEY, INTRO_REPLAY_ONCE_TOKEN);
  } catch {}
}

