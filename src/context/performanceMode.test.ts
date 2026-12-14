import assert from 'node:assert/strict';
import {
  lerPreferenciaModoPerformance,
  PERFORMANCE_MODE_STORAGE_KEY,
  salvarPreferenciaModoPerformance,
  StorageLike,
} from './ThemeContext';

class MemoryStorage implements StorageLike {
  private data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

function run() {
  // 1. Sem preferência salva e OS sem redução -> false
  {
    const store = new MemoryStorage();
    assert.equal(lerPreferenciaModoPerformance(store, false), false);
  }

  // 2. Sem preferência salva e OS com redução de movimento -> true
  {
    const store = new MemoryStorage();
    assert.equal(lerPreferenciaModoPerformance(store, true), true);
  }

  // 3. Escolha manual 'false' prevalece sobre OS com redução ativa
  {
    const store = new MemoryStorage();
    salvarPreferenciaModoPerformance(false, store);
    assert.equal(store.getItem(PERFORMANCE_MODE_STORAGE_KEY), 'false');
    assert.equal(lerPreferenciaModoPerformance(store, true), false);
  }

  // 4. Escolha manual 'true' persiste corretamente
  {
    const store = new MemoryStorage();
    salvarPreferenciaModoPerformance(true, store);
    assert.equal(store.getItem(PERFORMANCE_MODE_STORAGE_KEY), 'true');
    assert.equal(lerPreferenciaModoPerformance(store, false), true);
  }

  console.log('✓ Todos os testes do Modo Performance passaram!');
}

run();
