import React, { useEffect, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import { AppUpdateService, AppUpdateState } from '../../services/appUpdateService';

export const AppUpdatePrompt: React.FC = () => {
  const [updateState, setUpdateState] = useState<AppUpdateState>(() => AppUpdateService.getState());
  const [minimizado, setMinimizado] = useState(false);
  const [reiniciando, setReiniciando] = useState(false);

  useEffect(() => {
    const unsub = AppUpdateService.subscribe((next) => {
      setUpdateState((prev) => {
        if (next.updateAvailable && next.latestRelease?.codeHash !== prev.latestRelease?.codeHash) {
          setMinimizado(false);
        }
        return next;
      });
    });
    return unsub;
  }, []);

  if (!updateState.updateAvailable) {
    return null;
  }

  const handleReiniciar = async () => {
    if (reiniciando) return;
    setReiniciando(true);
    await AppUpdateService.reiniciarSessaoComAtualizacao();
  };

  if (minimizado) {
    return (
      <div className="fixed bottom-4 right-4 z-[70] animate-in fade-in slide-in-from-bottom-2">
        <button
          type="button"
          onClick={() => setMinimizado(false)}
          className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-[#002172] hover:bg-[#001752] text-white text-xs font-bold shadow-2xl border border-blue-400/40 cursor-pointer transition-all"
        >
          <Sparkles className="w-4 h-4 text-[#91CA0C] animate-pulse shrink-0" />
          <span>Atualização disponível • Reiniciar sessão</span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-[70] animate-in fade-in slide-in-from-bottom-3"
    >
      <div className="bg-white dark:bg-slate-900 border-2 border-[#002172] dark:border-blue-500 rounded-2xl shadow-2xl p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#002172] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Sparkles className="w-5 h-5 text-[#91CA0C]" />
            </div>
            <div className="space-y-1">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white leading-tight">
                Nova atualização disponível
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                O sistema recebeu uma atualização recente. Recomendamos que você reinicie sua sessão para carregar todas as novidades com segurança.
              </p>
              {updateState.latestRelease?.releaseIso && (
                <p className="text-[10.5px] font-mono text-slate-400 dark:text-slate-500">
                  Versão publicada em{' '}
                  {new Date(updateState.latestRelease.releaseIso).toLocaleString('pt-BR')}
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMinimizado(true)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg transition-colors cursor-pointer shrink-0"
            title="Minimizar aviso"
            aria-label="Minimizar aviso de atualização"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={reiniciando}
            onClick={() => setMinimizado(true)}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            Mais tarde
          </button>
          <button
            type="button"
            disabled={reiniciando}
            onClick={handleReiniciar}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#002172] hover:bg-[#001752] text-white text-xs font-bold shadow-md transition-all cursor-pointer disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#91CA0C] ${reiniciando ? 'animate-spin' : ''}`} />
            <span>{reiniciando ? 'Reiniciando sessão...' : 'Reiniciar Sessão'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
