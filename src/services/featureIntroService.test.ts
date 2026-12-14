/**
 * Testes Unitários — Controle de Exibição por Usuário e Mesclagem Multi-Dispositivo
 * da Apresentação Cinematográfica do Escaneador de Guias PDF
 */

import assert from 'node:assert/strict';
import {
  consumirReplayApresentacaoUmaVez,
  deveExibirReplayApresentacaoUmaVez,
  INTRO_PDF_SCANNER_CONFIG_ID,
  INTRO_PDF_SCANNER_STORAGE_KEY,
  lerMapaIntroVisto,
  marcarIntroPdfScannerComoVisto,
  mesclarMapasIntroVisto,
  usuarioJaViuIntroPdfScanner,
} from './featureIntroService';
import { CloudSyncManager, FirestoreSyncAdapter, QuerySnapshotLike, SyncCollectionName } from './cloudSyncService';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string): string | null {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string): void {
    this.map.set(k, v);
  }
  removeItem(k: string): void {
    this.map.delete(k);
  }
}

function createSharedMockFirestore(): FirestoreSyncAdapter {
  const db = new Map<string, Map<string, Record<string, any>>>();

  const makeSnap = (col: string): QuerySnapshotLike => {
    const colMap = db.get(col) || new Map<string, Record<string, any>>();
    const docs = Array.from(colMap.entries()).map(([id, data]) => ({
      id,
      data: () => ({ ...data }),
    }));
    return {
      empty: docs.length === 0,
      size: docs.length,
      metadata: { fromCache: false },
      forEach(cb) {
        docs.forEach(cb);
      },
      docChanges() {
        return docs.map((doc) => ({ type: 'added' as const, doc }));
      },
    };
  };

  return {
    async setDocument(col: SyncCollectionName, docId: string, data: Record<string, any>) {
      if (!db.has(col)) db.set(col, new Map());
      db.get(col)!.set(docId, { ...data });
    },
    async deleteDocument(col: SyncCollectionName, docId: string) {
      if (db.has(col)) db.get(col)!.delete(docId);
    },
    async getServerCollection(col: SyncCollectionName) {
      return makeSnap(col);
    },
    listenCollection(_col, _onNext) {
      return () => {};
    },
  };
}

async function run() {
  console.log('======================================================');
  console.log('TESTES UNITÁRIOS — ESTREIA CINEMATOGRÁFICA POR USUÁRIO');
  console.log('======================================================\n');

  // TESTE 1: Controle independente por usuário no mesmo navegador
  {
    const store = new MemoryStorage();
    assert.equal(usuarioJaViuIntroPdfScanner('usr-christian', store), false);
    assert.equal(usuarioJaViuIntroPdfScanner('usr-ana', store), false);

    marcarIntroPdfScannerComoVisto('usr-christian', store, false);

    assert.equal(usuarioJaViuIntroPdfScanner('usr-christian', store), true);
    assert.equal(usuarioJaViuIntroPdfScanner('usr-ana', store), false);

    marcarIntroPdfScannerComoVisto('usr-ana', store, false);
    assert.equal(usuarioJaViuIntroPdfScanner('usr-ana', store), true);
    console.log('✓ [PASSOU] Teste 1: Exibição isolada 1 vez por usuário no mesmo navegador');
  }

  // TESTE 2: Mesclagem aditiva pura preserva marcações de todos os usuários
  {
    const merged = mesclarMapasIntroVisto(
      { 'usr-1': '2026-12-07T19:00:00Z' },
      { 'usr-2': '2026-12-07T19:05:00Z' }
    );
    assert.ok(merged['usr-1']);
    assert.ok(merged['usr-2']);
    console.log('✓ [PASSOU] Teste 2: Mesclagem aditiva preserva histórico de visualização de múltiplos usuários');
  }

  // TESTE 3: Sincronização entre PC 1 e PC 2 via CloudSyncManager sem sobrescrever outros usuários
  {
    const adapter = createSharedMockFirestore();
    const pc1Storage = new MemoryStorage();
    const pc2Storage = new MemoryStorage();

    const syncPc1 = new CloudSyncManager({ adapter, storage: pc1Storage, isNavigatorOnline: () => true });
    const syncPc2 = new CloudSyncManager({ adapter, storage: pc2Storage, isNavigatorOnline: () => true });

    // Christian assiste/pula no PC 1
    marcarIntroPdfScannerComoVisto('usr-christian', pc1Storage, false);
    await syncPc1.salvarConfiguracaoNuvem(
      INTRO_PDF_SCANNER_CONFIG_ID,
      'INTRO_PDF_SCANNER_V1',
      lerMapaIntroVisto(pc1Storage)
    );

    // Ana assiste localmente no PC 2 antes da reconciliação
    marcarIntroPdfScannerComoVisto('usr-ana', pc2Storage, false);

    // PC 2 reconcilia com o servidor -> deve manter Ana E incorporar Christian!
    await syncPc2.reconciliarAoRetomarSessao(true);

    const mapaPc2 = JSON.parse(pc2Storage.getItem(INTRO_PDF_SCANNER_STORAGE_KEY) || '{}');
    assert.ok(mapaPc2['usr-christian'], 'PC 2 deve receber confirmação de Christian vinda da nuvem');
    assert.ok(mapaPc2['usr-ana'], 'PC 2 deve preservar confirmação local de Ana na mesclagem');
    console.log('✓ [PASSOU] Teste 3: Sincronização multi-dispositivo mescla confirmações sem perda');
  }

  // TESTE 4: Replay único de apresentação aparece só uma vez e não reaparece após consumido
  {
    const store = new MemoryStorage();
    assert.equal(deveExibirReplayApresentacaoUmaVez(store), true);
    consumirReplayApresentacaoUmaVez(store);
    assert.equal(deveExibirReplayApresentacaoUmaVez(store), false);
    console.log('✓ [PASSOU] Teste 4: Replay único da apresentação exibe só 1 vez até ser fechado');
  }

  console.log('\n🎉 TODOS OS TESTES DA ESTREIA CINEMATOGRÁFICA PASSARAM!');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
