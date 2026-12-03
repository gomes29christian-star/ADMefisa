import React, { useState, useRef } from 'react';
import {
  Database,
  Download,
  Upload,
  Copy,
  Check,
  ShieldCheck,
  AlertCircle,
  ExternalLink,
  Sparkles,
  RefreshCw,
  Layers,
} from 'lucide-react';
import { Lock } from 'lucide-react';
import { BackupSyncService } from '../../services/backupSyncService';
import { CloudSyncService } from '../../services/cloudSyncService';
import { Usuario } from '../../types/clinic';

interface BackupConfigViewProps {
  activeUsuario?: Usuario;
}

export const BackupConfigView: React.FC<BackupConfigViewProps> = ({ activeUsuario }) => {
  const isAdmin = activeUsuario?.papel === 'ADMINISTRADOR';
  const [resumo, setResumo] = useState(() => BackupSyncService.obterResumoLocal());
  const [copiado, setCopiado] = useState(false);
  const [importTexto, setImportTexto] = useState('');
  const [feedback, setFeedback] = useState<{ tipo: 'sucesso' | 'erro'; texto: string } | null>(null);
  const [modoManual, setModoManual] = useState(false);
  const [sincronizandoNuvem, setSincronizandoNuvem] = useState(false);
  const [importando, setImportando] = useState(false);
  const [quantidadeMultiplos, setQuantidadeMultiplos] = useState<number>(3);
  const [gerandoMultiplos, setGerandoMultiplos] = useState(false);
  const [progressoMultiplos, setProgressoMultiplos] = useState<{ atual: number; total: number } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const atualizarResumo = () => setResumo(BackupSyncService.obterResumoLocal());
    window.addEventListener('cloud_sync_updated', atualizarResumo);
    return () => window.removeEventListener('cloud_sync_updated', atualizarResumo);
  }, []);

  const isGitHubPages = typeof window !== 'undefined' && window.location.hostname.includes('github.io');
  const isStudio = typeof window !== 'undefined' && window.location.hostname.includes('run.app');

  const handleDownload = () => {
    try {
      BackupSyncService.baixarArquivoBackup();
      const agora = new Date();
      const hojeBr = `${String(agora.getDate()).padStart(2, '0')}/${String(agora.getMonth() + 1).padStart(2, '0')}/${agora.getFullYear()}`;
      try {
        localStorage.setItem('mefisa_data_ultimo_backup', hojeBr);
      } catch {}
      setFeedback({ tipo: 'sucesso', texto: 'Arquivo de backup completo baixado com sucesso!' });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setFeedback({ tipo: 'erro', texto: `Erro ao gerar download: ${msg}` });
    }
  };

  const handleDownloadMultiplos = async () => {
    const qtd = Math.max(2, Math.min(20, Math.floor(Number(quantidadeMultiplos) || 2)));
    setQuantidadeMultiplos(qtd);
    setGerandoMultiplos(true);
    setProgressoMultiplos({ atual: 0, total: qtd });
    setFeedback(null);
    try {
      await BackupSyncService.baixarMultiplosArquivosBackup(qtd, (atual, total) => {
        setProgressoMultiplos({ atual, total });
      });
      const agora = new Date();
      const hojeBr = `${String(agora.getDate()).padStart(2, '0')}/${String(agora.getMonth() + 1).padStart(2, '0')}/${agora.getFullYear()}`;
      try {
        localStorage.setItem('mefisa_data_ultimo_backup', hojeBr);
      } catch {}
      setFeedback({
        tipo: 'sucesso',
        texto: `${qtd} arquivos de backup independentes (uso único) gerados e baixados com sucesso! Cada arquivo tem uma chave própria e pode ser usado separadamente.`,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setFeedback({ tipo: 'erro', texto: `Erro ao gerar backups em lote: ${msg}` });
    } finally {
      setGerandoMultiplos(false);
      setProgressoMultiplos(null);
    }
  };

  const handleCopiar = async () => {
    const ok = await BackupSyncService.copiarBackupParaClipboard();
    if (ok) {
      setCopiado(true);
      setFeedback({ tipo: 'sucesso', texto: 'Dados da clínica copiados! Abra o GitHub Pages e clique em "Restaurar Dados".' });
      setTimeout(() => setCopiado(false), 3000);
    } else {
      setModoManual(true);
      const payload = BackupSyncService.gerarBackup();
      setImportTexto(JSON.stringify(payload, null, 2));
    }
  };

  const handleSincronizarNuvem = async () => {
    setSincronizandoNuvem(true);
    setFeedback(null);
    try {
      await CloudSyncService.forcarPullDaNuvem();
      await CloudSyncService.sincronizarTudoLocalParaNuvem();
      const novoResumo = BackupSyncService.obterResumoLocal();
      setResumo(novoResumo);
      setFeedback({
        tipo: 'sucesso',
        texto: `Dados sincronizados com a nuvem: ${novoResumo.pacientes} pacientes, ${novoResumo.autorizacoes} autorizações, ${novoResumo.guias} guias e ${novoResumo.usuarios} usuários carregados.`,
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      setFeedback({ tipo: 'erro', texto: `Falha ao sincronizar com a nuvem: ${msg}` });
    } finally {
      setSincronizandoNuvem(false);
    }
  };

  const handleArquivoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportando(true);
    setFeedback(null);
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const content = event.target?.result as string;
        const res = BackupSyncService.restaurarBackup(content, { skipCloudPush: true });
        if (res.sucesso) {
          setResumo(BackupSyncService.obterResumoLocal());
          setFeedback({ tipo: 'sucesso', texto: res.mensagem });
          try {
            await Promise.race([
              CloudSyncService.sincronizarTudoLocalParaNuvem(),
              new Promise((resolve) => setTimeout(resolve, 4000)),
            ]);
          } catch {}
          setTimeout(() => {
            window.location.reload();
          }, 900);
        } else {
          setFeedback({ tipo: 'erro', texto: res.mensagem });
        }
      } finally {
        setImportando(false);
      }
    };
    reader.onerror = () => {
      setImportando(false);
      setFeedback({ tipo: 'erro', texto: 'Não foi possível ler o arquivo .json selecionado.' });
    };
    reader.readAsText(file);
  };

  const handleRestaurarTexto = async () => {
    if (!importTexto.trim()) {
      setFeedback({ tipo: 'erro', texto: 'Cole o código JSON do backup antes de confirmar.' });
      return;
    }

    setImportando(true);
    setFeedback(null);
    try {
      const res = BackupSyncService.restaurarBackup(importTexto.trim(), { skipCloudPush: true });
      if (res.sucesso) {
        setResumo(BackupSyncService.obterResumoLocal());
        setFeedback({ tipo: 'sucesso', texto: res.mensagem });
        try {
          await Promise.race([
            CloudSyncService.sincronizarTudoLocalParaNuvem(),
            new Promise((resolve) => setTimeout(resolve, 4000)),
          ]);
        } catch {}
        setTimeout(() => {
          window.location.reload();
        }, 900);
      } else {
        setFeedback({ tipo: 'erro', texto: res.mensagem });
      }
    } finally {
      setImportando(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Banner Explicativo */}
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 shadow-xs">
            <Database className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold font-['Quicksand'] text-slate-900 dark:text-white flex items-center gap-2">
              <span>Sincronização e Migração de Dados da Clínica</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300">
                Studio ↔ GitHub Pages
              </span>
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              Todos os pacientes, médicos, autorizações, prontuários e preferências são gravados com total privacidade no armazenamento local do navegador (LocalStorage). Como navegadores protegem domínios diferentes (o AI Studio e o GitHub Pages não compartilham dados automaticamente), utilize os botões abaixo para migrar seus dados em segundos.
            </p>
          </div>
        </div>

        {/* Status do Ambiente Atual */}
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/90 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-slate-600 dark:text-slate-300">
              Ambiente detectado neste navegador:
            </span>
            <span className="font-bold text-slate-900 dark:text-white px-2 py-0.5 rounded-md bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600">
              {isGitHubPages ? '🌐 GitHub Pages (Produção)' : isStudio ? '🛠️ Google AI Studio (Desenvolvimento)' : '💻 Navegador'}
            </span>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Origem: <code className="font-mono text-[10px]">{typeof window !== 'undefined' ? window.location.origin : ''}</code>
          </div>
        </div>
      </div>

      {/* Resumo de Dados Presentes */}
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-slate-900 dark:text-white text-sm flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <span>Dados Salvos Atualmente Neste Navegador:</span>
          </h3>
          <button
            type="button"
            disabled={sincronizandoNuvem}
            onClick={handleSincronizarNuvem}
            className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${sincronizandoNuvem ? 'animate-spin' : ''}`} />
            <span>{sincronizandoNuvem ? 'Sincronizando...' : 'Sincronizar Agora com a Nuvem'}</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
          <div className="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/40 border border-blue-100 dark:border-blue-900 text-center">
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Pacientes</span>
            <span className="text-xl font-bold text-blue-700 dark:text-blue-300">{resumo.pacientes}</span>
          </div>

          <div className="p-3 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900 text-center">
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Médicos</span>
            <span className="text-xl font-bold text-emerald-700 dark:text-emerald-300">{resumo.prestadores}</span>
          </div>

          <div className="p-3 rounded-xl bg-amber-50/60 dark:bg-amber-950/40 border border-amber-100 dark:border-amber-900 text-center">
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Autorizações</span>
            <span className="text-xl font-bold text-amber-700 dark:text-amber-300">{resumo.autorizacoes}</span>
          </div>

          <div className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900 text-center">
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Guias</span>
            <span className="text-xl font-bold text-indigo-700 dark:text-indigo-300">{resumo.guias}</span>
          </div>

          <div className="p-3 rounded-xl bg-purple-50/60 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900 text-center">
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Tabela TUSS</span>
            <span className="text-xl font-bold text-purple-700 dark:text-purple-300">{resumo.procedimentos}</span>
          </div>

          <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-center">
            <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400">Usuários</span>
            <span className="text-xl font-bold text-slate-800 dark:text-slate-200">{resumo.usuarios}</span>
          </div>
        </div>
      </div>

      {/* Feedback de Operação */}
      {feedback && (
        <div
          className={`p-4 rounded-xl border flex items-center gap-2.5 text-xs font-semibold ${
            feedback.tipo === 'sucesso'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
              : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800'
          }`}
        >
          {feedback.tipo === 'sucesso' ? <Check className="w-5 h-5 shrink-0" /> : <AlertCircle className="w-5 h-5 shrink-0" />}
          <span>{feedback.texto}</span>
        </div>
      )}

      {/* Painéis Passo a Passo de Migração */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Passo 1: Exportação — Exclusivo Administradores */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900 shadow-2xs space-y-4">
          <div className="flex items-center gap-2 text-blue-900 dark:text-blue-300 font-bold text-base">
            {isAdmin ? <Download className="w-5 h-5" /> : <Lock className="w-5 h-5 text-slate-500" />}
            <span>Passo 1: Exportar Dados (Exclusivo ADM)</span>
          </div>

          {isAdmin ? (
            <>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Se você cadastrou pacientes, médicos ou autorizações aqui no Studio, gere o arquivo de backup para levar para o GitHub Pages.
              </p>

              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleDownload}
                  className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Baixar Arquivo Completo (.json)</span>
                </button>

                <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200/80 dark:border-blue-800/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      <span>Gerar Vários Backups de Uma Vez</span>
                    </span>
                    <span className="text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                      Uso único por arquivo
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[2, 3, 5, 10].map((qtdPreset) => (
                      <button
                        key={qtdPreset}
                        type="button"
                        disabled={gerandoMultiplos}
                        onClick={() => setQuantidadeMultiplos(qtdPreset)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer border ${
                          quantidadeMultiplos === qtdPreset
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-blue-50 dark:hover:bg-slate-700'
                        }`}
                      >
                        {qtdPreset}x
                      </button>
                    ))}
                    <div className="flex items-center gap-1.5 ml-auto">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Qtd:
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={20}
                        disabled={gerandoMultiplos}
                        value={quantidadeMultiplos}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          setQuantidadeMultiplos(Number.isNaN(val) ? 2 : Math.max(1, Math.min(20, val)));
                        }}
                        className="w-16 px-2 py-1 text-xs font-bold text-center rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={gerandoMultiplos}
                    onClick={handleDownloadMultiplos}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#002172] hover:bg-[#001752] text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Layers className="w-4 h-4 text-[#91CA0C]" />
                    <span>
                      {gerandoMultiplos && progressoMultiplos
                        ? `Gerando backup ${progressoMultiplos.atual} de ${progressoMultiplos.total}...`
                        : `Baixar ${Math.max(2, Math.min(20, quantidadeMultiplos))} Backups (.json)`}
                    </span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleCopiar}
                  className="w-full py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 hover:bg-blue-100/60 dark:hover:bg-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  {copiado ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copiado ? 'Copiado para Área de Transferência!' : 'Copiar Dados para Área de Transferência'}</span>
                </button>
              </div>
            </>
          ) : (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <div className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-slate-500" />
                <span>Exportação bloqueada para este perfil</span>
              </div>
              <p className="leading-relaxed">
                Por segurança, apenas usuários com perfil de <strong>Administrador (ADM)</strong> podem exportar backups da clínica. Você pode utilizar normalmente o painel ao lado para importar um arquivo <code className="font-mono">.json</code>.
              </p>
            </div>
          )}
        </div>

        {/* Passo 2: Importação (Liberado para qualquer usuário) */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900 shadow-2xs space-y-4">
          <div className="flex items-center gap-2 text-emerald-900 dark:text-emerald-300 font-bold text-base">
            <Upload className="w-5 h-5" />
            <span>Passo 2: Importar Dados (.json)</span>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Ao abrir o site no GitHub Pages, vá nesta mesma tela (ou clique em "Backup & Dados" no topo) e importe o arquivo.
          </p>

          <div className="space-y-2.5 pt-2">
            <input
              type="file"
              ref={fileInputRef}
              accept=".json"
              onChange={handleArquivoUpload}
              className="hidden"
            />

            <button
              type="button"
              disabled={importando}
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
            >
              <Upload className="w-4 h-4" />
              <span>{importando ? 'Importando Backup...' : 'Carregar Arquivo .json'}</span>
            </button>

            <button
              type="button"
              disabled={importando}
              onClick={() => setModoManual(!modoManual)}
              className="w-full py-3 px-4 rounded-xl bg-slate-50 dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/60 dark:hover:bg-slate-700 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <span>{modoManual ? 'Fechar Modo Texto' : 'Colar Dados Manualmente (Texto)'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Caixa de Texto Manual */}
      {modoManual && (
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 animate-in fade-in">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
            Cole os dados do backup abaixo:
          </label>
          <textarea
            rows={5}
            value={importTexto}
            onChange={(e) => setImportTexto(e.target.value)}
            placeholder='Cole aqui o código JSON copiado'
            className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-white text-xs font-mono"
          />
          <button
            type="button"
            disabled={importando}
            onClick={handleRestaurarTexto}
            className="py-2.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-2 cursor-pointer shadow-xs disabled:opacity-60"
          >
            <Check className="w-4 h-4" />
            <span>{importando ? 'Restaurando...' : 'Restaurar e Carregar Dados Imediatamente'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
