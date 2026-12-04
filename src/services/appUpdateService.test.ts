/**
 * Testes e Simulação Multi-Dispositivo — Detecção de Atualizações em Tempo Real (AppUpdateService + CloudSyncManager)
 */

import assert from 'node:assert/strict';
import {
  avaliarStatusAtualizacao,
  parseReleaseInfo,
  AppReleaseInfo,
} from './appUpdateService';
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

function createSharedMockFirestore(): {
  adapter: FirestoreSyncAdapter;
  emitServerSnapshot: (col: SyncCollectionName) => void;
} {
  const db = new Map<string, Map<string, Record<string, any>>>();
  const listeners = new Map<string, Array<(snap: QuerySnapshotLike) => void>>();

  const makeSnap = (col: string, fromCache = false): QuerySnapshotLike => {
    const colMap = db.get(col) || new Map<string, Record<string, any>>();
    const docs = Array.from(colMap.entries()).map(([id, data]) => ({
      id,
      data: () => ({ ...data }),
    }));
    return {
      empty: docs.length === 0,
      size: docs.length,
      metadata: { fromCache },
      forEach(cb) {
        docs.forEach(cb);
      },
      docChanges() {
        return docs.map((doc) => ({ type: 'added' as const, doc }));
      },
    };
  };

  const emitServerSnapshot = (col: SyncCollectionName) => {
    const snap = makeSnap(col, false);
    (listeners.get(col) || []).forEach((fn) => fn(snap));
  };

  const adapter: FirestoreSyncAdapter = {
    async setDocument(col, docId, data) {
      if (!db.has(col)) db.set(col, new Map());
      db.get(col)!.set(docId, { ...data });
      emitServerSnapshot(col);
    },
    async deleteDocument(col, docId) {
      if (db.has(col)) db.get(col)!.delete(docId);
      emitServerSnapshot(col);
    },
    async getServerCollection(col) {
      return makeSnap(col, false);
    },
    listenCollection(col, onNext) {
      if (!listeners.has(col)) listeners.set(col, []);
      listeners.get(col)!.push(onNext);
      onNext(makeSnap(col, false));
      return () => {
        listeners.set(
          col,
          (listeners.get(col) || []).filter((fn) => fn !== onNext)
        );
      };
    },
  };

  return { adapter, emitServerSnapshot };
}

async function runTests() {
  console.log('Iniciando testes do AppUpdateService + Simulação Multi-Dispositivo...');

  const v1: AppReleaseInfo = {
    codeHash: 'aaa111222333',
    buildTimestamp: 1700000000000,
    releaseIso: new Date(1700000000000).toISOString(),
  };

  const v2: AppReleaseInfo = {
    codeHash: 'bbb444555666',
    buildTimestamp: 1700000500000,
    releaseIso: new Date(1700000500000).toISOString(),
  };

  // 1. Mesmo código não dispara aviso nem republicação
  assert.equal(avaliarStatusAtualizacao(v1, v1, false, null), 'none');
  assert.equal(avaliarStatusAtualizacao(v1, v1, true, null), 'none');

  // 2. Sem registro remoto: nuvem deve publicar local; version.json não publica
  assert.equal(avaliarStatusAtualizacao(v1, null, false, null), 'should_publish_local');
  assert.equal(avaliarStatusAtualizacao(v1, null, true, null), 'none');

  // 3. Versão local mais nova que nuvem -> publica local na nuvem
  assert.equal(avaliarStatusAtualizacao(v2, v1, false, null), 'should_publish_local');

  // 4. Versão remota mais nova que local -> update_available em dispositivos antigos
  assert.equal(avaliarStatusAtualizacao(v1, v2, false, null), 'update_available');
  assert.equal(avaliarStatusAtualizacao(v1, v2, true, null), 'update_available');

  // 5. Cross-origin ackHash impede loop infinito quando host estático ainda não atualizou
  assert.equal(avaliarStatusAtualizacao(v1, v2, false, v2.codeHash), 'none');
  // Mas se version.json do mesmo host já tiver v2, volta a avisar
  assert.equal(avaliarStatusAtualizacao(v1, v2, true, v2.codeHash), 'update_available');

  // 6. Simulação real entre PC 1 (atualizado v2) e PC 2 (com site aberto em v1)
  const server = createSharedMockFirestore();
  const storagePc1 = new MemoryStorage();
  const storagePc2 = new MemoryStorage();

  const eventsPc2: string[] = [];
  const syncPc1 = new CloudSyncManager({
    adapter: server.adapter,
    storage: storagePc1,
    eventTarget: { dispatchEvent: () => true },
    isNavigatorOnline: () => true,
  });
  const syncPc2 = new CloudSyncManager({
    adapter: server.adapter,
    storage: storagePc2,
    eventTarget: {
      dispatchEvent: (ev: any) => {
        if (ev?.type) eventsPc2.push(ev.type);
        return true;
      },
    },
    isNavigatorOnline: () => true,
  });

  syncPc1.initRealtimeSync();
  syncPc2.initRealtimeSync();

  // PC 1 publica nova versão v2 na coleção configuracoes/app_release_info
  await syncPc1.salvarConfiguracaoNuvem('app_release_info', 'APP_RELEASE_INFO', v2);

  // PC 2 recebe imediatamente via snapshot em tempo real
  const rawPc2 = storagePc2.getItem('mefisa_app_release_info_v1');
  const parsedPc2 = parseReleaseInfo(rawPc2);
  assert.ok(parsedPc2, 'PC 2 deve gravar app_release_info recebido da nuvem');
  assert.equal(parsedPc2!.codeHash, v2.codeHash);
  assert.ok(eventsPc2.includes('app_release_updated'), 'PC 2 deve emitir evento app_release_updated');
  assert.equal(avaliarStatusAtualizacao(v1, parsedPc2, false, null), 'update_available');

  // 7. Garantia de não sobrescrever v2 durante restauração de backup de PC 2
  storagePc2.setItem('mefisa_app_release_info_v1', JSON.stringify(v1));
  await syncPc2.sincronizarTudoLocalParaNuvem();
  const serverSnap = await server.adapter.getServerCollection('configuracoes');
  let serverHashAfterBackupSync = '';
  serverSnap.forEach((doc) => {
    if (doc.id === 'app_release_info') {
      const p = parseReleaseInfo(doc.data().dadosJson);
      if (p) serverHashAfterBackupSync = p.codeHash;
    }
  });
  assert.equal(serverHashAfterBackupSync, v2.codeHash, 'Restauração de backup não deve sobrescrever app_release_info');

  console.log('Todos os testes do AppUpdateService passaram com sucesso!');
}

runTests().catch((err) => {
  console.error('Falha nos testes:', err);
  process.exit(1);
});
