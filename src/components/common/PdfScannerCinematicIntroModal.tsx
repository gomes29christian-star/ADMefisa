import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Edit3,
  FileCheck2,
  FileText,
  KeyRound,
  Pause,
  Play,
  ScanLine,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';

interface PdfScannerCinematicIntroModalProps {
  isOpen: boolean;
  usuarioNome?: string;
  onSkipOrFinish: () => void;
  onGoToAutorizacoes: () => void;
}

interface AtoApresentacao {
  numero: string;
  tituloMenu: string;
  manchete: string;
  descricao: string;
  destaqueRodape: string;
}

const ATOS_APRESENTACAO: AtoApresentacao[] = [
  {
    numero: '01',
    tituloMenu: 'Envio Instantâneo do PDF',
    manchete: 'Chega de digitar cada guia campo por campo.',
    descricao:
      'Na aba de Autorizações, basta clicar em Importar Guia (PDF) ou arrastar o arquivo oficial da operadora para iniciar o preenchimento automático.',
    destaqueRodape: 'Compatível com guias SP/SADT digitais, independentemente da quantidade de sessões na tabela.',
  },
  {
    numero: '02',
    tituloMenu: 'Varredura Completa dos Dados',
    manchete: 'O sistema lê a guia inteira em uma única varredura.',
    descricao:
      'Número da Guia, Data da Autorização, Senha, Validade, Carteirinha, Paciente, Código do Procedimento e Quantidade são extraídos e preenchidos como Concluído.',
    destaqueRodape: 'Mesmo quando a tabela de Dados da Execução cresce ou muda de página, todos os blocos são localizados.',
  },
  {
    numero: '03',
    tituloMenu: 'Prestador Inteligente',
    manchete: 'Cadastro novo em 1 clique ou atualização automática.',
    descricao:
      'Se o solicitante da guia ainda não existir, você o cadastra na hora. Se já existir com CRM, CBO ou UF diferentes ou vazios, o sistema oferece atualizar o cadastro.',
    destaqueRodape: 'Os dados corrigidos são repassados diretamente ao prestador vinculado e à nova autorização.',
  },
  {
    numero: '04',
    tituloMenu: 'Pronto para TOKEN e Envio',
    manchete: 'Você só precisa preencher o TOKEN e as Observações.',
    descricao:
      'Com tudo conferido e validado em segundos, o cursor já vai direto para o campo de TOKEN para finalizar o registro com agilidade.',
    destaqueRodape: 'Menos digitação repetitiva, zero erros de transcrição e mais tempo livre na rotina.',
  },
];

const DURACAO_ATO_MS = 5600;

export const PdfScannerCinematicIntroModal: React.FC<PdfScannerCinematicIntroModalProps> = ({
  isOpen,
  usuarioNome,
  onSkipOrFinish,
  onGoToAutorizacoes,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [atoAtual, setAtoAtual] = useState(0);
  const [pausado, setPausado] = useState(false);

  // Reinicia para o Ato 01 sempre que abrir
  useEffect(() => {
    if (isOpen) {
      setAtoAtual(0);
      setPausado(false);
    }
  }, [isOpen]);

  // Auto-avanço suave pelos 4 atos (para no último ato)
  useEffect(() => {
    if (!isOpen || pausado || prefersReducedMotion) return;
    if (atoAtual >= ATOS_APRESENTACAO.length - 1) return;

    const timer = window.setTimeout(() => {
      setAtoAtual((prev) => Math.min(ATOS_APRESENTACAO.length - 1, prev + 1));
    }, DURACAO_ATO_MS);

    return () => window.clearTimeout(timer);
  }, [isOpen, atoAtual, pausado, prefersReducedMotion]);

  // Atalhos de teclado (ESC pula, setas navegam)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onSkipOrFinish();
      } else if (e.key === 'ArrowRight') {
        setPausado(true);
        setAtoAtual((prev) => Math.min(ATOS_APRESENTACAO.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setPausado(true);
        setAtoAtual((prev) => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onSkipOrFinish]);

  if (!isOpen) return null;

  const primeiroNome = (usuarioNome || '').trim().split(/\s+/)[0];
  const ato = ATOS_APRESENTACAO[atoAtual];
  const isUltimoAto = atoAtual === ATOS_APRESENTACAO.length - 1;

  const handleSelecionarAto = (idx: number) => {
    setAtoAtual(idx);
    setPausado(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="mefisa-intro-pdf-titulo"
      className="fixed inset-0 z-[65] flex items-center justify-center p-3 sm:p-6 bg-[#050B1D]/92 backdrop-blur-md"
    >
      {/* Palco Cinematográfico Principal */}
      <motion.div
        data-custom-motion="true"
        initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-full max-w-5xl bg-[#0B1430] text-white rounded-3xl border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Iluminação radial sutil de palco no topo */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-56 bg-[radial-gradient(ellipse_at_top,rgba(145,202,12,0.14),rgba(0,33,114,0.18)_50%,transparent_75%)]"
        />

        {/* Barra Superior do Palco */}
        <header className="relative z-10 flex items-center justify-between gap-4 px-5 sm:px-8 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5 text-xs text-white/80 font-medium min-w-0">
            <span className="font-bold text-white font-['Quicksand'] text-sm whitespace-nowrap shrink-0">
              Clínica Mefisa
            </span>
            <span aria-hidden="true" className="text-white/40">
              ·
            </span>
            <span className="truncate text-[#91CA0C] font-semibold">
              Novo Escaneador de Guias PDF
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPausado((p) => !p)}
              className="px-3 py-1.5 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 text-xs font-semibold text-white/90 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              aria-label={pausado ? 'Retomar reprodução automática' : 'Pausar reprodução automática'}
            >
              {pausado ? <Play className="w-3.5 h-3.5 text-[#91CA0C]" /> : <Pause className="w-3.5 h-3.5 text-sky-300" />}
              <span className="hidden sm:inline">{pausado ? 'Continuar' : 'Pausar'}</span>
            </button>

            <button
              type="button"
              onClick={onSkipOrFinish}
              className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-bold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Pular apresentação</span>
              <X className="w-3.5 h-3.5 text-white/80" />
            </button>
          </div>
        </header>

        {/* Área Central: Narrativa à esquerda + Cena Animada à direita */}
        <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-6 px-5 sm:px-8 py-6 sm:py-8 overflow-y-auto flex-1 items-stretch">
          {/* Coluna Esquerda: Trilha Narrativa e Capítulos */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xs text-white/75 font-medium">
                {primeiroNome ? `Olá, ${primeiroNome}` : 'Bem-vindo(a)'}
                <span aria-hidden="true" className="mx-2 text-white/40">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[#91CA0C] font-semibold">
                  Cena {ato.numero} de 04
                </span>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={`texto-${ato.numero}`}
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  className="space-y-3"
                >
                  <h2
                    id="mefisa-intro-pdf-titulo"
                    className="text-2xl sm:text-3xl font-bold font-['Quicksand'] text-white leading-tight [text-wrap:balance]"
                  >
                    {ato.manchete}
                  </h2>
                  <p className="text-sm text-white/80 leading-relaxed font-['Nunito_Sans']">
                    {ato.descricao}
                  </p>
                </motion.div>
              </AnimatePresence>
            </div>

            {/* Índice Interativo de Atos */}
            <nav aria-label="Etapas da apresentação" className="space-y-1.5 pt-2 border-t border-white/10">
              {ATOS_APRESENTACAO.map((item, idx) => {
                const ativo = idx === atoAtual;
                const concluido = idx < atoAtual;

                return (
                  <button
                    key={item.numero}
                    type="button"
                    onClick={() => handleSelecionarAto(idx)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer relative overflow-hidden ${
                      ativo
                        ? 'bg-[#13224D] border-sky-400/50 text-white'
                        : 'bg-transparent border-transparent hover:bg-white/6 text-white/70 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`font-mono tabular-nums font-bold ${
                            ativo ? 'text-[#91CA0C]' : concluido ? 'text-emerald-300' : 'text-white/50'
                          }`}
                        >
                          {item.numero}.
                        </span>
                        <span className={`truncate ${ativo ? 'font-bold text-white' : 'font-medium'}`}>
                          {item.tituloMenu}
                        </span>
                      </div>
                      {concluido && <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" />}
                    </div>

                    {/* Barra de progresso temporal do ato ativo (compositor scaleX) */}
                    {ativo && !pausado && !prefersReducedMotion && !isUltimoAto && (
                      <motion.div
                        key={`prog-${atoAtual}`}
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{ duration: DURACAO_ATO_MS / 1000, ease: 'linear' }}
                        style={{ transformOrigin: 'left' }}
                        className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#91CA0C]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Coluna Direita: Cena Visual Sincronizada */}
          <div className="lg:col-span-7 flex flex-col justify-between bg-[#070E24] rounded-2xl border border-white/12 p-5 sm:p-6 min-h-[340px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={`cena-${ato.numero}`}
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -10 }}
                transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                className="flex-1 flex flex-col justify-center"
              >
                {atoAtual === 0 && <CenaEnvioPdf reduced={Boolean(prefersReducedMotion)} />}
                {atoAtual === 1 && <CenaVarreduraGuia reduced={Boolean(prefersReducedMotion)} />}
                {atoAtual === 2 && <CenaPrestadorInteligente reduced={Boolean(prefersReducedMotion)} />}
                {atoAtual === 3 && <CenaProntoParaToken reduced={Boolean(prefersReducedMotion)} />}
              </motion.div>
            </AnimatePresence>

            <div className="mt-5 pt-3 border-t border-white/10 flex items-center gap-2 text-xs text-white/70">
              <ScanLine className="w-3.5 h-3.5 text-[#91CA0C] shrink-0" />
              <span>{ato.destaqueRodape}</span>
            </div>
          </div>
        </div>

        {/* Barra Inferior de Navegação */}
        <footer className="relative z-10 flex flex-wrap items-center justify-between gap-3 px-5 sm:px-8 py-4 border-t border-white/10 bg-[#081028]">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={atoAtual === 0}
              onClick={() => {
                setPausado(true);
                setAtoAtual((prev) => Math.max(0, prev - 1));
              }}
              className="px-3.5 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/12 disabled:opacity-35 disabled:cursor-not-allowed text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Anterior</span>
            </button>

            <span className="text-xs font-mono tabular-nums text-white/65 px-2">
              {ato.numero} / 04
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {isUltimoAto ? (
              <>
                <button
                  type="button"
                  onClick={onSkipOrFinish}
                  className="px-4 py-2 rounded-xl border border-white/20 bg-white/8 hover:bg-white/15 text-xs font-bold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Entrar no Sistema
                </button>
                <button
                  type="button"
                  onClick={onGoToAutorizacoes}
                  className="px-5 py-2 rounded-xl bg-[#91CA0C] hover:bg-[#a2df12] text-[#050B1D] text-xs font-extrabold flex items-center gap-2 shadow-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileCheck2 className="w-4 h-4" />
                  <span>Testar em Autorizações</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setPausado(true);
                  setAtoAtual((prev) => Math.min(ATOS_APRESENTACAO.length - 1, prev + 1));
                }}
                className="px-5 py-2 rounded-xl bg-[#91CA0C] hover:bg-[#a2df12] text-[#050B1D] text-xs font-extrabold flex items-center gap-1.5 shadow-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Próximo passo</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </footer>
      </motion.div>
    </div>
  );
};

/* ============================================================================
 * SUBCENAS ANIMADAS DE CADA ATO
 * ============================================================================ */

const CenaEnvioPdf: React.FC<{ reduced: boolean }> = ({ reduced }) => (
  <div className="space-y-4">
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {/* Antes: Digitação manual */}
      <div className="p-4 rounded-xl bg-white/4 border border-white/10 space-y-2.5 opacity-75">
        <div className="text-xs font-bold text-white/70">Antes · Digitação manual</div>
        <div className="space-y-1.5 text-[11px] font-mono text-white/55">
          <div className="line-through">Digitar Nº da Guia</div>
          <div className="line-through">Digitar Senha e Validade</div>
          <div className="line-through">Procurar Carteirinha e CBO</div>
          <div className="line-through">Contar sessões da tabela</div>
        </div>
      </div>

      {/* Agora: Botão Importar Guia (PDF) */}
      <motion.div
        initial={reduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: 0.1 }}
        className="p-4 rounded-xl bg-[#10204A] border border-[#91CA0C]/50 space-y-3"
      >
        <div className="text-xs font-bold text-[#91CA0C]">Agora · Um único envio</div>
        <div className="p-3 rounded-lg border border-dashed border-[#91CA0C]/60 bg-[#0B1430] flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#91CA0C] text-[#050B1D] flex items-center justify-center shrink-0">
            <Upload className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">Importar Guia (PDF)</div>
            <div className="text-[11px] text-white/70 truncate">SP-SADT SulAmérica / Tivita</div>
          </div>
        </div>
      </motion.div>
    </div>

    {/* Arquivo chegando no leitor */}
    <motion.div
      initial={reduced ? { opacity: 1 } : { opacity: 0, x: -16 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.4, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="p-3.5 rounded-xl bg-[#0E1A3D] border border-sky-400/35 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <FileText className="w-5 h-5 text-sky-300 shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-mono text-white truncate">guia_spsadt_autorizada.pdf</div>
          <div className="text-[11px] text-white/70">Texto selecionável detectado · Leitura instantânea</div>
        </div>
      </div>
      <CheckCircle2 className="w-4 h-4 text-[#91CA0C] shrink-0" />
    </motion.div>
  </div>
);

const CAMPOS_VARREDURA = [
  { label: 'Nº da Guia', valor: '249754818', cor: 'text-sky-300' },
  { label: 'Data / Senha', valor: '07/12/2026 · 5059905257', cor: 'text-[#91CA0C]' },
  { label: 'Validade da Senha', valor: '06/01/2027', cor: 'text-purple-300' },
  { label: 'Carteirinha', valor: '58288888488811410107', cor: 'text-cyan-300' },
  { label: 'Procedimento', valor: '66600499 · Fonoaudiologia ABA', cor: 'text-emerald-300' },
  { label: 'Quantidade', valor: '8 sessões · Status: Concluído', cor: 'text-white' },
];

const CenaVarreduraGuia: React.FC<{ reduced: boolean }> = ({ reduced }) => (
  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
    {/* Miniatura da guia com feixe luminoso */}
    <div className="sm:col-span-5 relative p-3.5 rounded-xl bg-[#0F1B3F] border border-white/15 overflow-hidden space-y-2">
      <div className="text-[11px] font-bold text-white/85 flex items-center justify-between">
        <span>GUIA SP/SADT</span>
        <span className="font-mono text-[10px] text-sky-300">ANS 006246</span>
      </div>
      <div className="space-y-1.5">
        <div className="h-3 rounded bg-sky-500/25 border border-sky-400/30" />
        <div className="h-3 rounded bg-[#91CA0C]/20 border border-[#91CA0C]/35" />
        <div className="h-3 rounded bg-cyan-400/20 border border-cyan-300/30" />
        <div className="h-3 rounded bg-amber-400/20 border border-amber-300/30" />
        <div className="h-8 rounded bg-emerald-400/20 border border-emerald-300/30 flex items-center px-2">
          <span className="text-[10px] font-mono text-emerald-200">Dados da Execução (1..N linhas)</span>
        </div>
      </div>

      {!reduced && (
        <motion.div
          aria-hidden="true"
          animate={{ y: [-10, 118, -10] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-[#91CA0C] to-transparent shadow-[0_0_12px_#91CA0C]"
        />
      )}
    </div>

    {/* Campos extraídos em sequência */}
    <div className="sm:col-span-7 space-y-1.5">
      {CAMPOS_VARREDURA.map((campo, idx) => (
        <motion.div
          key={campo.label}
          initial={reduced ? { opacity: 1 } : { opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.25, delay: reduced ? 0 : idx * 0.12 }}
          className="px-3 py-2 rounded-lg bg-[#0E1A3D] border border-white/10 flex items-center justify-between gap-3 text-xs"
        >
          <span className="text-white/75 font-medium whitespace-nowrap">{campo.label}</span>
          <span className={`font-mono tabular-nums font-bold truncate ${campo.cor}`}>
            {campo.valor}
          </span>
        </motion.div>
      ))}
    </div>
  </div>
);

const CenaPrestadorInteligente: React.FC<{ reduced: boolean }> = ({ reduced }) => (
  <div className="space-y-3">
    {/* Opção A: Não cadastrado */}
    <motion.div
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.05 }}
      className="p-4 rounded-xl bg-[#111E44] border border-amber-400/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-3">
        <UserPlus className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-white">Prestador novo na guia</div>
          <div className="text-[11px] font-mono text-white/75">
            Heloisa Brunow · CRM 61996 / SP · CBO 225112
          </div>
        </div>
      </div>
      <div className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11px] font-bold whitespace-nowrap shrink-0">
        Cadastrar com 1 clique
      </div>
    </motion.div>

    {/* Opção B: Já registrado com dados divergentes ou sem registro */}
    <motion.div
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: 0.25 }}
      className="p-4 rounded-xl bg-[#10224F] border border-sky-400/45 space-y-2.5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <Edit3 className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
          <div>
            <div className="text-xs font-bold text-white">Prestador vinculado com dados divergentes</div>
            <div className="text-[11px] text-white/75">
              Se CRM, CBO ou UF estiverem diferentes ou vazios, o sistema sugere atualizar:
            </div>
          </div>
        </div>
        <div className="px-3 py-1.5 rounded-lg bg-[#002172] border border-sky-400/50 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0">
          <UserCheck className="w-3.5 h-3.5 text-[#91CA0C]" />
          <span>Atualizar Dados</span>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 text-[11px] font-mono tabular-nums">
        <span className="px-2.5 py-1 rounded-lg bg-[#0B1430] border border-white/12 text-white/85">
          CRM: <span className="text-white/50 line-through">Sem registro</span> → <strong className="text-[#91CA0C]">61996</strong>
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-[#0B1430] border border-white/12 text-white/85">
          CBO: <span className="text-white/50 line-through">225125</span> → <strong className="text-[#91CA0C]">225112</strong>
        </span>
        <span className="px-2.5 py-1 rounded-lg bg-[#0B1430] border border-white/12 text-white/85">
          UF: <span className="text-white/50 line-through">RJ</span> → <strong className="text-[#91CA0C]">SP</strong>
        </span>
      </div>
    </motion.div>
  </div>
);

const CenaProntoParaToken: React.FC<{ reduced: boolean }> = ({ reduced }) => (
  <div className="space-y-3.5">
    <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-400/35 flex items-center justify-between gap-3">
      <div className="flex items-center gap-2.5">
        <CheckCircle2 className="w-4 h-4 text-[#91CA0C] shrink-0" />
        <span className="text-xs font-bold text-white">
          Guia, Senha, Paciente, Procedimento e Prestador preenchidos
        </span>
      </div>
      <span className="text-[11px] font-mono font-bold text-emerald-300 whitespace-nowrap shrink-0">
        Concluído
      </span>
    </div>

    <motion.div
      initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35, delay: 0.15 }}
      className="p-4 rounded-xl bg-[#10204A] border-2 border-[#91CA0C] space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-[#91CA0C]">
          <KeyRound className="w-4 h-4" />
          <span>Passo final manual do usuário</span>
        </div>
        <span className="text-[11px] text-white/75">Foco automático no TOKEN</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <div className="p-2.5 rounded-lg bg-[#070E24] border border-[#91CA0C]/60">
          <div className="text-[10px] text-white/70 mb-0.5">Código do TOKEN</div>
          <div className="font-mono text-white font-bold">TKN-9821-X</div>
        </div>
        <div className="p-2.5 rounded-lg bg-[#070E24] border border-white/15">
          <div className="text-[10px] text-white/70 mb-0.5">Observações</div>
          <div className="text-white/85">Anotações extras da guia...</div>
        </div>
      </div>
    </motion.div>
  </div>
);
