import React, { useState, useMemo, useEffect } from 'react';
import {
  FileCheck2,
  Calendar,
  Clock,
  Calculator,
  Plus,
  AlertTriangle,
  FileText,
  History,
  CheckCircle2,
  Edit3,
  Tag,
  Search,
  Filter,
  ShieldCheck,
  User,
  ArrowUpDown,
  Building,
  X,
  AlertCircle,
  Eye,
  Trash2,
  Check,
  ChevronDown,
  CreditCard,
  MessageSquare,
  Info,
  Upload,
  UserPlus,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { AutorizacaoV2, StatusAutorizacao, HistoricoStatusAutorizacao } from '../../types/autorizacao';
import {
  carregarAutorizacoesIniciais,
  salvarAutorizacoesStorage,
  calcularDiasCorridos,
  registrarAuditoriaAutorizacao,
  filtrarAutorizacoesLista,
  sincronizarTokenComGuias,
} from '../../services/autorizacoesService';
import { MOCK_PACIENTES, MOCK_PRESTADORES, MOCK_CONVENIOS, obterPrestadoresStorage, salvarPrestadoresStorage } from '../../data/mockClinicData';
import { DiaSemanaIndice, Prestador, StatusTokenPaciente, Usuario } from '../../types/clinic';
import { formatarDataBr, calcularAlinhamentoProximaAutorizacao, sanitizarCbo, contarOcorrenciasDiasNoMes, contarOcorrenciasDiasRestantesNoMes, calcularDatasSessoesAlinhadas } from '../../services/businessRules';
import { useTheme } from '../../context/ThemeContext';
import { TopScrollTableWrapper } from '../common/TopScrollTableWrapper';
import { PacientesService, converterDataParaIso } from '../../services/pacientesService';
import { ProcedimentosService, ProcedimentoCompleto } from '../../services/procedimentosService';
import { identificarSessoesPorSemanaDoProcedimento, obterDiasDeAtendimentoDoProcedimento } from '../../services/procedimentosPacienteService';
import { matchDateFilter, matchTextFilter } from '../../utils/filterUtils';
import { UserFiltersService } from '../../services/userFiltersService';
import { obterBadgeColorProcedimento, CLASS_TABELA_LISTRADA_ROW } from '../../utils/procedureStyles';
import {
  escanearArquivoGuiaPdf,
  detectarDivergenciasPrestadorPdf,
  PrestadorSugeridoAtualizacao,
  PrestadorSugeridoCadastro,
  ResultadoConciliacaoGuiaPdf,
} from '../../services/pdfGuiaScannerService';

function parseDiaSemanaNomeParaIndice(diaNome?: string | number): DiaSemanaIndice {
  if (typeof diaNome === 'number') {
    return (diaNome >= 0 && diaNome <= 6) ? (diaNome as DiaSemanaIndice) : 2;
  }
  if (!diaNome) return 2;
  const norm = String(diaNome).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  const num = parseInt(norm, 10);
  if (!isNaN(num) && num >= 0 && num <= 6) return num as DiaSemanaIndice;
  if (norm.includes('seg')) return 1;
  if (norm.includes('ter')) return 2;
  if (norm.includes('qua')) return 3;
  if (norm.includes('qui')) return 4;
  if (norm.includes('sex')) return 5;
  if (norm.includes('sab') || norm.includes('sáb')) return 6;
  if (norm.includes('dom')) return 0;
  return 2;
}

function formatarDataComDiaSemanaBr(dataBrOuIso?: string | null): string {
  if (!dataBrOuIso) return 'A definir';
  try {
    let d: Date;
    let dtBr: string;
    if (dataBrOuIso.includes('/')) {
      const [dia, mes, ano] = dataBrOuIso.split('/').map(Number);
      d = new Date(ano, mes - 1, dia);
      dtBr = dataBrOuIso;
    } else {
      const [ano, mes, dia] = dataBrOuIso.split('-').map(Number);
      d = new Date(ano, mes - 1, dia);
      dtBr = formatarDataBr(dataBrOuIso);
    }
    const DIAS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
    const diaNome = DIAS[d.getDay()] || '';
    return `${dtBr} (${diaNome})`;
  } catch {
    return dataBrOuIso;
  }
}

function formatarDiasAtendimentoTexto(diasBruto?: any): string {
  if (!diasBruto) return 'Terça-feira (Padrão)';
  const lista = Array.isArray(diasBruto) ? diasBruto : [diasBruto];
  if (lista.length === 0) return 'Terça-feira (Padrão)';
  const DIAS_NOMES = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];
  return lista.map((d) => (typeof d === 'number' ? DIAS_NOMES[d] || 'Terça-feira' : String(d))).join(', ');
}

interface AutorizacoesViewProps {
  onOpenCalculator: () => void;
  onOpenAudit: () => void;
  usuarioAtual: Usuario;
}

export const AutorizacoesView: React.FC<AutorizacoesViewProps> = ({
  onOpenCalculator,
  onOpenAudit,
  usuarioAtual,
}) => {
  const { getThemeStrokeStyle, showMonthInitials } = useTheme();
  const [autorizacoes, setAutorizacoes] = useState<AutorizacaoV2[]>(carregarAutorizacoesIniciais());
  const [sucessoMsg, setSucessoMsg] = useState<string | null>(null);
  const [idsSelecionados, setIdsSelecionados] = useState<string[]>([]);

  useEffect(() => {
    const handleStorage = () => {
      setAutorizacoes(carregarAutorizacoesIniciais());
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener('autorizacoes_updated', handleStorage as EventListener);
    window.addEventListener('pacientes_updated', handleStorage as EventListener);
    window.addEventListener('paciente_dados_globalmente_atualizados', handleStorage as EventListener);
    window.addEventListener('cloud_sync_updated', handleStorage as EventListener);
    // Recarregar sempre que montar ou focar a aba
    setAutorizacoes(carregarAutorizacoesIniciais());
    return () => {
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('autorizacoes_updated', handleStorage as EventListener);
      window.removeEventListener('pacientes_updated', handleStorage as EventListener);
      window.removeEventListener('paciente_dados_globalmente_atualizados', handleStorage as EventListener);
      window.removeEventListener('cloud_sync_updated', handleStorage as EventListener);
    };
  }, []);

  // Estados de Filtros Individuais Isolados por Usuário
  const padraoAutorizacoesFiltros = {
    filtroStatus: 'TODOS',
    filtroPeriodo: 'TODOS',
    filtroResponsavel: 'TODOS',
    filtroTempo: 'TODOS',
    filtroAlerta: 'TODOS',
    apenasMinhas: false,
    pesquisa: '',
    filtroDataInicio: '',
    filtroDataFim: '',
    secaoAtiva: 'TODAS' as 'TODAS' | 'ABA' | 'CONVENCIONAL',
    filtrosColunas: {
      paciente: '',
      token: '',
      procedimento: '',
      prestador: '',
      solicitacao: '',
      quantidade: '',
      status: '',
      responsavel: '',
    },
  };

  const savedAutFiltros = useMemo(
    () => UserFiltersService.obterFiltros('autorizacoes', usuarioAtual?.id, padraoAutorizacoesFiltros),
    [usuarioAtual?.id]
  );

  const [filtroStatus, setFiltroStatus] = useState<string>(savedAutFiltros.filtroStatus);
  const [filtroPeriodo, setFiltroPeriodo] = useState<string>(savedAutFiltros.filtroPeriodo);
  const [filtroResponsavel, setFiltroResponsavel] = useState<string>(savedAutFiltros.filtroResponsavel);
  const [filtroTempo, setFiltroTempo] = useState<string>(savedAutFiltros.filtroTempo);
  const [filtroAlerta, setFiltroAlerta] = useState<string>(savedAutFiltros.filtroAlerta);
  const [apenasMinhas, ApenasMinhas] = useState<boolean>(savedAutFiltros.apenasMinhas);
  const [pesquisa, setPesquisa] = useState<string>(savedAutFiltros.pesquisa);
  const [filtroDataInicio, setFiltroDataInicio] = useState<string>(savedAutFiltros.filtroDataInicio);
  const [filtroDataFim, setFiltroDataFim] = useState<string>(savedAutFiltros.filtroDataFim);
  const [secaoAtiva, setSecaoAtiva] = useState<'TODAS' | 'ABA' | 'CONVENCIONAL'>(savedAutFiltros.secaoAtiva);
  const [filtrosColunas, setFiltrosColunas] = useState(savedAutFiltros.filtrosColunas);

  // Recarrega os filtros ao alternar de usuário
  useEffect(() => {
    const f = UserFiltersService.obterFiltros('autorizacoes', usuarioAtual?.id, padraoAutorizacoesFiltros);
    setFiltroStatus(f.filtroStatus);
    setFiltroPeriodo(f.filtroPeriodo);
    setFiltroResponsavel(f.filtroResponsavel);
    setFiltroTempo(f.filtroTempo);
    setFiltroAlerta(f.filtroAlerta);
    ApenasMinhas(f.apenasMinhas);
    setPesquisa(f.pesquisa);
    setFiltroDataInicio(f.filtroDataInicio);
    setFiltroDataFim(f.filtroDataFim);
    setSecaoAtiva(f.secaoAtiva);
    setFiltrosColunas(f.filtrosColunas);
  }, [usuarioAtual?.id]);

  // Persiste automaticamente no localStorage por usuário
  useEffect(() => {
    UserFiltersService.salvarFiltros('autorizacoes', usuarioAtual?.id, {
      filtroStatus,
      filtroPeriodo,
      filtroResponsavel,
      filtroTempo,
      filtroAlerta,
      apenasMinhas,
      pesquisa,
      filtroDataInicio,
      filtroDataFim,
      secaoAtiva,
      filtrosColunas,
    });
  }, [
    filtroStatus,
    filtroPeriodo,
    filtroResponsavel,
    filtroTempo,
    filtroAlerta,
    apenasMinhas,
    pesquisa,
    filtroDataInicio,
    filtroDataFim,
    secaoAtiva,
    filtrosColunas,
    usuarioAtual?.id,
  ]);

  const temFiltroColunaAtivo = Object.values(filtrosColunas).some(v => Boolean(v && v.trim())) || Boolean(filtroDataInicio) || Boolean(filtroDataFim);

  const limparFiltrosColunas = () => {
    setFiltrosColunas({
      paciente: '',
      token: '',
      procedimento: '',
      prestador: '',
      solicitacao: '',
      quantidade: '',
      status: '',
      responsavel: '',
    });
    setFiltroDataInicio('');
    setFiltroDataFim('');
  };

  const limparTodosFiltros = () => {
    setSecaoAtiva('TODAS');
    setFiltroStatus('TODOS');
    setFiltroPeriodo('TODOS');
    setFiltroResponsavel('TODOS');
    setFiltroTempo('TODOS');
    setFiltroAlerta('TODOS');
    ApenasMinhas(false);
    setPesquisa('');
    limparFiltrosColunas();
  };

  const temAlgumFiltroAtivo =
    secaoAtiva !== 'TODAS' ||
    filtroStatus !== 'TODOS' ||
    filtroResponsavel !== 'TODOS' ||
    filtroTempo !== 'TODOS' ||
    filtroAlerta !== 'TODOS' ||
    apenasMinhas ||
    Boolean(pesquisa.trim()) ||
    temFiltroColunaAtivo;

  // Modais
  const [isNovoModalAberto, setIsNovoModalAberto] = useState(false);
  const [autorizacaoDetalhe, setAutorizacaoDetalhe] = useState<AutorizacaoV2 | null>(null);
  const [autorizacaoParaResultado, setAutorizacaoParaResultado] = useState<AutorizacaoV2 | null>(null);
  
  // Form Resultado
  const [novoStatusRes, setNovoStatusRes] = useState<StatusAutorizacao>('CONCLUIDO');
  const [numAutorizacaoRes, setNumAutorizacaoRes] = useState('');
  const [dataAutRes, setDataAutRes] = useState(new Date().toISOString().split('T')[0]);
  const [senhaRes, setSenhaRes] = useState('');
  const [dataValidadeSenhaRes, setDataValidadeSenhaRes] = useState('');
  const [justificativaRes, setJustificativaRes] = useState('');
  const [tokenRes, setTokenRes] = useState('');
  const [tokenStatusOpcaoRes, setTokenStatusOpcaoRes] = useState<'V' | 'NV'>('V');
  const [tokenJustificativaRes, setTokenJustificativaRes] = useState('');
  const [erroRes, setErroRes] = useState('');

  // Modal Rápido de Alteração/Registro de TOKEN na Lista
  const [modalTokenState, setModalTokenState] = useState<{
    aberto: boolean;
    autorizacao: AutorizacaoV2 | null;
    codigoToken: string;
    opcaoStatus: 'V' | 'NV';
    justificativa: string;
  }>({
    aberto: false,
    autorizacao: null,
    codigoToken: '',
    opcaoStatus: 'V',
    justificativa: '',
  });

  const handleAbrirModalToken = (aut: AutorizacaoV2) => {
    const isNv = aut.tokenStatus === 'NVJ' || aut.tokenStatus === 'NVNJ';
    setModalTokenState({
      aberto: true,
      autorizacao: aut,
      codigoToken: aut.token || '',
      opcaoStatus: isNv ? 'NV' : 'V',
      justificativa: aut.tokenJustificativa || '',
    });
  };

  const handleSalvarStatusTokenModal = () => {
    if (!modalTokenState.autorizacao) return;
    const aut = modalTokenState.autorizacao;
    const novoStatus: StatusTokenPaciente =
      modalTokenState.opcaoStatus === 'V'
        ? 'V'
        : modalTokenState.justificativa.trim()
        ? 'NVJ'
        : 'NVNJ';
    const novaJust = modalTokenState.opcaoStatus === 'NV' ? modalTokenState.justificativa.trim() || undefined : undefined;
    const novoCodigoToken = modalTokenState.codigoToken.trim() || undefined;

    let autAtualizadaRef: AutorizacaoV2 | undefined;
    const atualizadas = autorizacoes.map((a) => {
      if (a.id === aut.id) {
        autAtualizadaRef = {
          ...a,
          token: novoCodigoToken,
          tokenStatus: novoStatus,
          tokenJustificativa: novaJust,
          ultimaAtualizacao: new Date().toISOString(),
        };
        return autAtualizadaRef;
      }
      return a;
    });

    setAutorizacoes(atualizadas);
    salvarAutorizacoesStorage(atualizadas, autAtualizadaRef);
    sincronizarTokenComGuias(aut.id, novoCodigoToken, novoStatus, novaJust);
    if (autorizacaoDetalhe && autorizacaoDetalhe.id === aut.id && autAtualizadaRef) {
      setAutorizacaoDetalhe(autAtualizadaRef);
    }

    registrarAuditoriaAutorizacao(
      'AUTHORIZATION_TOKEN_UPDATED',
      `TOKEN da autorização ${aut.numeroAutorizacao || aut.pacienteNome} atualizado para [${novoCodigoToken || 'Sem código'}] (${novoStatus}).`,
      usuarioAtual.nome,
      aut.id,
      'token',
      aut.token || '',
      `${novoCodigoToken || ''} (${novoStatus})`,
      novaJust || ''
    );

    setModalTokenState({ aberto: false, autorizacao: null, codigoToken: '', opcaoStatus: 'V', justificativa: '' });
    setSucessoMsg(`TOKEN da autorização de ${aut.pacienteNome} atualizado com sucesso!`);
  };

  const handleAbrirResultado = (aut: AutorizacaoV2) => {
    const isNv = aut.tokenStatus === 'NVJ' || aut.tokenStatus === 'NVNJ';
    setAutorizacaoParaResultado(aut);
    setNumAutorizacaoRes(aut.numeroAutorizacao || '');
    setDataAutRes(aut.dataAutorizacao || new Date().toISOString().split('T')[0]);
    setSenhaRes(aut.senha || '');
    setDataValidadeSenhaRes(aut.dataValidadeSenha || '');
    setNovoStatusRes('CONCLUIDO');
    setJustificativaRes('');
    setTokenRes(aut.token || '');
    setTokenStatusOpcaoRes(isNv ? 'NV' : 'V');
    setTokenJustificativaRes(aut.tokenJustificativa || '');
    setErroRes('');
  };

  // Form Novo Registro — Deduplicação profunda e unificação de todas as fontes de pacientes por Nome
  const listaPacientes = useMemo(() => {
    const salvos = PacientesService.obterPacientes();
    const map = new Map<string, any>();
    const idsVistos = new Set<string>();

    const normalizarChaveNome = (nome: string) => {
      return (nome || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    };

    const adicionarPacienteUnico = (p: any, fallbackIdPrefix: string) => {
      if (!p || !p.nome || typeof p.nome !== 'string' || !p.nome.trim()) return;
      const cart = (p.carteirinhaAtual || p.carteirinha || '').trim();
      const key = normalizarChaveNome(p.nome);

      let existente = map.get(key);

      if (existente) {
        if (p.procedimentoPrincipal && !existente.procedimentos.includes(p.procedimentoPrincipal)) {
          existente.procedimentos.push(p.procedimentoPrincipal);
        }
        if (p.procedimento && !existente.procedimentos.includes(p.procedimento)) {
          existente.procedimentos.push(p.procedimento);
        }
        if (Array.isArray(p.procedimentos)) {
          p.procedimentos.forEach((proc: string) => {
            if (proc && !existente.procedimentos.includes(proc)) {
              existente.procedimentos.push(proc);
            }
          });
        }
        if (!existente.carteirinha && cart) {
          existente.carteirinha = cart;
          existente.carteirinhaAtual = cart;
        }
        if (!existente.prestadorNome && p.prestadorNome) {
          existente.prestadorNome = p.prestadorNome;
        }
        if (!existente.convenioPrincipalNome && (p.convenioPrincipalNome || p.convenioNome)) {
          existente.convenioPrincipalNome = p.convenioPrincipalNome || p.convenioNome;
          existente.convenioNome = p.convenioPrincipalNome || p.convenioNome;
        }
        if (p.frequenciasPorProcedimento && !existente.frequenciasPorProcedimento) {
          existente.frequenciasPorProcedimento = p.frequenciasPorProcedimento;
        } else if (p.frequenciasPorProcedimento && existente.frequenciasPorProcedimento) {
          existente.frequenciasPorProcedimento = { ...p.frequenciasPorProcedimento, ...existente.frequenciasPorProcedimento };
        }
        if (p.diasPorProcedimento && !existente.diasPorProcedimento) {
          existente.diasPorProcedimento = p.diasPorProcedimento;
        } else if (p.diasPorProcedimento && existente.diasPorProcedimento) {
          existente.diasPorProcedimento = { ...p.diasPorProcedimento, ...existente.diasPorProcedimento };
        }
        if (p.terapias && !existente.terapias) {
          existente.terapias = p.terapias;
        }
        return;
      }

      let pacId = p.id;
      if (!pacId || idsVistos.has(pacId)) {
        pacId = `${fallbackIdPrefix}-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;
      }
      idsVistos.add(pacId);

      const procs = new Set<string>();
      if (p.procedimentoPrincipal) procs.add(p.procedimentoPrincipal);
      if (p.procedimento) procs.add(p.procedimento);
      if (Array.isArray(p.procedimentos)) {
        p.procedimentos.forEach((proc: string) => {
          if (proc) procs.add(proc);
        });
      }

      map.set(key, {
        ...p,
        id: pacId,
        nome: p.nome.trim(),
        carteirinha: cart,
        carteirinhaAtual: cart,
        convenioNome: p.convenioPrincipalNome || p.convenioNome || '',
        convenioPrincipalNome: p.convenioPrincipalNome || p.convenioNome || '',
        procedimentoPrincipal: p.procedimentoPrincipal || p.procedimento || '',
        procedimentos: Array.from(procs),
        prestadorNome: p.prestadorNome || p.prestador || '',
        codigoProntuario: p.codigoProntuario || '',
        cpf: p.cpf || '',
        doutoresAtendentesNomes: p.doutoresAtendentesNomes || [],
        sessoesPorSemana:
          (p.sessoesPorSemana && Number(p.sessoesPorSemana) > 0 ? Number(p.sessoesPorSemana) : undefined) ||
          (p.quantidadeSemana && Number(p.quantidadeSemana) > 0 ? Number(p.quantidadeSemana) : undefined) ||
          (Array.isArray(p.diasDaSemana) && p.diasDaSemana.length > 0 ? p.diasDaSemana.length : undefined) ||
          1,
        frequenciasPorProcedimento: p.frequenciasPorProcedimento || {},
        diasPorProcedimento: p.diasPorProcedimento || {},
        terapias: p.terapias || [],
      });
    };

    // 1. Pacientes cadastrados no PacientesService
    salvos.forEach((p) => adicionarPacienteUnico(p, 'pac-cad'));

    // 2. Pacientes do histórico de autorizações (caso importados de planilhas)
    autorizacoes.forEach((a) => {
      if (a && a.pacienteNome) {
        adicionarPacienteUnico(
          {
            id: a.pacienteId,
            nome: a.pacienteNome,
            carteirinha: a.carteirinha,
            convenioNome: a.operadora,
            convenioPrincipalNome: a.operadora,
            procedimentoPrincipal: a.procedimento,
            prestadorNome: a.prestador,
          },
          'pac-aut'
        );
      }
    });

    // 3. Mocks de pacientes
    MOCK_PACIENTES.forEach((p) => adicionarPacienteUnico(p, 'pac-mock'));

    return Array.from(map.values()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  }, [autorizacoes, isNovoModalAberto]);

  const [novoPacienteId, setNovoPacienteId] = useState('');
  const [novoPacienteNomePersonalizado, setNovoPacienteNomePersonalizado] = useState('');
  const [termoBuscaPaciente, setTermoBuscaPaciente] = useState('');
  const [pacienteDropdownAberto, setPacienteDropdownAberto] = useState(false);
  const [novoOperadora, setNovoOperadora] = useState(MOCK_CONVENIOS[0]?.nome || 'SulAmérica Saúde');
  const [novoProcedimento, setNovoProcedimento] = useState('Psicologia ABA');
  const [pesquisaProcedimento, setPesquisaProcedimento] = useState('Psicologia ABA');
  const [procedimentoDropdownAberto, setProcedimentoDropdownAberto] = useState(false);
  const [mostrarTodosProcedimentos, setMostrarTodosProcedimentos] = useState(false);
  const [prestadoresLista, setPrestadoresLista] = useState<Prestador[]>(() => obterPrestadoresStorage());
  useEffect(() => {
    const syncPrest = () => setPrestadoresLista(obterPrestadoresStorage());
    window.addEventListener('prestadores_updated', syncPrest);
    window.addEventListener('cloud_sync_updated', syncPrest);
    window.addEventListener('storage', syncPrest);
    return () => {
      window.removeEventListener('prestadores_updated', syncPrest);
      window.removeEventListener('cloud_sync_updated', syncPrest);
      window.removeEventListener('storage', syncPrest);
    };
  }, []);

  const [novoPrestador, setNovoPrestador] = useState(prestadoresLista[0]?.nome || MOCK_PRESTADORES[0]?.nome || 'Dra. Ana Beatriz');
  const [pesquisaPrestador, setPesquisaPrestador] = useState(prestadoresLista[0]?.nome || MOCK_PRESTADORES[0]?.nome || 'Dra. Ana Beatriz');
  const [prestadorDropdownAberto, setPrestadorDropdownAberto] = useState(false);
  const [novoSessoesPorSemana, setNovoSessoesPorSemana] = useState(2);
  const [modoCiclo, setModoCiclo] = useState<'MES_INTEIRO' | 'RESTANTE'>('MES_INTEIRO');
  const [novoStatusCriacao, setNovoStatusCriacao] = useState<StatusAutorizacao>('EM_ANALISE');
  const [novaDataEmAnaliseDesde, setNovaDataEmAnaliseDesde] = useState(() => new Date().toISOString().split('T')[0]);
  const [novoNumeroGuiaCriacao, setNovoNumeroGuiaCriacao] = useState('');
  const [novaDataAutorizacaoCriacao, setNovaDataAutorizacaoCriacao] = useState(() => new Date().toISOString().split('T')[0]);
  const [novaSenhaCriacao, setNovaSenhaCriacao] = useState('');
  const [novaValidadeSenhaCriacao, setNovaValidadeSenhaCriacao] = useState('');
  const [novoMotivoRecusaCriacao, setNovoMotivoRecusaCriacao] = useState('');
  const [novaObservacoes, setNovaObservacoes] = useState('');
  const [novoToken, setNovoToken] = useState('');
  const [novoTokenStatusOpcao, setNovoTokenStatusOpcao] = useState<'V' | 'NV'>('V');
  const [novoTokenJustificativa, setNovoTokenJustificativa] = useState('');
  const [novoProximaAutorizacao, setNovoProximaAutorizacao] = useState('');
  const [foiEditadoProximaAut, setFoiEditadoProximaAut] = useState(false);

  // Estados do Escaneador Automático de PDF da Guia
  const [pdfEscaneando, setPdfEscaneando] = useState(false);
  const [pdfErro, setPdfErro] = useState<string | null>(null);
  const [pdfNomeArquivo, setPdfNomeArquivo] = useState<string | null>(null);
  const [pdfResultadoScan, setPdfResultadoScan] = useState<ResultadoConciliacaoGuiaPdf | null>(null);
  const [pdfArrastando, setPdfArrastando] = useState(false);
  const [novoQuantidadePdf, setNovoQuantidadePdf] = useState<number | null>(null);
  const [novaCarteirinhaAvulsa, setNovaCarteirinhaAvulsa] = useState('');
  const [novaDataSolicitacaoPdf, setNovaDataSolicitacaoPdf] = useState('');
  const [prestadorDraftPdf, setPrestadorDraftPdf] = useState<PrestadorSugeridoCadastro | null>(null);
  const [prestadorCadastradoMsg, setPrestadorCadastradoMsg] = useState<string | null>(null);
  const [prestadorAtualizacaoDraftPdf, setPrestadorAtualizacaoDraftPdf] = useState<PrestadorSugeridoAtualizacao | null>(null);
  const [prestadorAtualizadoMsg, setPrestadorAtualizadoMsg] = useState<string | null>(null);
  const pdfInputRef = React.useRef<HTMLInputElement | null>(null);
  const tokenInputRef = React.useRef<HTMLInputElement | null>(null);
  const preenchidoPorPdfRef = React.useRef<boolean>(false);

  const [proximaAutorizacaoRes, setProximaAutorizacaoRes] = useState('');
  const [foiEditadoProximaAutRes, setFoiEditadoProximaAutRes] = useState(false);

  // Paciente atualmente selecionado no modal
  const pacienteSelecionadoObj = useMemo(() => {
    return listaPacientes.find(p => p.id === novoPacienteId) || null;
  }, [listaPacientes, novoPacienteId]);

  // Busca e consolidação universal de dados por NOME DO PACIENTE em todas as fontes
  const obterDadosConsolidadosDoPaciente = (nomePac: string, idPac?: string) => {
    if (!nomePac && !idPac) return { procedimentos: [], operadora: '', prestador: '', sessoesPorSemana: 1 };

    const procsSet = new Set<string>();
    let operadoraEncontrada = '';
    let prestadorEncontrado = '';
    let sessoesEncontradas = 1;

    const nomesCoincidem = (n1: string, n2: string) => {
      if (!n1 || !n2) return false;
      const s1 = n1.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      const s2 = n2.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
      return s1 === s2 || s1.includes(s2) || s2.includes(s1);
    };

    // 1. Procurar no PacientesService
    const cadastrados = PacientesService.obterPacientes();
    cadastrados.forEach((p) => {
      if ((idPac && p.id === idPac) || nomesCoincidem(p.nome, nomePac)) {
        if (p.procedimentoPrincipal) procsSet.add(p.procedimentoPrincipal.trim());
        if (Array.isArray(p.procedimentos)) {
          p.procedimentos.forEach((proc: string) => {
            if (proc && typeof proc === 'string') procsSet.add(proc.trim());
          });
        }
        if (!operadoraEncontrada) operadoraEncontrada = p.convenioPrincipalNome || p.convenioNome || '';
        if (!prestadorEncontrado) prestadorEncontrado = p.prestadorNome || '';
        const sQtd =
          (p.sessoesPorSemana && Number(p.sessoesPorSemana) > 0 ? Number(p.sessoesPorSemana) : undefined) ||
          (p.quantidadeSemana && Number(p.quantidadeSemana) > 0 ? Number(p.quantidadeSemana) : undefined) ||
          (Array.isArray(p.diasDaSemana) && p.diasDaSemana.length > 0 ? p.diasDaSemana.length : undefined);
        if (sQtd) sessoesEncontradas = sQtd;
      }
    });

    // 2. Procurar em MOCK_PACIENTES
    MOCK_PACIENTES.forEach((p) => {
      if ((idPac && p.id === idPac) || nomesCoincidem(p.nome, nomePac)) {
        if (p.procedimentoPrincipal) procsSet.add(p.procedimentoPrincipal.trim());
        if (Array.isArray(p.procedimentos)) {
          p.procedimentos.forEach((proc: string) => {
            if (proc && typeof proc === 'string') procsSet.add(proc.trim());
          });
        }
        if (!operadoraEncontrada) operadoraEncontrada = p.convenioPrincipalNome || p.convenioNome || '';
        if (!prestadorEncontrado) prestadorEncontrado = p.prestadorNome || '';
        const sQtd =
          (p.sessoesPorSemana && Number(p.sessoesPorSemana) > 0 ? Number(p.sessoesPorSemana) : undefined) ||
          (p.quantidadeSemana && Number(p.quantidadeSemana) > 0 ? Number(p.quantidadeSemana) : undefined) ||
          (Array.isArray(p.diasDaSemana) && p.diasDaSemana.length > 0 ? p.diasDaSemana.length : undefined);
        if (sQtd) sessoesEncontradas = sQtd;
      }
    });

    // 3. Procurar em autorizacoes
    autorizacoes.forEach((a) => {
      if ((idPac && a.pacienteId === idPac) || nomesCoincidem(a.pacienteNome, nomePac)) {
        if (a.procedimento) procsSet.add(a.procedimento.trim());
        if (!operadoraEncontrada && a.operadora) operadoraEncontrada = a.operadora;
        if (!prestadorEncontrado && a.prestador) prestadorEncontrado = a.prestador;
        if (sessoesEncontradas === 1 && a.sessoesPorSemana) sessoesEncontradas = a.sessoesPorSemana;
      }
    });

    return {
      procedimentos: Array.from(procsSet),
      operadora: operadoraEncontrada,
      prestador: prestadorEncontrado,
      sessoesPorSemana: sessoesEncontradas,
    };
  };

  // Lista de procedimentos do paciente selecionado (unificada por nome)
  const procedimentosDoPacienteSelecionado = useMemo(() => {
    if (!pacienteSelecionadoObj) return [];
    const dados = obterDadosConsolidadosDoPaciente(pacienteSelecionadoObj.nome, pacienteSelecionadoObj.id);
    return dados.procedimentos;
  }, [pacienteSelecionadoObj, autorizacoes, isNovoModalAberto]);

  // Auto-preenchimento de operadora, prestador e sessões por semana cadastrados para o paciente e procedimento
  const autoPreencherDadosDoPacienteEProcedimento = (pac: any, procNome: string) => {
    if (!pac) return;
    const pacAtualizado = PacientesService.obterPacientePorId(pac.id) ||
      PacientesService.obterPacientes().find(p => p.nome.toLowerCase() === pac.nome.toLowerCase()) || pac;

    const dados = obterDadosConsolidadosDoPaciente(pacAtualizado.nome, pacAtualizado.id);

    const autAnteriorProc = autorizacoes.find((a) => {
      const mesmoPac = a.pacienteId === pacAtualizado.id || (a.pacienteNome && a.pacienteNome.toLowerCase().includes(pacAtualizado.nome.toLowerCase()));
      const mesmoProc = !procNome || a.procedimento.toLowerCase().includes(procNome.toLowerCase());
      return mesmoPac && mesmoProc;
    });

    const convNome = pacAtualizado.convenioPrincipalNome || pacAtualizado.convenioNome || autAnteriorProc?.operadora || dados.operadora;
    if (convNome) {
      const convMatch = MOCK_CONVENIOS.find((c) =>
        c.nome.toLowerCase().includes(convNome.toLowerCase()) ||
        convNome.toLowerCase().includes(c.nome.toLowerCase())
      );
      setNovoOperadora(convMatch ? convMatch.nome : convNome);
    }

    const prestadorNome = pacAtualizado.prestadorNome || autAnteriorProc?.prestador || dados.prestador;
    if (prestadorNome) {
      setNovoPrestador(prestadorNome);
      setPesquisaPrestador(prestadorNome);
    }

    const sessoes = identificarSessoesPorSemanaDoProcedimento(pacAtualizado, procNome, autorizacoes);
    setNovoSessoesPorSemana(sessoes);
  };

  // Cálculo exato de sessões e semanas para Mês Completo (calendário real)
  const dadosCalculadosMes = useMemo(() => {
    try {
      const dataRef = novaDataAutorizacaoCriacao ? new Date(novaDataAutorizacaoCriacao + 'T12:00:00') : new Date();
      const ano = dataRef.getFullYear();
      const mes = dataRef.getMonth();

      const diasPac = obterDiasDeAtendimentoDoProcedimento(pacienteSelecionadoObj, novoProcedimento);

      return contarOcorrenciasDiasNoMes(ano, mes, diasPac, novoSessoesPorSemana || 1);
    } catch {
      return { totalSessoes: (novoSessoesPorSemana || 1) * 4, totalSemanas: 4, detalheDias: '' };
    }
  }, [novaDataAutorizacaoCriacao, pacienteSelecionadoObj, novoProcedimento, novoSessoesPorSemana]);

  // Cálculo exato de sessões e semanas para Período Restante do Mês (calendário real)
  const dadosCalculadosRestante = useMemo(() => {
    try {
      const dataRefStr = novaDataAutorizacaoCriacao || new Date().toISOString().split('T')[0];

      const diasPac = obterDiasDeAtendimentoDoProcedimento(pacienteSelecionadoObj, novoProcedimento);

      return contarOcorrenciasDiasRestantesNoMes(dataRefStr, diasPac, novoSessoesPorSemana || 1);
    } catch {
      return { totalSessoes: novoSessoesPorSemana || 1, totalSemanas: 1 };
    }
  }, [novaDataAutorizacaoCriacao, pacienteSelecionadoObj, novoProcedimento, novoSessoesPorSemana]);

  const semanasCalculadas = modoCiclo === 'MES_INTEIRO' ? dadosCalculadosMes.totalSemanas : dadosCalculadosRestante.totalSemanas;
  const sessoesExatasNoMesCompleto = dadosCalculadosMes.totalSessoes;

  // Quantidade total de sessões (prioriza quantidade extraída do PDF quando presente)
  const novoQuantidade = useMemo(() => {
    if (novoQuantidadePdf !== null && novoQuantidadePdf > 0) {
      return novoQuantidadePdf;
    }
    if (modoCiclo === 'MES_INTEIRO') {
      return dadosCalculadosMes.totalSessoes;
    }
    return dadosCalculadosRestante.totalSessoes;
  }, [novoQuantidadePdf, modoCiclo, dadosCalculadosMes, dadosCalculadosRestante]);

  // Lista de Procedimentos registrados (excluindo Avaliações e Reavaliações)
  const listaProcedimentos = useMemo(() => {
    const permitidos = ProcedimentosService.obterPermitidosParaAutorizacao();
    return permitidos.filter((proc) => {
      if (proc.categoria === 'AVALIACAO_ABA' || proc.categoria === 'REAVALIACAO_ABA') return false;
      const descNorm = (proc.descricao || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (descNorm.includes('avaliacao') || descNorm.includes('reavaliacao')) return false;
      return true;
    });
  }, [isNovoModalAberto]);

  const limparEstadoScanPdf = () => {
    preenchidoPorPdfRef.current = false;
    setPdfErro(null);
    setPdfNomeArquivo(null);
    setPdfResultadoScan(null);
    setNovoQuantidadePdf(null);
    setNovaCarteirinhaAvulsa('');
    setNovaDataSolicitacaoPdf('');
    setPrestadorDraftPdf(null);
    setPrestadorCadastradoMsg(null);
    setPrestadorAtualizacaoDraftPdf(null);
    setPrestadorAtualizadoMsg(null);
    if (pdfInputRef.current) {
      pdfInputRef.current.value = '';
    }
  };

  const handleProcessarArquivoPdf = async (file: File) => {
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setPdfErro('Selecione um arquivo no formato PDF (.pdf).');
      return;
    }

    setPdfEscaneando(true);
    setPdfErro(null);
    setPrestadorCadastradoMsg(null);
    setPrestadorAtualizadoMsg(null);

    try {
      const resultado = await escanearArquivoGuiaPdf(file, {
        pacientes: listaPacientes,
        procedimentos: listaProcedimentos,
        prestadores: prestadoresLista,
        convenios: MOCK_CONVENIOS,
      });

      preenchidoPorPdfRef.current = true;
      setPdfNomeArquivo(file.name);
      setPdfResultadoScan(resultado);
      setPrestadorDraftPdf(resultado.prestadorSugeridoCadastro);
      setPrestadorAtualizacaoDraftPdf(resultado.prestadorSugeridoAtualizacao);
      setFoiEditadoProximaAut(false);

      // Status inicial sempre Concluído ao ler PDF
      setNovoStatusCriacao('CONCLUIDO');

      // Dados da guia autorizada
      setNovoNumeroGuiaCriacao(resultado.extraido.numeroGuia || '');
      if (resultado.extraido.dataAutorizacao) {
        setNovaDataAutorizacaoCriacao(resultado.extraido.dataAutorizacao);
      }
      setNovaSenhaCriacao(resultado.extraido.senha || '');
      if (resultado.extraido.dataValidadeSenha) {
        setNovaValidadeSenhaCriacao(resultado.extraido.dataValidadeSenha);
      }
      setNovaDataSolicitacaoPdf(
        resultado.extraido.dataSolicitacao || resultado.extraido.dataAutorizacao || ''
      );

      // Operadora
      if (resultado.operadoraEncontrada) {
        setNovoOperadora(resultado.operadoraEncontrada);
      }

      // Paciente e Carteirinha
      setNovaCarteirinhaAvulsa(resultado.extraido.carteirinha || '');
      if (resultado.pacienteEncontrado) {
        setNovoPacienteId(resultado.pacienteEncontrado.id);
        setNovoPacienteNomePersonalizado('');
        setTermoBuscaPaciente('');
      } else {
        const nomeExtraido = resultado.extraido.pacienteNome || '';
        setNovoPacienteId(nomeExtraido ? `pac-avulso-${Date.now()}` : '');
        setNovoPacienteNomePersonalizado(nomeExtraido);
        setTermoBuscaPaciente(nomeExtraido);
      }
      setPacienteDropdownAberto(false);

      // Procedimento e Frequência
      let procNomeFinal = novoProcedimento;
      if (resultado.procedimentoEncontrado) {
        procNomeFinal = resultado.procedimentoEncontrado.descricao;
        setNovoProcedimento(procNomeFinal);
        setPesquisaProcedimento(procNomeFinal);
        if (resultado.pacienteEncontrado) {
          const sessoesPac = identificarSessoesPorSemanaDoProcedimento(
            resultado.pacienteEncontrado,
            procNomeFinal,
            autorizacoes
          );
          setNovoSessoesPorSemana(sessoesPac);
        } else if (resultado.procedimentoEncontrado.sessoesPorSemanaPadrao) {
          setNovoSessoesPorSemana(resultado.procedimentoEncontrado.sessoesPorSemanaPadrao);
        }
      } else if (resultado.extraido.procedimentoDescricao || resultado.extraido.codigoProcedimento) {
        procNomeFinal =
          resultado.extraido.procedimentoDescricao || resultado.extraido.codigoProcedimento || '';
        setNovoProcedimento(procNomeFinal);
        setPesquisaProcedimento(procNomeFinal);
      }
      setProcedimentoDropdownAberto(false);

      // Quantidade autorizada vinda do PDF
      if (resultado.extraido.quantidadeAutorizada && resultado.extraido.quantidadeAutorizada > 0) {
        setNovoQuantidadePdf(resultado.extraido.quantidadeAutorizada);
      } else {
        setNovoQuantidadePdf(null);
      }

      // Prestador (vinculado ou preparado para cadastro automático)
      if (resultado.prestadorEncontrado) {
        setNovoPrestador(resultado.prestadorEncontrado.nome);
        setPesquisaPrestador(resultado.prestadorEncontrado.nome);
      } else if (resultado.extraido.prestador?.nome) {
        setNovoPrestador(resultado.extraido.prestador.nome);
        setPesquisaPrestador(resultado.extraido.prestador.nome);
      }
      setPrestadorDropdownAberto(false);

      // Limpa TOKEN e Observações para o usuário preencher apenas esses dois campos
      setNovoToken('');
      setNovoTokenStatusOpcao('V');
      setNovoTokenJustificativa('');
      setNovaObservacoes('');

      setTimeout(() => {
        tokenInputRef.current?.focus();
      }, 150);
    } catch (err: any) {
      setPdfErro(err?.message || 'Não foi possível ler os dados deste arquivo PDF.');
    } finally {
      setPdfEscaneando(false);
    }
  };

  const handleCadastrarPrestadorDoPdf = () => {
    if (!prestadorDraftPdf || !prestadorDraftPdf.nome.trim()) return;

    const novoPrestadorObj: Prestador = {
      id: `pres-pdf-${Date.now()}`,
      nome: prestadorDraftPdf.nome.trim(),
      titulo:
        prestadorDraftPdf.titulo.trim() ||
        `${prestadorDraftPdf.orgaoClasse} ${prestadorDraftPdf.crmOuCrp}/${prestadorDraftPdf.uf}`.trim(),
      cbo: sanitizarCbo(prestadorDraftPdf.cbo) || prestadorDraftPdf.cbo.trim(),
      crmOuCrp: prestadorDraftPdf.crmOuCrp.trim(),
      orgaoClasse: prestadorDraftPdf.orgaoClasse,
      uf: (prestadorDraftPdf.uf || 'SP').toUpperCase().slice(0, 2),
      especialidade: prestadorDraftPdf.especialidade.trim() || 'Médico Solicitante',
      pastaAtribuida: prestadorDraftPdf.pastaAtribuida || 'Solicitante Externo (Guia PDF)',
      ativo: true,
      tipo: 'PRESTADOR',
    };

    const listaAtualizada = [...prestadoresLista, novoPrestadorObj];
    salvarPrestadoresStorage(listaAtualizada);
    setPrestadoresLista(listaAtualizada);
    setNovoPrestador(novoPrestadorObj.nome);
    setPesquisaPrestador(novoPrestadorObj.nome);
    setPrestadorDraftPdf(null);
    setPrestadorCadastradoMsg(
      `Prestador ${novoPrestadorObj.nome} (${novoPrestadorObj.orgaoClasse} ${novoPrestadorObj.crmOuCrp}/${novoPrestadorObj.uf}) cadastrado e vinculado!`
    );

    if (pdfResultadoScan) {
      setPdfResultadoScan({
        ...pdfResultadoScan,
        prestadorEncontrado: novoPrestadorObj,
        prestadorSugeridoCadastro: null,
        prestadorSugeridoAtualizacao: null,
      });
    }
  };

  const handleAtualizarPrestadorDoPdf = () => {
    if (!prestadorAtualizacaoDraftPdf) return;

    const cboLimpo =
      sanitizarCbo(prestadorAtualizacaoDraftPdf.cbo) || prestadorAtualizacaoDraftPdf.cbo.trim();
    const crmLimpo = prestadorAtualizacaoDraftPdf.crmOuCrp.trim();
    const ufLimpa = (prestadorAtualizacaoDraftPdf.uf || 'SP').toUpperCase().slice(0, 2);
    const orgaoNovo = prestadorAtualizacaoDraftPdf.orgaoClasse;

    let prestadorAtualizado: Prestador | null = null;

    const listaAtualizada = prestadoresLista.map((p) => {
      if (p.id !== prestadorAtualizacaoDraftPdf.prestadorId) return p;

      const tituloNovo = `${orgaoNovo} ${crmLimpo}${ufLimpa ? `/${ufLimpa}` : ''}`.trim();
      prestadorAtualizado = {
        ...p,
        orgaoClasse: orgaoNovo,
        crmOuCrp: crmLimpo || p.crmOuCrp,
        uf: ufLimpa || p.uf,
        cbo: cboLimpo || p.cbo,
        titulo: tituloNovo || p.titulo,
      };
      return prestadorAtualizado;
    });

    if (!prestadorAtualizado) return;

    salvarPrestadoresStorage(listaAtualizada);
    setPrestadoresLista(listaAtualizada);
    setNovoPrestador((prestadorAtualizado as Prestador).nome);
    setPesquisaPrestador((prestadorAtualizado as Prestador).nome);
    setPrestadorAtualizacaoDraftPdf(null);
    setPrestadorAtualizadoMsg(
      `Cadastro de ${(prestadorAtualizado as Prestador).nome} atualizado com ${orgaoNovo} ${crmLimpo}/${ufLimpa}${
        cboLimpo ? ` · CBO ${cboLimpo}` : ''
      }!`
    );

    if (pdfResultadoScan) {
      setPdfResultadoScan({
        ...pdfResultadoScan,
        prestadorEncontrado: prestadorAtualizado,
        prestadorSugeridoAtualizacao: null,
      });
    }
  };

  // Recalcula a data da Próxima Autorização automaticamente no modal de criação quando os parâmetros mudam
  useEffect(() => {
    if (!foiEditadoProximaAut && isNovoModalAberto) {
      const pac = pacienteSelecionadoObj;
      const diasPac = obterDiasDeAtendimentoDoProcedimento(pac, novoProcedimento);
      const diasArray: DiaSemanaIndice[] = (Array.isArray(diasPac) ? diasPac : [diasPac]).map((d) =>
        (typeof d === 'number' ? d : parseDiaSemanaNomeParaIndice(d)) as DiaSemanaIndice
      );

      const pacProximaIso = converterDataParaIso(pac?.proximaAutorizacaoData);
      const autCalc = calcularAlinhamentoProximaAutorizacao({
        diaSemanaHabitual: diasArray,
        dataInicioCicloStr: novaDataAutorizacaoCriacao || novaDataEmAnaliseDesde || pacProximaIso || new Date().toISOString().split('T')[0],
        sessoesPorSemana: novoSessoesPorSemana || 1,
        quantidadeTotalSessoes: novoQuantidade || 4,
      });

      setNovoProximaAutorizacao(autCalc.dataProximaAutorizacaoCalculada);
    }
  }, [
    isNovoModalAberto,
    foiEditadoProximaAut,
    pacienteSelecionadoObj,
    novaDataAutorizacaoCriacao,
    novaDataEmAnaliseDesde,
    novoSessoesPorSemana,
    novoQuantidade,
    novoProcedimento,
  ]);

  // Atualiza automaticamente a frequência semanal do paciente ao selecionar ou alterar o paciente ou procedimento
  useEffect(() => {
    if (isNovoModalAberto && pacienteSelecionadoObj) {
      const sessoes = identificarSessoesPorSemanaDoProcedimento(pacienteSelecionadoObj, novoProcedimento, autorizacoes);
      setNovoSessoesPorSemana(sessoes);
    }
  }, [isNovoModalAberto, pacienteSelecionadoObj, novoProcedimento, autorizacoes]);

  // Recalcula a data da Próxima Autorização no modal de registrar resultado quando a data da autorização muda
  useEffect(() => {
    if (autorizacaoParaResultado && !foiEditadoProximaAutRes) {
      const pac = listaPacientes.find(
        (p) => p.id === autorizacaoParaResultado.pacienteId || p.nome.toLowerCase() === autorizacaoParaResultado.pacienteNome.toLowerCase()
      );
      const diasPac = obterDiasDeAtendimentoDoProcedimento(pac, autorizacaoParaResultado.procedimento);
      const diasArray: DiaSemanaIndice[] = (Array.isArray(diasPac) ? diasPac : [diasPac]).map((d) =>
        (typeof d === 'number' ? d : parseDiaSemanaNomeParaIndice(d)) as DiaSemanaIndice
      );

      const alinhamento = calcularAlinhamentoProximaAutorizacao({
        diaSemanaHabitual: diasArray,
        dataInicioCicloStr: dataAutRes || autorizacaoParaResultado.dataSolicitacao || new Date().toISOString().split('T')[0],
        sessoesPorSemana: autorizacaoParaResultado.sessoesPorSemana || 1,
        quantidadeTotalSessoes: autorizacaoParaResultado.quantidadeSolicitada || 4,
      });

      setProximaAutorizacaoRes(alinhamento.dataProximaAutorizacaoCalculada);
    }
  }, [autorizacaoParaResultado, dataAutRes, foiEditadoProximaAutRes, listaPacientes]);

  // Data da última sessão calculada pelo sistema (Modal de Criação)
  const dataUltimaSessaoCalculada = useMemo(() => {
    try {
      const dataRefStr = novaDataAutorizacaoCriacao || new Date().toISOString().split('T')[0];
      const diasPac = obterDiasDeAtendimentoDoProcedimento(pacienteSelecionadoObj, novoProcedimento);
      const diasArray: DiaSemanaIndice[] = (Array.isArray(diasPac) ? diasPac : [diasPac]).map((d) =>
        (typeof d === 'number' ? d : parseDiaSemanaNomeParaIndice(d)) as DiaSemanaIndice
      );

      const sessoesCalc = calcularDatasSessoesAlinhadas({
        dataInicioStr: dataRefStr,
        quantidade: novoQuantidade || 4,
        sessoesPorSemana: novoSessoesPorSemana || 1,
        diasSemanaHabituais: diasArray,
      });

      if (sessoesCalc && sessoesCalc.length > 0) {
        return sessoesCalc[sessoesCalc.length - 1];
      }
      return null;
    } catch {
      return null;
    }
  }, [novaDataAutorizacaoCriacao, pacienteSelecionadoObj, novoProcedimento, novoQuantidade, novoSessoesPorSemana]);

  // Data da última sessão calculada pelo sistema (Modal de Resultado)
  const dataUltimaSessaoCalculadaRes = useMemo(() => {
    if (!autorizacaoParaResultado) return null;
    try {
      const pac = listaPacientes.find(
        (p) => p.id === autorizacaoParaResultado.pacienteId || p.nome.toLowerCase() === autorizacaoParaResultado.pacienteNome.toLowerCase()
      );
      const diasPac = obterDiasDeAtendimentoDoProcedimento(pac, autorizacaoParaResultado.procedimento);
      const diasArray: DiaSemanaIndice[] = (Array.isArray(diasPac) ? diasPac : [diasPac]).map((d) =>
        (typeof d === 'number' ? d : parseDiaSemanaNomeParaIndice(d)) as DiaSemanaIndice
      );

      const sessoesCalc = calcularDatasSessoesAlinhadas({
        dataInicioStr: dataAutRes || autorizacaoParaResultado.dataSolicitacao || new Date().toISOString().split('T')[0],
        quantidade: autorizacaoParaResultado.quantidadeSolicitada || 4,
        sessoesPorSemana: autorizacaoParaResultado.sessoesPorSemana || 1,
        diasSemanaHabituais: diasArray,
      });

      if (sessoesCalc && sessoesCalc.length > 0) {
        return sessoesCalc[sessoesCalc.length - 1];
      }
      return null;
    } catch {
      return null;
    }
  }, [autorizacaoParaResultado, dataAutRes, listaPacientes]);

  const diasAtendimentoProcedimentoAtual = useMemo(() => {
    if (!pacienteSelecionadoObj) return 'Terça-feira (Padrão)';
    const diasPac = obterDiasDeAtendimentoDoProcedimento(pacienteSelecionadoObj, novoProcedimento);
    return formatarDiasAtendimentoTexto(diasPac);
  }, [pacienteSelecionadoObj, novoProcedimento]);

  const diasAtendimentoProcedimentoRes = useMemo(() => {
    if (!autorizacaoParaResultado) return 'Terça-feira (Padrão)';
    const pac = listaPacientes.find(
      (p) => p.id === autorizacaoParaResultado.pacienteId || p.nome.toLowerCase() === autorizacaoParaResultado.pacienteNome.toLowerCase()
    );
    const diasPac = obterDiasDeAtendimentoDoProcedimento(pac, autorizacaoParaResultado.procedimento);
    return formatarDiasAtendimentoTexto(diasPac);
  }, [autorizacaoParaResultado, listaPacientes]);

  // Filtro de procedimentos restrito exclusivamente aos procedimentos que o paciente selecionado passa
  const listaProcedimentosFiltrados = useMemo(() => {
    let baseList = listaProcedimentos;

    // Se o paciente possui procedimentos vinculados e o usuário não clicou para exibir todos
    if (
      pacienteSelecionadoObj &&
      procedimentosDoPacienteSelecionado.length > 0 &&
      !mostrarTodosProcedimentos
    ) {
      const filtradosDoPaciente = listaProcedimentos.filter((p) => {
        return procedimentosDoPacienteSelecionado.some((pNome) => {
          const pNorm = pNome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          const descNorm = (p.descricao || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          return descNorm.includes(pNorm) || pNorm.includes(descNorm);
        });
      });

      // Adiciona sinteticamente procedimentos específicos que o paciente possua e que não estejam no catálogo TUSS padrão
      procedimentosDoPacienteSelecionado.forEach((pNome, idx) => {
        const pNorm = pNome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        const jaExiste = filtradosDoPaciente.some((p) => {
          const descNorm = (p.descricao || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
          return descNorm.includes(pNorm) || pNorm.includes(descNorm);
        });

        if (!jaExiste) {
          filtradosDoPaciente.push({
            id: `proc-pac-${idx}`,
            codigo: `PROC-${100 + idx}`,
            descricao: pNome,
            categoria: 'ABA_REGULAR',
            especialidade: 'Sessão Terapêutica Regular',
            preco: 91.4,
            permiteAutorizacao: true,
            sessoesPorSemanaPadrao: 3,
            duracaoHoras: 1,
            permiteDigitacao: true,
          });
        }
      });

      baseList = filtradosDoPaciente;
    }

    const query = pesquisaProcedimento
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

    const activeProcNorm = novoProcedimento
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

    // Se a pesquisa estiver vazia ou for idêntica ao procedimento ativo selecionado, não filtra para que todos os procedimentos do paciente continuem visíveis no dropdown
    if (!query || query === activeProcNorm) {
      return baseList;
    }

    return baseList.filter((p) => {
      const descNorm = (p.descricao || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const codNorm = (p.codigo || '').toLowerCase();
      const cidNorm = (p.cid || '').toLowerCase();
      const espNorm = (p.especialidade || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');

      return descNorm.includes(query) || codNorm.includes(query) || cidNorm.includes(query) || espNorm.includes(query);
    });
  }, [
    listaProcedimentos,
    pesquisaProcedimento,
    novoProcedimento,
    pacienteSelecionadoObj,
    procedimentosDoPacienteSelecionado,
    mostrarTodosProcedimentos,
  ]);

  const procedimentoSelecionadoObj = useMemo(() => {
    return (
      listaProcedimentos.find(
        (p) =>
          p.descricao.toLowerCase() === novoProcedimento.toLowerCase() ||
          p.codigo === novoProcedimento
      ) || null
    );
  }, [listaProcedimentos, novoProcedimento]);

  const handleSelecionarProcedimento = (proc: ProcedimentoCompleto) => {
    setNovoProcedimento(proc.descricao);
    setPesquisaProcedimento(proc.descricao);
    setProcedimentoDropdownAberto(false);

    if (pacienteSelecionadoObj) {
      autoPreencherDadosDoPacienteEProcedimento(pacienteSelecionadoObj, proc.descricao);
    } else if (proc.sessoesPorSemanaPadrao) {
      setNovoSessoesPorSemana(proc.sessoesPorSemanaPadrao);
    }
  };

  // Lista de Prestadores e Filtragem Inteligente
  const listaPrestadoresFiltrados = useMemo(() => {
    if (!pesquisaPrestador.trim()) return prestadoresLista;
    return prestadoresLista.filter((p) => {
      const textoCompleto = [
        p.nome,
        p.cpf,
        p.titulo,
        p.cbo,
        p.crmOuCrp,
        p.orgaoClasse,
        `${p.orgaoClasse} ${p.crmOuCrp}`,
        p.uf,
        p.especialidade,
        p.pastaAtribuida,
        ...(p.procedimentos || []),
      ]
        .filter(Boolean)
        .join(' ');

      return matchTextFilter(textoCompleto, pesquisaPrestador);
    });
  }, [pesquisaPrestador, prestadoresLista]);

  const prestadorSelecionadoObj = useMemo(() => {
    return (
      prestadoresLista.find(
        (p) =>
          p.nome.toLowerCase() === novoPrestador.toLowerCase() ||
          p.id === novoPrestador
      ) || null
    );
  }, [novoPrestador, prestadoresLista]);

  const handleSelecionarPrestador = (pres: Prestador) => {
    setNovoPrestador(pres.nome);
    setPesquisaPrestador(pres.nome);
    setPrestadorDropdownAberto(false);

    if (pdfResultadoScan?.extraido.prestador) {
      const sugestaoAtu = detectarDivergenciasPrestadorPdf(pres, pdfResultadoScan.extraido.prestador);
      setPrestadorDraftPdf(null);
      setPrestadorAtualizacaoDraftPdf(sugestaoAtu);
      setPrestadorAtualizadoMsg(null);
      setPdfResultadoScan({
        ...pdfResultadoScan,
        prestadorEncontrado: pres,
        prestadorSugeridoCadastro: null,
        prestadorSugeridoAtualizacao: sugestaoAtu,
      });
    }
  };

  // Ao abrir o modal, se não houver paciente selecionado (e não veio de scan PDF), seleciona o primeiro e preenche automaticamente
  useEffect(() => {
    if (isNovoModalAberto && listaPacientes.length > 0 && !preenchidoPorPdfRef.current) {
      let pacAtual = pacienteSelecionadoObj;
      if (!novoPacienteId || !listaPacientes.some(p => p.id === novoPacienteId)) {
        pacAtual = listaPacientes[0];
        setNovoPacienteId(pacAtual.id);
        setNovoPacienteNomePersonalizado('');
      }

      if (pacAtual) {
        const procsDoPaciente = Array.from(new Set([
          pacAtual.procedimentoPrincipal,
          ...(Array.isArray(pacAtual.procedimentos) ? pacAtual.procedimentos : []),
          ...autorizacoes
            .filter((a) => a.pacienteId === pacAtual.id || (a.pacienteNome && a.pacienteNome.toLowerCase() === pacAtual.nome.toLowerCase()))
            .map((a) => a.procedimento)
        ].filter(Boolean)));

        const procInicial = procsDoPaciente[0] || pacAtual.procedimentoPrincipal || 'Psicologia ABA';
        setNovoProcedimento(procInicial);
        setPesquisaProcedimento(procInicial);

        autoPreencherDadosDoPacienteEProcedimento(pacAtual, procInicial);
      }
      setTermoBuscaPaciente('');
      setMostrarTodosProcedimentos(false);
    }
  }, [isNovoModalAberto]);

  // Filtro instantâneo, inteligente e estrito por Paciente (Nome, Carteirinha, Prontuário, CPF)
  const listaPacientesFiltrados = useMemo(() => {
    if (!termoBuscaPaciente.trim()) return listaPacientes;

    const rawQuery = termoBuscaPaciente.trim();
    const queryNorm = rawQuery
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const tokens = queryNorm.split(/\s+/).filter(Boolean);
    const queryDigitos = rawQuery.replace(/\D/g, '');

    const avaliados = listaPacientes.map((p) => {
      const nomeNorm = (p.nome || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const cartLimpa = (p.carteirinhaAtual || p.carteirinha || '').replace(/\D/g, '');
      const cartRaw = (p.carteirinhaAtual || p.carteirinha || '').toLowerCase();
      const prontNorm = (p.codigoProntuario || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const cpfLimpo = (p.cpf || '').replace(/\D/g, '');

      // 1. Busca por Nome: TODOS os tokens digitados devem estar presentes no nome do paciente
      const matchNome = tokens.length > 0 && tokens.every((token) => nomeNorm.includes(token));

      // 2. Busca por Carteirinha ou Prontuário ou CPF (apenas se digitados caracteres correspondentes)
      const matchCart = cartRaw.includes(queryNorm) || (queryDigitos.length >= 3 && cartLimpa.includes(queryDigitos));
      const matchPront = prontNorm.includes(queryNorm);
      const matchCpf = queryDigitos.length >= 3 && cpfLimpo.includes(queryDigitos);

      // Cálculo de relevância para ordenar os mais prováveis no topo
      let pontuacao = 0;
      if (nomeNorm.startsWith(queryNorm)) {
        pontuacao = 100;
      } else if (nomeNorm.includes(` ${queryNorm}`)) {
        pontuacao = 80;
      } else if (matchNome) {
        pontuacao = 60;
      } else if (matchPront) {
        pontuacao = 40;
      } else if (matchCart) {
        pontuacao = 30;
      } else if (matchCpf) {
        pontuacao = 20;
      }

      return {
        paciente: p,
        valido: matchNome || matchCart || matchPront || matchCpf,
        pontuacao,
      };
    });

    return avaliados
      .filter((item) => item.valido)
      .sort((a, b) => b.pontuacao - a.pontuacao || a.paciente.nome.localeCompare(b.paciente.nome, 'pt-BR'))
      .map((item) => item.paciente);
  }, [listaPacientes, termoBuscaPaciente]);

  // Função para destacar os termos encontrados no nome do paciente
  const destacarTermosBusca = (texto: string, busca: string) => {
    if (!busca || !busca.trim() || !texto) return texto;
    const tokens = busca
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);

    if (tokens.length === 0) return texto;

    try {
      const regexPattern = tokens.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      const regex = new RegExp(`(${regexPattern})`, 'gi');
      const partes = texto.split(regex);

      return (
        <span>
          {partes.map((parte, i) => {
            const parteNorm = parte
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '');
            const isMatch = tokens.some((t) => parteNorm === t);

            return isMatch ? (
              <mark
                key={i}
                className="bg-yellow-300 dark:bg-amber-400 text-slate-950 font-black px-0.5 rounded-xs"
              >
                {parte}
              </mark>
            ) : (
              <span key={i}>{parte}</span>
            );
          })}
        </span>
      );
    } catch {
      return texto;
    }
  };

  const handleSelecionarPaciente = (pac: any) => {
    setNovoPacienteId(pac.id);
    setNovoPacienteNomePersonalizado('');
    setTermoBuscaPaciente('');
    setPacienteDropdownAberto(false);
    setMostrarTodosProcedimentos(false);

    // Identifica procedimentos cadastrados/histórico do paciente
    const procsDoPaciente = Array.from(new Set([
      pac.procedimentoPrincipal,
      ...(Array.isArray(pac.procedimentos) ? pac.procedimentos : []),
      ...autorizacoes
        .filter((a) => a.pacienteId === pac.id || (a.pacienteNome && a.pacienteNome.toLowerCase() === pac.nome.toLowerCase()))
        .map((a) => a.procedimento)
    ].filter(Boolean)));

    const procInicial = procsDoPaciente[0] || pac.procedimentoPrincipal || 'Psicologia ABA';
    setNovoProcedimento(procInicial);
    setPesquisaProcedimento(procInicial);

    autoPreencherDadosDoPacienteEProcedimento(pac, procInicial);
  };

  const hasObservacaoValida = (obs?: string) => {
    if (!obs) return false;
    const trimmed = obs.trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    if (lower === 'nenhuma observação registrada.' || lower === 'nenhuma observação registrada' || lower === 'sem observações' || lower === 'sem observacoes') return false;
    return true;
  };

  // Filtragem combinada e individual (incluindo secaoAtiva nas dependências para evitar lista travada)
  const autorizacoesFiltradas = useMemo(() => {
    return filtrarAutorizacoesLista(autorizacoes, {
      secaoAtiva,
      filtroStatus,
      filtroResponsavel,
      apenasMinhas,
      filtroTempo,
      filtroAlerta,
      pesquisa,
      filtroDataInicio,
      filtroDataFim,
      filtrosColunas,
      usuarioAtualNome: usuarioAtual?.nome,
    });
  }, [
    autorizacoes,
    secaoAtiva,
    filtroStatus,
    filtroResponsavel,
    apenasMinhas,
    filtroTempo,
    filtroAlerta,
    pesquisa,
    filtroDataInicio,
    filtroDataFim,
    filtrosColunas,
    usuarioAtual?.nome,
  ]);

  const responsaveisUnicos = useMemo(() => {
    const base = ['Ana Beatriz', 'Christian Gomes'];
    const extras = autorizacoes.map((a) => a.responsavel).filter(Boolean);
    return Array.from(new Set([...base, ...extras]));
  }, [autorizacoes]);

  // Indicadores para o Dashboard/Resumo
  const hojeStr = new Date().toISOString().split('T')[0];
  const totalConcluido = autorizacoes.filter(a => {
    if (a.status !== 'CONCLUIDO') return false;
    // Compara com a data da Próxima Autorização (proximaAutorizacao)
    return a.proximaAutorizacao === hojeStr || !a.proximaAutorizacao;
  }).length;
  const totalRecusado = autorizacoes.filter(a => a.status === 'RECUSADO').length;
  const totalEmAnalise = autorizacoes.filter(a => a.status === 'EM_ANALISE').length;
  const totalAtrasado = autorizacoes.filter(a => a.status === 'EM_ANALISE' && a.diasEmAnalise > 7).length;
  const autorizacoesComTokenNvnj = autorizacoesFiltradas.filter(
    (a) => a.tokenStatus === 'NVNJ' || ((a.tokenStatus as any) === 'NV' && !a.tokenJustificativa)
  );

  // Criar nova autorização
  const handleCriarAutorizacao = (e: React.FormEvent) => {
    e.preventDefault();
    const pacienteObj = listaPacientes.find(p => p.id === novoPacienteId);
    const pacNome = pacienteObj ? pacienteObj.nome : (novoPacienteNomePersonalizado || termoBuscaPaciente.trim() || 'Paciente Principal');
    const cart = pacienteObj
      ? (pacienteObj.carteirinhaAtual || pacienteObj.carteirinha || novaCarteirinhaAvulsa || '00000000')
      : (novaCarteirinhaAvulsa || '00000000');
    const pacId = pacienteObj ? pacienteObj.id : (novoPacienteId || `pac-avulso-${Date.now()}`);

    const prestadorObj = prestadoresLista.find(
      (p) => p.nome.toLowerCase() === novoPrestador.toLowerCase() || p.id === novoPrestador
    );
    const prestadorPdfFallback = pdfResultadoScan?.extraido.prestador;

    const crmFormatado = prestadorObj
      ? `${prestadorObj.orgaoClasse} ${prestadorObj.crmOuCrp}`
      : prestadorPdfFallback?.numeroConselho
      ? `${prestadorPdfFallback.orgaoClasse || 'CRM'} ${prestadorPdfFallback.numeroConselho}`
      : '';

    const isConcluido = novoStatusCriacao === 'CONCLUIDO';
    const isRecusado = novoStatusCriacao === 'RECUSADO';

    // Data de início da análise / solicitação ou autorização
    const dataSol = (novoStatusCriacao === 'EM_ANALISE' && novaDataEmAnaliseDesde)
      ? novaDataEmAnaliseDesde
      : (novaDataSolicitacaoPdf || new Date().toISOString().split('T')[0]);

    const dataAutEfetiva = isConcluido
      ? (novaDataAutorizacaoCriacao || new Date().toISOString().split('T')[0])
      : undefined;

    const diaIndice = pacienteObj?.diasSemanaHabituais && pacienteObj.diasSemanaHabituais.length > 0
      ? pacienteObj.diasSemanaHabituais
      : parseDiaSemanaNomeParaIndice(pacienteObj?.diaDaSemana);

    const proximaAutCalculada = novoProximaAutorizacao || calcularAlinhamentoProximaAutorizacao({
      diaSemanaHabitual: diaIndice,
      dataInicioCicloStr: isConcluido && dataAutEfetiva ? dataAutEfetiva : dataSol,
      sessoesPorSemana: novoSessoesPorSemana || 1,
      quantidadeTotalSessoes: novoQuantidade || 4,
    }).dataProximaAutorizacaoCalculada;

    // Se criada já como Concluída (Autorizada), atualiza a última data de autorização no perfil do paciente sem sobrescrever os outros procedimentos
    if (isConcluido && pacienteObj) {
      const normProcNew = (novoProcedimento || pacienteObj.procedimentoPrincipal || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '').trim();
      const todosPacientes = PacientesService.obterPacientes();
      const pacientesAtualizados = todosPacientes.map((p) => {
        const mesmoPac = p.id === pacienteObj.id || p.nome.toLowerCase().trim() === pacienteObj.nome.toLowerCase().trim();
        const normProcP = (p.procedimentoPrincipal || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '').trim();
        const mesmoProc = !normProcP || !normProcNew || normProcP.includes(normProcNew) || normProcNew.includes(normProcP);
        if (mesmoPac && mesmoProc) {
          return {
            ...p,
            proximaAutorizacaoData: proximaAutCalculada,
            ultimaAutorizacaoData: dataAutEfetiva || new Date().toISOString().split('T')[0],
            dataUltimaAtualizacao: new Date().toISOString(),
            atualizadoPor: usuarioAtual.nome,
          };
        }
        return p;
      });
      PacientesService.persistirPacientes(pacientesAtualizados);
    }

    const diasCalculados = novoStatusCriacao === 'EM_ANALISE'
      ? calcularDiasCorridos(dataSol)
      : 0;

    const numGuiaFormatado = novoNumeroGuiaCriacao.trim()
      ? novoNumeroGuiaCriacao.trim()
      : `AUT-2026-${Math.floor(1000 + Math.random() * 9000)}`;

    const tokenLimpo = novoToken.trim() || undefined;
    const tokenJustLimpa = novoTokenStatusOpcao === 'NV' ? novoTokenJustificativa.trim() || undefined : undefined;
    const tokenStatusCriado: StatusTokenPaciente | undefined =
      novoTokenStatusOpcao === 'NV'
        ? tokenJustLimpa
          ? 'NVJ'
          : 'NVNJ'
        : tokenLimpo
        ? 'V'
        : undefined;

    const novaAut: AutorizacaoV2 = {
      id: `aut-v2-${Date.now()}`,
      numeroAutorizacao: numGuiaFormatado,
      pacienteId: pacId,
      pacienteNome: pacNome,
      carteirinha: cart,
      operadora: novoOperadora,
      procedimento: novoProcedimento,
      prestador: prestadorObj?.nome || novoPrestador,
      cbo: sanitizarCbo(prestadorObj?.cbo || prestadorPdfFallback?.cbo) || '251510',
      crm: crmFormatado,
      uf: prestadorObj?.uf || prestadorPdfFallback?.uf || 'SP',
      dataSolicitacao: dataSol,
      dataAutorizacao: dataAutEfetiva,
      senha: isConcluido ? (novaSenhaCriacao.trim() || `AUT-${Math.floor(100000 + Math.random() * 900000)}`) : undefined,
      dataValidadeSenha: isConcluido ? (novaValidadeSenhaCriacao || new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]) : undefined,
      quantidadeSolicitada: novoQuantidade,
      sessoesPorSemana: novoSessoesPorSemana,
      competencia: new Date().toISOString().slice(0, 7),
      proximaAutorizacao: proximaAutCalculada,
      status: novoStatusCriacao,
      responsavel: usuarioAtual.nome,
      ultimaAtualizacao: new Date().toISOString(),
      diasEmAnalise: diasCalculados,
      token: tokenLimpo,
      tokenStatus: tokenStatusCriado,
      tokenJustificativa: tokenJustLimpa,
      historico: [
        {
          id: `hist-${Date.now()}`,
          statusAnterior: novoStatusCriacao,
          novoStatus: novoStatusCriacao,
          usuarioNome: usuarioAtual.nome,
          dataHora: new Date().toLocaleString('pt-BR'),
          justificativa: isRecusado
            ? (novoMotivoRecusaCriacao.trim() || 'Autorização cadastrada diretamente com status Recusado.')
            : isConcluido
            ? 'Autorização cadastrada diretamente como Concluída (Autorizada).'
            : `Autorização cadastrada em análise e vinculada ao prestador ${prestadorObj?.nome || novoPrestador}${
                prestadorObj ? ` (${prestadorObj.orgaoClasse} ${prestadorObj.crmOuCrp}, CBO: ${sanitizarCbo(prestadorObj.cbo)}, UF: ${prestadorObj.uf})` : ''
              }.`,
        },
      ],
      observacoes: novaObservacoes || (isRecusado && novoMotivoRecusaCriacao ? `Motivo recusa: ${novoMotivoRecusaCriacao}` : 'Nenhuma observação registrada.'),
    };

    const atualizadas = [novaAut, ...autorizacoes];
    setAutorizacoes(atualizadas);
    salvarAutorizacoesStorage(atualizadas, novaAut);

    registrarAuditoriaAutorizacao(
      'AUTHORIZATION_CREATED',
      `Nova autorização para ${pacNome} (${novoProcedimento}) criada com status ${novoStatusCriacao}.`,
      usuarioAtual.nome,
      novaAut.id
    );

    setSucessoMsg(`Autorização para ${pacNome} criada com sucesso (${novoStatusCriacao})!`);
    setIsNovoModalAberto(false);
    setNovaObservacoes('');
    setNovoToken('');
    setNovoTokenStatusOpcao('V');
    setNovoTokenJustificativa('');
    setTermoBuscaPaciente('');
    setNovoPacienteNomePersonalizado('');
    setNovoStatusCriacao('EM_ANALISE');
    setNovoNumeroGuiaCriacao('');
    setNovaDataAutorizacaoCriacao(new Date().toISOString().split('T')[0]);
    setNovaSenhaCriacao('');
    setNovaValidadeSenhaCriacao('');
    setNovoMotivoRecusaCriacao('');
    limparEstadoScanPdf();
  };

  // Registrar Resultado
  const handleSalvarResultado = (e: React.FormEvent) => {
    e.preventDefault();
    if (!autorizacaoParaResultado) return;

    if (novoStatusRes === 'RECUSADO' && !justificativaRes.trim()) {
      setErroRes('O motivo/justificativa da recusa é obrigatório para conformidade de auditoria.');
      return;
    }

    if (novoStatusRes === 'CONCLUIDO') {
      if (!numAutorizacaoRes.trim()) {
        setErroRes('O N° da Guia / Autorização é obrigatório para concluir.');
        return;
      }
      if (!dataAutRes.trim()) {
        setErroRes('A Data da Autorização é obrigatória para concluir.');
        return;
      }
      if (!senhaRes.trim()) {
        setErroRes('A Senha da Autorização é obrigatória para concluir.');
        return;
      }
      if (!dataValidadeSenhaRes.trim()) {
        setErroRes('A Data de Validade da Senha é obrigatória para concluir.');
        return;
      }
    }

    // Quando CONFIRMADA (CONCLUIDO), a data da próxima autorização usa a data definida pelo usuário no preview ou calcula o alinhamento
    let proximaDataAlinhada = proximaAutorizacaoRes || autorizacaoParaResultado.proximaAutorizacao;
    if (novoStatusRes === 'CONCLUIDO' && !proximaAutorizacaoRes) {
      const pacEncontrado = listaPacientes.find(
        (p) => p.id === autorizacaoParaResultado.pacienteId || p.nome.toLowerCase() === autorizacaoParaResultado.pacienteNome.toLowerCase()
      );
      const diaIndice = pacEncontrado?.diasSemanaHabituais && pacEncontrado.diasSemanaHabituais.length > 0
        ? pacEncontrado.diasSemanaHabituais
        : parseDiaSemanaNomeParaIndice(pacEncontrado?.diaDaSemana);
      const alinhamento = calcularAlinhamentoProximaAutorizacao({
        diaSemanaHabitual: diaIndice,
        dataInicioCicloStr: dataAutRes || new Date().toISOString().split('T')[0],
        sessoesPorSemana: autorizacaoParaResultado.sessoesPorSemana || 1,
        quantidadeTotalSessoes: autorizacaoParaResultado.quantidadeSolicitada || 4,
      });
      proximaDataAlinhada = alinhamento.dataProximaAutorizacaoCalculada;
    }

    const statusAnterior = autorizacaoParaResultado.status;
    const historicoAtualizado: HistoricoStatusAutorizacao[] = [
      ...autorizacaoParaResultado.historico,
      {
        id: `hist-${Date.now()}`,
        statusAnterior,
        novoStatus: novoStatusRes,
        usuarioNome: usuarioAtual.nome,
        dataHora: new Date().toLocaleString('pt-BR'),
        justificativa: justificativaRes || `Status alterado de ${statusAnterior} para ${novoStatusRes}.`,
      },
    ];

    const tokenResLimpo = tokenRes.trim() || undefined;
    const tokenJustResLimpa = tokenStatusOpcaoRes === 'NV' ? tokenJustificativaRes.trim() || undefined : undefined;
    const tinhaTokenAntes = Boolean(autorizacaoParaResultado.token || autorizacaoParaResultado.tokenStatus);
    const tokenStatusResFinal: StatusTokenPaciente | undefined =
      tokenStatusOpcaoRes === 'NV'
        ? tokenJustResLimpa
          ? 'NVJ'
          : 'NVNJ'
        : tokenResLimpo || tinhaTokenAntes
        ? 'V'
        : undefined;

    let autAtualizadaRes: AutorizacaoV2 | undefined;
    const atualizadas = autorizacoes.map((a) => {
      if (a.id === autorizacaoParaResultado.id) {
        autAtualizadaRes = {
          ...a,
          status: novoStatusRes,
          numeroAutorizacao: numAutorizacaoRes.trim() || a.numeroAutorizacao,
          dataAutorizacao: novoStatusRes === 'CONCLUIDO' ? dataAutRes : a.dataAutorizacao,
          proximaAutorizacao: novoStatusRes === 'CONCLUIDO' ? proximaDataAlinhada : a.proximaAutorizacao,
          senha: novoStatusRes === 'CONCLUIDO' ? senhaRes.trim() : a.senha,
          dataValidadeSenha: novoStatusRes === 'CONCLUIDO' ? dataValidadeSenhaRes : a.dataValidadeSenha,
          token: tokenResLimpo,
          tokenStatus: tokenStatusResFinal,
          tokenJustificativa: tokenJustResLimpa,
          responsavel: usuarioAtual.nome,
          ultimaAtualizacao: new Date().toISOString(),
          diasEmAnalise: novoStatusRes === 'EM_ANALISE' ? a.diasEmAnalise : 0,
          historico: historicoAtualizado,
          observacoes: justificativaRes ? `${a.observacoes} | ${justificativaRes}` : a.observacoes,
        };
        return autAtualizadaRes;
      }
      return a;
    });

    // Sincroniza a data no perfil do paciente sem afetar a individualidade de cada autorização/procedimento
    if (novoStatusRes === 'CONCLUIDO') {
      const pacEncontrado = listaPacientes.find(
        (p) => p.id === autorizacaoParaResultado.pacienteId || p.nome.toLowerCase().trim() === autorizacaoParaResultado.pacienteNome.toLowerCase().trim()
      );
      if (pacEncontrado) {
        const normProcAut = (autorizacaoParaResultado.procedimento || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '').trim();
        const todosPacientes = PacientesService.obterPacientes();
        const pacientesAtualizados = todosPacientes.map((p) => {
          const mesmoPac = p.id === pacEncontrado.id || p.nome.toLowerCase().trim() === pacEncontrado.nome.toLowerCase().trim();
          const normProcP = (p.procedimentoPrincipal || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '').trim();
          const mesmoProc = !normProcP || !normProcAut || normProcP.includes(normProcAut) || normProcAut.includes(normProcP);
          if (mesmoPac && mesmoProc) {
            return {
              ...p,
              proximaAutorizacaoData: proximaDataAlinhada,
              ultimaAutorizacaoData: dataAutRes,
              dataUltimaAtualizacao: new Date().toISOString(),
              atualizadoPor: usuarioAtual.nome,
            };
          }
          return p;
        });
        PacientesService.persistirPacientes(pacientesAtualizados);
      }
    }

    setAutorizacoes(atualizadas);
    salvarAutorizacoesStorage(atualizadas, autAtualizadaRes);
    sincronizarTokenComGuias(
      autorizacaoParaResultado.id,
      tokenResLimpo,
      tokenStatusResFinal,
      tokenJustResLimpa
    );

    const acaoAudit =
      novoStatusRes === 'CONCLUIDO'
        ? 'AUTHORIZATION_COMPLETED'
        : novoStatusRes === 'RECUSADO'
        ? 'AUTHORIZATION_REFUSED'
        : 'AUTHORIZATION_STATUS_CHANGED';

    registrarAuditoriaAutorizacao(
      acaoAudit,
      `Autorização ${autorizacaoParaResultado.numeroAutorizacao} atualizada para ${novoStatusRes}.`,
      usuarioAtual.nome,
      autorizacaoParaResultado.id
    );

    setSucessoMsg(`Resultado registrado com sucesso como ${novoStatusRes}!`);
    setAutorizacaoParaResultado(null);
    setJustificativaRes('');
    setNumAutorizacaoRes('');
    setErroRes('');
  };

  const handleDeletarSelecionadas = () => {
    if (idsSelecionados.length === 0) return;
    const atualizadas = autorizacoes.filter(a => !idsSelecionados.includes(a.id));
    setAutorizacoes(atualizadas);
    salvarAutorizacoesStorage(atualizadas);
    setIdsSelecionados([]);
    setSucessoMsg(`${idsSelecionados.length} autorização(ões) deletada(s) com sucesso.`);
  };

  const handleDeletarUnica = (id: string, numero: string) => {
    const atualizadas = autorizacoes.filter(a => a.id !== id);
    setAutorizacoes(atualizadas);
    salvarAutorizacoesStorage(atualizadas);
    setSucessoMsg(`Autorização ${numero} deletada com sucesso.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold font-['Quicksand'] text-slate-900 dark:text-white">
              Centro de Controle & Rastreamento de Autorizações
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              V2 · Operação Externa com Registro de Resultado
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Acompanhe o andamento das autorizações realizadas nos portais das operadoras, controle prazos e registre conclusões ou recusas.
          </p>

          {/* Seletor de Seção / Módulo: ABA vs CONVENCIONAIS */}
          {(() => {
            const qtdConvencional = autorizacoes.filter(
              (a) => a.classificacao === 'CONVENCIONAL' || (a.procedimento || '').toLowerCase().includes('sessão de')
            ).length;
            const qtdAba = autorizacoes.length - qtdConvencional;

            return (
              <div className="flex items-center gap-1.5 p-1 mt-2 bg-slate-100 dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-700 w-fit">
                <button
                  type="button"
                  onClick={() => setSecaoAtiva('TODAS')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    secaoAtiva === 'TODAS'
                      ? 'bg-[#002172] text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Todas ({autorizacoes.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSecaoAtiva('ABA')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    secaoAtiva === 'ABA'
                      ? 'bg-emerald-700 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>🎯 Autorizações ABA</span>
                  <span className="px-1.5 py-0.2 text-[10px] bg-emerald-800/80 text-white rounded-full">
                    {qtdAba}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSecaoAtiva('CONVENCIONAL')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    secaoAtiva === 'CONVENCIONAL'
                      ? 'bg-purple-700 text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>🏥 Autorizações Convencionais</span>
                  <span className="px-1.5 py-0.2 text-[10px] bg-purple-900/80 text-white rounded-full">
                    {qtdConvencional}
                  </span>
                </button>
              </div>
            );
          })()}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={onOpenCalculator}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200 text-xs font-bold transition-colors"
          >
            <Calculator className="w-4 h-4 text-emerald-600" />
            <span>Calculadora de Período & Vencimento</span>
          </button>

          <button
            onClick={() => {
              limparEstadoScanPdf();
              setIsNovoModalAberto(true);
              setTimeout(() => pdfInputRef.current?.click(), 120);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Importar Guia (PDF)</span>
          </button>

          <button
            onClick={() => {
              limparEstadoScanPdf();
              setIsNovoModalAberto(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#002172] hover:bg-[#001752] text-white text-xs font-bold transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#91CA0C]" />
            <span>+ Nova Autorização p/ Acompanhar</span>
          </button>

          {idsSelecionados.length > 0 && (
            <button
              onClick={handleDeletarSelecionadas}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors shadow-xs animate-in fade-in"
            >
              <X className="w-4 h-4" />
              <span>Deletar Selecionadas ({idsSelecionados.length})</span>
            </button>
          )}
        </div>
      </div>

      {sucessoMsg && (
        <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center justify-between text-xs text-emerald-900">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <span className="font-bold">{sucessoMsg}</span>
          </div>
          <button onClick={() => setSucessoMsg(null)} className="font-bold text-emerald-700 hover:text-emerald-900">✕</button>
        </div>
      )}

      {/* NOTIFICAÇÃO NO TOPO DA PÁGINA: Autorizações com Token NVNJ (Não Validado / Não Justificado) */}
      {autorizacoesComTokenNvnj.length > 0 && (
        <div className="p-4 rounded-2xl bg-rose-950 text-rose-100 border-2 border-rose-600 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-rose-800 text-amber-300 shrink-0 shadow-xs border border-rose-600">
              <AlertTriangle className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-xs font-black text-rose-200 uppercase tracking-wide">
                  🚨 ALERTA DE TOKEN: {autorizacoesComTokenNvnj.length} AUTORIZAÇÃO(ÕES) COM TOKEN NVNJ (NÃO VALIDADO / NÃO JUSTIFICADO)
                </h4>
                <span className="px-2.5 py-0.5 rounded-full bg-rose-700 text-white text-[10px] font-extrabold shadow-2xs">
                  Recomendado Notificar Responsável
                </span>
              </div>
              <p className="text-xs text-rose-200/90 font-medium mt-0.5">
                Existe(m) autorização(ões) com Token marcado como Não Validado e sem Justificativa registrada (NVNJ em tom vinho).
                <strong> Recomenda-se registrar a justificativa ou validar o TOKEN.</strong>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* DASHBOARD RESUMO SUPERIOR */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div
          style={{ '--stagger-idx': 0 } as React.CSSProperties}
          className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-1 mefisa-card-cute mefisa-frame-sheen"
        >
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">🟢 Concluídas</span>
          <div className="text-2xl font-bold font-['Quicksand'] text-emerald-700 dark:text-emerald-400">{totalConcluido}</div>
          <p className="text-[10px] text-slate-500">Autorizadas com sucesso</p>
        </div>

        <div
          style={{ '--stagger-idx': 1 } as React.CSSProperties}
          className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-1 mefisa-card-cute mefisa-frame-sheen"
        >
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">🟡 Em Análise</span>
          <div className="text-2xl font-bold font-['Quicksand'] text-amber-600 dark:text-amber-400">{totalEmAnalise}</div>
          <p className="text-[10px] text-slate-500">Aguardando portal externo</p>
        </div>

        <div
          style={{ '--stagger-idx': 2 } as React.CSSProperties}
          className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-1 mefisa-card-cute mefisa-frame-sheen"
        >
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">🔴 Atrasadas (&gt; 7 dias)</span>
          <div className="text-2xl font-bold font-['Quicksand'] text-red-600 dark:text-red-400">{totalAtrasado}</div>
          <p className="text-[10px] text-slate-500">Exigem atenção da chefia</p>
        </div>

        <div
          style={{ '--stagger-idx': 3 } as React.CSSProperties}
          className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-1 mefisa-card-cute mefisa-frame-sheen"
        >
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wide">🔴 Recusadas</span>
          <div className="text-2xl font-bold font-['Quicksand'] text-slate-700 dark:text-slate-300">{totalRecusado}</div>
          <p className="text-[10px] text-slate-500">Com justificativa registrada</p>
        </div>
      </div>

      {/* BARRA DE FILTROS E PESQUISA RÁPIDA (INDIVIDUAIS POR USUÁRIO) */}
      <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2 w-full md:w-auto flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Pesquisar por paciente, carteirinha, TOKEN, procedimento, prestador, nº guia..."
                value={pesquisa}
                onChange={(e) => setPesquisa(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white focus:outline-[#002172]"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => ApenasMinhas(!apenasMinhas)}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${
                apenasMinhas
                  ? 'bg-[#002172] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>Minhas Autorizações</span>
            </button>
          </div>
        </div>

        {/* Filtros Combináveis Avançados */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Status</label>
            <select
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white font-medium"
            >
              <option value="TODOS">Todos os Status</option>
              <option value="CONCLUIDO">🟢 Concluído</option>
              <option value="DIGITADA">🔵 Digitada</option>
              <option value="EM_ANALISE">🟡 Em Análise</option>
              <option value="RECUSADO">🔴 Recusado</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Tempo em Análise</label>
            <select
              value={filtroTempo}
              onChange={(e) => setFiltroTempo(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white font-medium"
            >
              <option value="TODOS">Qualquer tempo</option>
              <option value="MENOS_7">Menos de 7 dias</option>
              <option value="MAIOR_OU_IGUAL_7">7 dias ou mais</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Alertas</label>
            <select
              value={filtroAlerta}
              onChange={(e) => setFiltroAlerta(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white font-medium"
            >
              <option value="TODOS">Todos</option>
              <option value="COM_ALERTA">🔴 Com Alerta (&gt; 7 dias)</option>
              <option value="SEM_ALERTA">Sem Alerta</option>
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Responsável</label>
            <select
              value={filtroResponsavel}
              onChange={(e) => setFiltroResponsavel(e.target.value)}
              className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white font-medium"
            >
              <option value="TODOS">Todos os Responsáveis</option>
              {responsaveisUnicos.map((resp) => (
                <option key={resp} value={resp}>
                  {resp}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Data Início</label>
            <input
              type="date"
              value={filtroDataInicio}
              onChange={(e) => setFiltroDataInicio(e.target.value)}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white text-xs font-medium"
            />
          </div>

          <div>
            <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Data Fim</label>
            <input
              type="date"
              value={filtroDataFim}
              onChange={(e) => setFiltroDataFim(e.target.value)}
              className="w-full px-2 py-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-white text-xs font-medium"
            />
          </div>

          <div className="flex items-end">
            <button
              onClick={limparTodosFiltros}
              className="w-full px-3 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg font-bold text-xs transition-colors cursor-pointer"
            >
              Limpar Filtros
            </button>
          </div>
        </div>
      </div>

      {/* TABELA OPERACIONAL DE AUTORIZAÇÕES */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xs overflow-hidden">
        <TopScrollTableWrapper>
          <table className="w-full text-left text-xs text-slate-700 dark:text-slate-300">
            <thead className="bg-slate-100 dark:bg-slate-800 text-[11px] font-bold uppercase text-slate-600 dark:text-slate-300 tracking-wider">
              <tr>
                <th className="p-3 w-10 align-top">
                  <input
                    type="checkbox"
                    className="rounded border-slate-300 text-[#002172] focus:ring-[#002172] cursor-pointer mt-1"
                    checked={autorizacoesFiltradas.length > 0 && idsSelecionados.length === autorizacoesFiltradas.length}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setIdsSelecionados(autorizacoesFiltradas.map(a => a.id));
                      } else {
                        setIdsSelecionados([]);
                      }
                    }}
                  />
                </th>
                <th className="p-3">
                  <div>Paciente / Carteirinha</div>
                  <input
                    type="text"
                    placeholder="Filtrar pac/cart..."
                    value={filtrosColunas.paciente}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, paciente: e.target.value })}
                    className="mt-1 w-full px-2 py-1 text-[11px] font-normal lowercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  />
                </th>
                <th className="p-3 text-center min-w-[125px]">
                  <div>TOKEN</div>
                  <input
                    type="text"
                    placeholder="Filtrar token..."
                    value={filtrosColunas.token || ''}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, token: e.target.value })}
                    className="mt-1 w-full px-1.5 py-1 text-[11px] font-normal text-center bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  />
                </th>
                <th className="p-3">
                  <div>Procedimento / Operadora</div>
                  <input
                    type="text"
                    placeholder="Filtrar proc/conv..."
                    value={filtrosColunas.procedimento}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, procedimento: e.target.value })}
                    className="mt-1 w-full px-2 py-1 text-[11px] font-normal lowercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  />
                </th>
                <th className="p-3">
                  <div>Prestador</div>
                  <input
                    type="text"
                    placeholder="Filtrar prestador..."
                    value={filtrosColunas.prestador}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, prestador: e.target.value })}
                    className="mt-1 w-full px-2 py-1 text-[11px] font-normal lowercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  />
                </th>
                <th className="p-3">
                  <div>Solicitação</div>
                  <input
                    type="text"
                    placeholder="Data..."
                    value={filtrosColunas.solicitacao}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, solicitacao: e.target.value })}
                    className="mt-1 w-full px-2 py-1 text-[11px] font-normal normal-case bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  />
                </th>
                <th className="p-3">
                  <div>Qtde</div>
                  <input
                    type="text"
                    placeholder="Qtd..."
                    value={filtrosColunas.quantidade}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, quantidade: e.target.value })}
                    className="mt-1 w-full px-1 py-1 text-[11px] font-normal normal-case bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  />
                </th>
                <th className="p-3">
                  <div>Status & Tempo</div>
                  <select
                    value={filtrosColunas.status}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, status: e.target.value })}
                    className="mt-1 w-full px-1 py-1 text-[11px] font-normal normal-case bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  >
                    <option value="">Todos</option>
                    <option value="CONCLUIDO">Concluído</option>
                    <option value="EM_ANALISE">Em Análise</option>
                    <option value="RECUSADO">Recusado</option>
                    <option value="DIGITADA">Digitada</option>
                  </select>
                </th>
                <th className="p-3">
                  <div>Responsável</div>
                  <input
                    type="text"
                    placeholder="Filtrar resp..."
                    value={filtrosColunas.responsavel}
                    onChange={(e) => setFiltrosColunas({ ...filtrosColunas, responsavel: e.target.value })}
                    className="mt-1 w-full px-2 py-1 text-[11px] font-normal lowercase bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-slate-900 dark:text-white focus:outline-blue-600"
                  />
                </th>
                <th className="p-3 text-right">
                  <div>Ações</div>
                  <div className="mt-1 flex justify-end items-center h-6">
                    {temFiltroColunaAtivo && (
                      <button
                        onClick={limparFiltrosColunas}
                        title="Limpar filtros"
                        className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 hover:bg-red-200 text-[10px] font-bold transition-colors cursor-pointer"
                      >
                        Limpar
                      </button>
                    )}
                  </div>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
              {autorizacoesFiltradas.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-10 text-center text-slate-500 dark:text-slate-400">
                    {autorizacoes.length > 0 && temAlgumFiltroAtivo ? (
                      <div className="space-y-3 max-w-md mx-auto">
                        <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                          Existem {autorizacoes.length} autorização(ões) cadastrada(s), mas nenhuma corresponde aos filtros ativos.
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Verifique a seção selecionada ({secaoAtiva}), filtros de status, período ou &quot;Minhas Autorizações&quot;.
                        </p>
                        <button
                          type="button"
                          onClick={limparTodosFiltros}
                          className="px-4 py-2 rounded-xl bg-[#002172] hover:bg-[#001752] text-white text-xs font-bold transition-colors cursor-pointer shadow-xs"
                        >
                          Exibir Todas as Autorizações ({autorizacoes.length})
                        </button>
                      </div>
                    ) : (
                      'Nenhuma autorização encontrada com os filtros selecionados.'
                    )}
                  </td>
                </tr>
              ) : (
                autorizacoesFiltradas.map((aut) => {
                  const diasCalc = aut.status === 'EM_ANALISE' ? calcularDiasCorridos(aut.dataSolicitacao) : aut.diasEmAnalise;
                  const emAtraso = aut.status === 'EM_ANALISE' && diasCalc > 7;
                  const temObs = hasObservacaoValida(aut.observacoes);

                  return (
                    <tr
                      key={aut.id}
                      title={temObs ? `📝 OBSERVAÇÃO DA AUTORIZAÇÃO:\n"${aut.observacoes?.trim()}"` : undefined}
                      className={`transition-all duration-150 group ${
                        temObs
                          ? 'bg-amber-50/90 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/60 border-l-4 border-l-amber-500 font-medium'
                          : CLASS_TABELA_LISTRADA_ROW
                      }`}
                    >
                      <td className="p-3 w-10">
                        <input
                          type="checkbox"
                          className="rounded border-slate-300 text-[#002172] focus:ring-[#002172] cursor-pointer"
                          checked={idsSelecionados.includes(aut.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setIdsSelecionados([...idsSelecionados, aut.id]);
                            } else {
                              setIdsSelecionados(idsSelecionados.filter(id => id !== aut.id));
                            }
                          }}
                        />
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-900 dark:text-white">{aut.pacienteNome}</div>
                        <div className="text-[11px] text-slate-400 font-mono">Cart: {aut.carteirinha}</div>

                        {temObs && (
                          <div
                            className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold bg-amber-200/90 text-amber-950 dark:bg-amber-900/80 dark:text-amber-100 border border-amber-300 dark:border-amber-700 shadow-2xs group-hover:scale-[1.02] transition-transform max-w-full"
                            title={`📝 Observação da Autorização:\n"${aut.observacoes?.trim()}"`}
                          >
                            <MessageSquare className="w-3.5 h-3.5 text-amber-800 dark:text-amber-300 shrink-0" />
                            <span className="truncate max-w-[240px]">Obs: {aut.observacoes?.trim()}</span>
                          </div>
                        )}
                      </td>

                      {/* TOKEN */}
                      <td className="p-3 text-center">
                        {(() => {
                          const temRegistro = Boolean(aut.token || aut.tokenStatus);
                          const statusToken = aut.tokenStatus || (aut.tokenJustificativa ? 'NVJ' : 'V');
                          const isV = statusToken === 'V';
                          const isNvj = statusToken === 'NVJ';

                          if (!temRegistro) {
                            return (
                              <button
                                type="button"
                                onClick={() => handleAbrirModalToken(aut)}
                                className="px-2.5 py-1 rounded-lg text-[10.5px] font-bold bg-slate-100 hover:bg-blue-50 dark:bg-slate-800 dark:hover:bg-blue-950/60 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 transition-colors cursor-pointer"
                                title="Clique para registrar o código e validação do TOKEN"
                              >
                                + Registrar TOKEN
                              </button>
                            );
                          }

                          return (
                            <div className="flex flex-col items-center justify-center gap-1">
                              <span className="font-mono text-[10.5px] font-bold text-slate-700 dark:text-slate-300">
                                {aut.token || '—'}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleAbrirModalToken(aut)}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-black tracking-tight border transition-transform hover:scale-105 cursor-pointer shadow-2xs ${
                                  isV
                                    ? 'bg-emerald-600 text-white border-emerald-700'
                                    : isNvj
                                    ? 'bg-red-600 text-white border-red-700'
                                    : 'bg-rose-950 text-rose-200 border-rose-700 ring-1 ring-rose-500 font-black'
                                }`}
                                title={
                                  isV
                                    ? 'Token Validado (V) - Clique para alterar'
                                    : isNvj
                                    ? `Token Não Validado Justificado (NVJ)\nJustificativa: "${aut.tokenJustificativa || 'Informada'}"`
                                    : '🚨 ALERTA: Token Não Validado e Sem Justificativa (NVNJ) - Clique para alterar ou justificar'
                                }
                              >
                                {isV ? '✓ V' : isNvj ? '✕ NVJ' : '⚠️ NVNJ'}
                              </button>
                            </div>
                          );
                        })()}
                      </td>

                      <td className="p-3">
                        <span className={`inline-block px-2.5 py-1 rounded-lg text-xs font-bold border shadow-2xs ${obterBadgeColorProcedimento(aut.procedimento)}`}>
                          {aut.procedimento}
                        </span>
                        <div className="text-[11px] text-slate-500 mt-1">{aut.operadora}</div>
                      </td>

                      <td className="p-3">
                        <div className="font-medium text-slate-800 dark:text-slate-200">{aut.prestador}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{aut.crm}</div>
                      </td>

                      <td className="p-3 font-mono text-[11px]">
                        {formatarDataBr(aut.dataSolicitacao, showMonthInitials)}
                        <div className="text-[10px] text-slate-400">Próx: {formatarDataBr(aut.proximaAutorizacao, showMonthInitials)}</div>
                      </td>

                      <td className="p-3 font-mono font-bold text-center">
                        {aut.quantidadeSolicitada} sessões
                      </td>

                      <td className="p-3">
                        <div className="flex flex-col gap-1">
                          {aut.status === 'CONCLUIDO' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 w-fit">
                              🟢 Concluído
                            </span>
                          )}
                          {aut.status === 'DIGITADA' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 w-fit">
                              🔵 Digitada
                            </span>
                          )}
                          {aut.status === 'RECUSADO' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300 w-fit">
                              🔴 Recusado
                            </span>
                          )}
                          {aut.status === 'EM_ANALISE' && (
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 w-fit">
                              🟡 Em Análise ({diasCalc} dias)
                            </span>
                          )}

                          {emAtraso && (
                            <span className="text-[10px] font-bold text-red-600 dark:text-red-400 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              <span>Atrasado &gt; 7 dias</span>
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3">
                        <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">{aut.responsavel || 'Não atribuído'}</div>
                        <div className="text-[10px] text-slate-400">
                          Última alt: {(() => {
                            const d = aut.ultimaAtualizacao ? new Date(aut.ultimaAtualizacao) : null;
                            return d && !isNaN(d.getTime())
                              ? d.toLocaleDateString('pt-BR')
                              : formatarDataBr(aut.dataSolicitacao, showMonthInitials) || '—';
                          })()}
                        </div>
                      </td>

                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => handleAbrirResultado(aut)}
                            title="Registrar Resultado da Operadora"
                            className="px-2.5 py-1.5 rounded-lg bg-[#002172] hover:bg-[#001752] text-white text-[11px] font-bold transition-colors shadow-xs"
                          >
                            Registrar Resultado
                          </button>

                          <button
                            onClick={() => setAutorizacaoDetalhe(aut)}
                            title="Ver Detalhes e Histórico"
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>

                          <button
                            onClick={() => handleDeletarUnica(aut.id, aut.numeroAutorizacao || 'AUT')}
                            title="Deletar Autorização"
                            className="p-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 dark:bg-red-950/70 dark:text-red-300 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </TopScrollTableWrapper>
      </div>

      {/* MODAL: REGISTRAR RESULTADO */}
      {autorizacaoParaResultado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="bg-[#002172] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-base font-['Quicksand']">Registrar Resultado da Operadora</h3>
                <p className="text-xs text-blue-100">
                  {autorizacaoParaResultado.pacienteNome} · {autorizacaoParaResultado.procedimento}
                </p>
              </div>
              <button onClick={() => setAutorizacaoParaResultado(null)} className="text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSalvarResultado} className="p-6 space-y-4">
              {erroRes && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-700 rounded-xl text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{erroRes}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Novo Status da Autorização Externa *
                </label>
                <select
                  value={novoStatusRes}
                  onChange={(e) => setNovoStatusRes(e.target.value as StatusAutorizacao)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-slate-800 dark:text-white"
                >
                  <option value="CONCLUIDO">🟢 CONCLUÍDO (Autorizado)</option>
                  <option value="EM_ANALISE">🟡 EM ANÁLISE (Aguardando)</option>
                  <option value="RECUSADO">🔴 RECUSADO (Negado pela operadora)</option>
                </select>
              </div>

              {novoStatusRes === 'CONCLUIDO' && (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        N° da Guia / Autorização *
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: OP-9882104"
                        value={numAutorizacaoRes}
                        onChange={(e) => setNumAutorizacaoRes(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-white"
                        required={novoStatusRes === 'CONCLUIDO'}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Data da Autorização *
                      </label>
                      <input
                        type="date"
                        value={dataAutRes}
                        onChange={(e) => setDataAutRes(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-white"
                        required={novoStatusRes === 'CONCLUIDO'}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Senha da Autorização *
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: SENHA-9988"
                        value={senhaRes}
                        onChange={(e) => setSenhaRes(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-white"
                        required={novoStatusRes === 'CONCLUIDO'}
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Data de Validade da Senha *
                      </label>
                      <input
                        type="date"
                        value={dataValidadeSenhaRes}
                        onChange={(e) => setDataValidadeSenhaRes(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-white"
                        required={novoStatusRes === 'CONCLUIDO'}
                      />
                    </div>
                  </div>

                  <div className="p-3 bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-xl space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                        <span>Data da Próxima Autorização (Início do Próximo Ciclo)</span>
                      </label>
                      <span className="text-[10px] bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 px-2 py-0.5 rounded-full font-semibold">
                        Preview Editável
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                      <input
                        type="date"
                        value={proximaAutorizacaoRes}
                        onChange={(e) => {
                          setProximaAutorizacaoRes(e.target.value);
                          setFoiEditadoProximaAutRes(true);
                        }}
                        className="w-full px-3 py-1.5 text-xs bg-white dark:bg-slate-800 border border-blue-300 dark:border-blue-700 rounded-lg font-mono text-slate-800 dark:text-white focus:ring-2 focus:ring-blue-500"
                      />
                      <div className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1">
                        <span>Data formatada:</span>
                        <strong className="text-blue-900 dark:text-blue-300 font-bold">
                          {proximaAutorizacaoRes ? formatarDataComDiaSemanaBr(proximaAutorizacaoRes) : 'A definir'}
                        </strong>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-blue-200/60 dark:border-blue-800/60 text-[11px] space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-blue-950 dark:text-blue-200 font-medium">
                        <span className="font-bold text-blue-900 dark:text-blue-300">📅 Dia(s) de atendimento deste procedimento:</span>
                        <span className="bg-blue-100 dark:bg-blue-900/90 px-2 py-0.5 rounded font-bold text-blue-950 dark:text-blue-100">
                          {diasAtendimentoProcedimentoRes}
                        </span>
                      </div>
                      {dataUltimaSessaoCalculadaRes && (
                        <div className="flex flex-wrap items-center gap-1.5 text-blue-950 dark:text-blue-200 font-medium">
                          <span className="font-bold text-blue-900 dark:text-blue-300">🏁 Última sessão calculada pelo sistema:</span>
                          <span className="bg-blue-100 dark:bg-blue-900/80 px-2 py-0.5 rounded font-bold font-mono text-blue-950 dark:text-blue-100">
                            {formatarDataComDiaSemanaBr(dataUltimaSessaoCalculadaRes)}
                          </span>
                        </div>
                      )}
                      <p className="text-[10.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        💡 <strong>Lembrete:</strong> Data prevista para a próxima solicitação. Você pode alterá-la livremente agora ou editar posteriormente na etapa de <strong>Faturamento</strong>.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* TOKEN & Validação */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Código do TOKEN
                  </label>
                  <input
                    type="text"
                    placeholder="Ex: TKN-9821-X"
                    value={tokenRes}
                    onChange={(e) => setTokenRes(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                    <span>Validação do TOKEN</span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-black text-white ${
                      tokenStatusOpcaoRes === 'V'
                        ? 'bg-emerald-600'
                        : tokenJustificativaRes.trim()
                        ? 'bg-red-600'
                        : 'bg-rose-950 text-rose-200 border border-rose-800 font-black'
                    }`}>
                      {tokenStatusOpcaoRes === 'V'
                        ? 'V (VALIDADO)'
                        : tokenJustificativaRes.trim()
                        ? 'NVJ'
                        : 'NVNJ'}
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setTokenStatusOpcaoRes('V')}
                      className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        tokenStatusOpcaoRes === 'V'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      ✓ Validado (V)
                    </button>
                    <button
                      type="button"
                      onClick={() => setTokenStatusOpcaoRes('NV')}
                      className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        tokenStatusOpcaoRes === 'NV'
                          ? 'bg-red-600 text-white border-red-600 shadow-2xs'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      ✕ Não Validado (NV)
                    </button>
                  </div>
                </div>

                {tokenStatusOpcaoRes === 'NV' && (
                  <div className="sm:col-span-2 space-y-1 animate-in fade-in">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Justificativa da Não Validação (Preenchido = NVJ | Vazio = NVNJ):
                    </label>
                    <input
                      type="text"
                      placeholder="Informe a justificativa..."
                      value={tokenJustificativaRes}
                      onChange={(e) => setTokenJustificativaRes(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-xl text-slate-900 dark:text-white"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  {novoStatusRes === 'RECUSADO' ? 'Motivo/Justificativa da Recusa *' : 'Observações / Justificativa'}
                </label>
                <textarea
                  rows={3}
                  placeholder={novoStatusRes === 'RECUSADO' ? 'Informe o motivo exato informado pela operadora...' : 'Anotações sobre a conclusão ou andamento...'}
                  value={justificativaRes}
                  onChange={(e) => setJustificativaRes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white"
                  required={novoStatusRes === 'RECUSADO'}
                />
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAutorizacaoParaResultado(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-xs font-bold bg-[#002172] hover:bg-[#001752] text-white rounded-xl shadow-xs"
                >
                  Salvar e Registrar na Auditoria
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DETALHES E HISTÓRICO */}
      {autorizacaoDetalhe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 overflow-hidden max-h-[90vh] flex flex-col">
            <div className="bg-[#002172] text-white px-6 py-4 flex items-center justify-between shrink-0">
              <div>
                <h3 className="font-bold text-base font-['Quicksand']">Detalhes & Histórico da Autorização</h3>
                <p className="text-xs text-blue-100 font-mono">Solicitação: {autorizacaoDetalhe.numeroAutorizacao}</p>
              </div>
              <button onClick={() => setAutorizacaoDetalhe(null)} className="text-white/80 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 overflow-y-auto flex-1 text-xs">
              {/* Resumo */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl">
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Paciente</span>
                  <strong className="text-slate-900 dark:text-white">{autorizacaoDetalhe.pacienteNome}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Carteirinha</span>
                  <strong className="font-mono">{autorizacaoDetalhe.carteirinha}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Operadora</span>
                  <strong>{autorizacaoDetalhe.operadora}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Procedimento</span>
                  <strong className="text-[#002172] dark:text-blue-400">{autorizacaoDetalhe.procedimento}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Prestador</span>
                  <strong>{autorizacaoDetalhe.prestador}</strong>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px] uppercase font-bold">Quantidade</span>
                  <strong className="font-mono">{autorizacaoDetalhe.quantidadeSolicitada} sessões</strong>
                </div>
                <div className="col-span-2 sm:col-span-3 pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase font-bold">TOKEN & Validação</span>
                    <div className="flex items-center gap-2 mt-0.5">
                      <strong className="font-mono text-slate-900 dark:text-white">
                        {autorizacaoDetalhe.token || 'Não registrado'}
                      </strong>
                      {(autorizacaoDetalhe.token || autorizacaoDetalhe.tokenStatus) && (() => {
                        const statusToken = autorizacaoDetalhe.tokenStatus || (autorizacaoDetalhe.tokenJustificativa ? 'NVJ' : 'V');
                        const isV = statusToken === 'V';
                        const isNvj = statusToken === 'NVJ';
                        return (
                          <span className={`px-2 py-0.5 rounded text-[10px] font-black text-white ${
                            isV ? 'bg-emerald-600' : isNvj ? 'bg-red-600' : 'bg-rose-950 border border-rose-700'
                          }`}>
                            {statusToken}
                          </span>
                        );
                      })()}
                      {autorizacaoDetalhe.tokenJustificativa && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          ({autorizacaoDetalhe.tokenJustificativa})
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAbrirModalToken(autorizacaoDetalhe)}
                    className="px-3 py-1.5 rounded-lg bg-[#002172] hover:bg-[#001752] text-white text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    Editar TOKEN
                  </button>
                </div>
              </div>

              {/* Acompanhamento */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider">Acompanhamento Operacional</h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
                  <div>
                    <span className="text-slate-400 block text-[10px]">Data Solicitação</span>
                    <span className="font-mono font-bold">{formatarDataBr(autorizacaoDetalhe.dataSolicitacao, showMonthInitials)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Responsável Atual</span>
                    <span className="font-bold text-slate-700 dark:text-slate-300">{autorizacaoDetalhe.responsavel}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">Tempo em Análise</span>
                    <span className="font-mono font-bold text-amber-600">{autorizacaoDetalhe.diasEmAnalise} dias corridos</span>
                  </div>
                </div>
              </div>

              {/* Histórico Imutável de Status */}
              <div className="space-y-3">
                <h4 className="font-bold text-slate-800 dark:text-slate-200 uppercase text-[11px] tracking-wider flex items-center gap-1.5">
                  <History className="w-4 h-4 text-[#002172]" />
                  <span>Histórico Imutável & Linha do Tempo</span>
                </h4>
                <div className="space-y-2">
                  {(autorizacaoDetalhe.historico || []).map((h, i) => (
                    <div key={i} className="p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col gap-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          {h.novoStatus === 'CONCLUIDO' && '🟢 Concluído'}
                          {h.novoStatus === 'DIGITADA' && '🔵 Digitada'}
                          {h.novoStatus === 'RECUSADO' && '🔴 Recusado'}
                          {h.novoStatus === 'EM_ANALISE' && '🟡 Em Análise'}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">{h.dataHora}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300">
                        Responsável: <strong className="text-slate-800 dark:text-slate-200">{h.usuarioNome}</strong>
                      </div>
                      {h.justificativa && (
                        <div className="mt-1 text-[11px] text-slate-500 bg-white dark:bg-slate-900 p-2 rounded border border-slate-100 dark:border-slate-700">
                          {h.justificativa}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-4 bg-slate-50 dark:bg-slate-800 border-t border-slate-200 dark:border-slate-700 flex justify-end shrink-0">
              <button
                onClick={() => setAutorizacaoDetalhe(null)}
                className="px-5 py-2 bg-[#002172] text-white rounded-xl font-bold text-xs hover:bg-[#001752]"
              >
                Fechar Painel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CRIAR NOVA AUTORIZAÇÃO */}
      {isNovoModalAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col max-h-[92vh]">
            {/* Header */}
            <div className="bg-[#002172] text-white px-6 py-4 flex items-center justify-between shrink-0 shadow-xs">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-900/60 rounded-xl">
                  <FileCheck2 className="w-5 h-5 text-[#91CA0C]" />
                </div>
                <div>
                  <h3 className="font-bold text-base font-['Quicksand']">
                    Criar Nova Autorização para Acompanhamento
                  </h3>
                  <p className="text-xs text-blue-100/90 font-medium">
                    Registre os dados para controle da solicitação externa e faturamento
                  </p>
                </div>
              </div>
              <button
                onClick={() => {
                  limparEstadoScanPdf();
                  setIsNovoModalAberto(false);
                }}
                className="p-1.5 rounded-lg hover:bg-white/10 text-white/80 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form Body */}
            <form onSubmit={handleCriarAutorizacao} className="p-6 md:p-7 space-y-6 overflow-y-auto flex-1 text-xs">
              {/* ESCANEADOR AUTOMÁTICO DE GUIA PDF */}
              <div className="space-y-3">
                <input
                  ref={pdfInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const arquivo = e.target.files?.[0];
                    if (arquivo) handleProcessarArquivoPdf(arquivo);
                  }}
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setPdfArrastando(true);
                  }}
                  onDragLeave={() => setPdfArrastando(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setPdfArrastando(false);
                    const arquivo = e.dataTransfer.files?.[0];
                    if (arquivo) handleProcessarArquivoPdf(arquivo);
                  }}
                  onClick={() => !pdfEscaneando && pdfInputRef.current?.click()}
                  className={`p-4 rounded-xl border border-dashed transition-colors cursor-pointer flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 ${
                    pdfArrastando
                      ? 'border-[#002172] bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/40'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-[#002172] dark:hover:border-blue-500'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#002172] text-white flex items-center justify-center shrink-0">
                      {pdfEscaneando ? (
                        <Loader2 className="w-5 h-5 animate-spin text-[#91CA0C]" />
                      ) : (
                        <Upload className="w-5 h-5 text-[#91CA0C]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white text-xs truncate">
                        {pdfEscaneando
                          ? 'Lendo guia em PDF...'
                          : pdfNomeArquivo
                          ? `Guia importada: ${pdfNomeArquivo}`
                          : 'Escanear Guia da Operadora (PDF)'}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {pdfResultadoScan
                          ? `${pdfResultadoScan.extraido.camposIdentificados.length} campos preenchidos automaticamente · Informe apenas o TOKEN e as Observações abaixo.`
                          : 'Arraste o arquivo PDF aqui ou clique para preencher Guia, Senha, Validade, Carteirinha, Procedimento e Prestador automaticamente.'}
                      </p>
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-2 shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {pdfNomeArquivo && (
                      <button
                        type="button"
                        onClick={limparEstadoScanPdf}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Limpar</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={pdfEscaneando}
                      onClick={() => pdfInputRef.current?.click()}
                      className="px-3.5 py-1.5 rounded-lg bg-[#002172] hover:bg-[#001752] disabled:opacity-50 text-white font-bold text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {pdfNomeArquivo ? 'Trocar PDF' : 'Selecionar PDF'}
                    </button>
                  </div>
                </div>

                {pdfErro && (
                  <div className="p-3 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-200 flex items-center gap-2 text-xs font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 dark:text-red-400" />
                    <span>{pdfErro}</span>
                  </div>
                )}

                {pdfResultadoScan && (
                  <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-2.5 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>Leitura concluída — Status definido como Concluído</span>
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {pdfResultadoScan.extraido.numeroGuia ? `Guia ${pdfResultadoScan.extraido.numeroGuia}` : ''}
                        {pdfResultadoScan.extraido.senha ? ` · Senha ${pdfResultadoScan.extraido.senha}` : ''}
                        {pdfResultadoScan.extraido.quantidadeAutorizada ? ` · ${pdfResultadoScan.extraido.quantidadeAutorizada} sessões` : ''}
                      </span>
                    </div>

                    {pdfResultadoScan.extraido.somentePrimeiraFolhaAplicada && (
                      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-50/90 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/80 text-blue-900 dark:text-blue-200 text-[11px] font-medium">
                        <AlertCircle className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span>
                          {pdfResultadoScan.extraido.folhasGuiaDetectadas || 2} folhas de guia identificadas no arquivo PDF — apenas a 1ª folha foi escaneada.
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300">
                      <span className="flex items-center gap-1">
                        {pdfResultadoScan.pacienteEncontrado ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span>
                          Paciente:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {pdfResultadoScan.pacienteEncontrado
                              ? `${pdfResultadoScan.pacienteEncontrado.nome} (Vinculado)`
                              : `${pdfResultadoScan.extraido.pacienteNome || 'Não identificado'} (Avulso)`}
                          </strong>
                        </span>
                      </span>

                      <span className="text-slate-300 dark:text-slate-700">·</span>

                      <span className="flex items-center gap-1">
                        {pdfResultadoScan.procedimentoEncontrado ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span>
                          Procedimento:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {pdfResultadoScan.procedimentoEncontrado
                              ? `${pdfResultadoScan.procedimentoEncontrado.codigo} - ${pdfResultadoScan.procedimentoEncontrado.descricao}`
                              : pdfResultadoScan.extraido.codigoProcedimento || 'Conferir'}
                          </strong>
                        </span>
                      </span>

                      <span className="text-slate-300 dark:text-slate-700">·</span>

                      <span className="flex items-center gap-1">
                        {pdfResultadoScan.prestadorEncontrado && !prestadorAtualizacaoDraftPdf ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        )}
                        <span>
                          Prestador:{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {pdfResultadoScan.prestadorEncontrado
                              ? prestadorAtualizacaoDraftPdf
                                ? `${pdfResultadoScan.prestadorEncontrado.nome} (Registrado · Dados novos no PDF)`
                                : `${pdfResultadoScan.prestadorEncontrado.nome} (Registrado)`
                              : pdfResultadoScan.extraido.prestador?.nome
                              ? `${pdfResultadoScan.extraido.prestador.nome} (Não registrado)`
                              : 'Não identificado'}
                          </strong>
                        </span>
                      </span>
                    </div>
                  </div>
                )}

                {prestadorCadastradoMsg && (
                  <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 flex items-center gap-2 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{prestadorCadastradoMsg}</span>
                  </div>
                )}

                {prestadorAtualizadoMsg && (
                  <div className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 flex items-center gap-2 text-xs font-semibold">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{prestadorAtualizadoMsg}</span>
                  </div>
                )}

                {/* CARD DE ATUALIZAÇÃO AUTOMÁTICA QUANDO CRM/CBO/UF DO PRESTADOR VINCULADO DIVERGIREM */}
                {prestadorAtualizacaoDraftPdf && (
                  <div className="p-4 rounded-xl border border-blue-300 dark:border-blue-700 bg-blue-50/70 dark:bg-blue-950/30 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <Edit3 className="w-4 h-4 text-[#002172] dark:text-blue-400 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white text-xs">
                            Informações novas ou divergentes para {prestadorAtualizacaoDraftPdf.prestadorNome}
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            O PDF trouxe dados diferentes ou ausentes no cadastro atual. Confirme para repassar ao prestador vinculado.
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPrestadorAtualizacaoDraftPdf(null)}
                          className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold text-xs whitespace-nowrap cursor-pointer"
                        >
                          Manter atual
                        </button>
                        <button
                          type="button"
                          onClick={handleAtualizarPrestadorDoPdf}
                          className="px-3.5 py-2 rounded-xl bg-[#002172] hover:bg-[#001752] text-white font-bold text-xs flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-2xs"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#91CA0C]" />
                          <span>Atualizar Dados do Prestador</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {prestadorAtualizacaoDraftPdf.divergencias.map((div) => (
                        <div
                          key={div.campo}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-[11px] flex items-center gap-1.5"
                        >
                          <span className="font-bold text-slate-700 dark:text-slate-300">{div.label}:</span>
                          <span className="text-slate-400 line-through font-mono">
                            {div.valorAtual || 'Sem registro'}
                          </span>
                          <span className="text-slate-400">→</span>
                          <span className="font-bold font-mono text-[#002172] dark:text-blue-300">
                            {div.valorPdf}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Conselho
                        </label>
                        <select
                          value={prestadorAtualizacaoDraftPdf.orgaoClasse}
                          onChange={(e) =>
                            setPrestadorAtualizacaoDraftPdf({
                              ...prestadorAtualizacaoDraftPdf,
                              orgaoClasse: e.target.value as Prestador['orgaoClasse'],
                            })
                          }
                          className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
                        >
                          <option value="CRM">CRM</option>
                          <option value="CRP">CRP</option>
                          <option value="CRFa">CRFa</option>
                          <option value="CREFITO">CREFITO</option>
                          <option value="Outro">Outro</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Nº Conselho (CRM/CRP)
                        </label>
                        <input
                          type="text"
                          value={prestadorAtualizacaoDraftPdf.crmOuCrp}
                          onChange={(e) =>
                            setPrestadorAtualizacaoDraftPdf({
                              ...prestadorAtualizacaoDraftPdf,
                              crmOuCrp: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          UF
                        </label>
                        <input
                          type="text"
                          maxLength={2}
                          value={prestadorAtualizacaoDraftPdf.uf}
                          onChange={(e) =>
                            setPrestadorAtualizacaoDraftPdf({
                              ...prestadorAtualizacaoDraftPdf,
                              uf: e.target.value.toUpperCase(),
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono uppercase text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Código CBO
                        </label>
                        <input
                          type="text"
                          value={prestadorAtualizacaoDraftPdf.cbo}
                          onChange={(e) =>
                            setPrestadorAtualizacaoDraftPdf({
                              ...prestadorAtualizacaoDraftPdf,
                              cbo: e.target.value,
                            })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* CARD DE CADASTRO AUTOMÁTICO DO PRESTADOR NÃO REGISTRADO */}
                {prestadorDraftPdf && (
                  <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <UserPlus className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white text-xs">
                            Prestador da guia não encontrado no sistema
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            Confira os dados lidos do PDF e adicione automaticamente antes de concluir a autorização.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCadastrarPrestadorDoPdf}
                        className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-2xs"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Cadastrar Prestador Automaticamente</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
                      <div className="sm:col-span-2">
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Nome do Prestador
                        </label>
                        <input
                          type="text"
                          value={prestadorDraftPdf.nome}
                          onChange={(e) => setPrestadorDraftPdf({ ...prestadorDraftPdf, nome: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Conselho
                        </label>
                        <select
                          value={prestadorDraftPdf.orgaoClasse}
                          onChange={(e) =>
                            setPrestadorDraftPdf({
                              ...prestadorDraftPdf,
                              orgaoClasse: e.target.value as Prestador['orgaoClasse'],
                            })
                          }
                          className="w-full px-2 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-medium"
                        >
                          <option value="CRM">CRM</option>
                          <option value="CRP">CRP</option>
                          <option value="CRFa">CRFa</option>
                          <option value="CREFITO">CREFITO</option>
                          <option value="Outro">Outro</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Nº Conselho
                        </label>
                        <input
                          type="text"
                          value={prestadorDraftPdf.crmOuCrp}
                          onChange={(e) => setPrestadorDraftPdf({ ...prestadorDraftPdf, crmOuCrp: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          UF
                        </label>
                        <input
                          type="text"
                          maxLength={2}
                          value={prestadorDraftPdf.uf}
                          onChange={(e) =>
                            setPrestadorDraftPdf({ ...prestadorDraftPdf, uf: e.target.value.toUpperCase() })
                          }
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono uppercase text-slate-900 dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Código CBO
                        </label>
                        <input
                          type="text"
                          value={prestadorDraftPdf.cbo}
                          onChange={(e) => setPrestadorDraftPdf({ ...prestadorDraftPdf, cbo: e.target.value })}
                          className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg font-mono text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* SEÇÃO 1: PACIENTE, CONVÊNIO E PRESTADOR */}
              <div className="space-y-3">
                <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    1. Identificação do Paciente & Corpo Clínico
                  </span>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                    {listaPacientesFiltrados.length} {listaPacientesFiltrados.length === 1 ? 'paciente' : 'pacientes'} cadastrado(s)
                  </span>
                </div>

                {/* Seleção e Pesquisa de Paciente */}
                <div className="space-y-2">
                  <label className="block font-bold text-slate-800 dark:text-slate-200">
                    Paciente *
                  </label>

                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                      <Search className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    </div>
                    <input
                      type="text"
                      value={termoBuscaPaciente}
                      onChange={(e) => {
                        setTermoBuscaPaciente(e.target.value);
                        if (!pacienteDropdownAberto) setPacienteDropdownAberto(true);
                      }}
                      onFocus={() => setPacienteDropdownAberto(true)}
                      placeholder="Pesquise por nome completo, número de carteirinha ou prontuário..."
                      className="w-full pl-9 pr-16 py-2.5 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-white focus:ring-2 focus:ring-[#002172] focus:border-[#002172] transition-all placeholder:text-slate-400"
                    />
                    <div className="absolute inset-y-0 right-0 pr-2 flex items-center gap-1">
                      {termoBuscaPaciente && (
                        <button
                          type="button"
                          onClick={() => setTermoBuscaPaciente('')}
                          className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md cursor-pointer"
                          title="Limpar pesquisa"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPacienteDropdownAberto(!pacienteDropdownAberto)}
                        className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-md cursor-pointer"
                        title={pacienteDropdownAberto ? "Ocultar lista" : "Exibir lista"}
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${pacienteDropdownAberto ? 'rotate-180 text-blue-600' : ''}`} />
                      </button>
                    </div>
                  </div>

                  {/* Dropdown de Resultados */}
                  {pacienteDropdownAberto && (
                    <div className="border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 shadow-xl max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 animate-in fade-in duration-100 z-20 relative">
                      {listaPacientesFiltrados.length === 0 ? (
                        <div className="p-4 text-center space-y-2">
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Nenhum paciente encontrado para "<strong className="text-slate-700 dark:text-slate-200">{termoBuscaPaciente}</strong>"
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setNovoPacienteNomePersonalizado(termoBuscaPaciente.trim());
                              setNovoPacienteId(`pac-avulso-${Date.now()}`);
                              setPacienteDropdownAberto(false);
                            }}
                            className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/40 dark:hover:bg-blue-900/60 text-[#002172] dark:text-blue-300 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                          >
                            + Usar "{termoBuscaPaciente.trim()}" como paciente avulso
                          </button>
                        </div>
                      ) : (
                        listaPacientesFiltrados.map((pac, idx) => {
                          const isSelected = novoPacienteId === pac.id && !novoPacienteNomePersonalizado;
                          const cart = pac.carteirinhaAtual || pac.carteirinha;
                          const conv = pac.convenioPrincipalNome || pac.convenioNome;
                          const initials = pac.nome
                            ? pac.nome.split(' ').map((n: string) => n[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
                            : 'PA';

                          return (
                            <div
                              key={`${pac.id}-${idx}`}
                              onClick={() => handleSelecionarPaciente(pac)}
                              className={`p-3 hover:bg-blue-50/80 dark:hover:bg-blue-950/40 cursor-pointer flex items-center justify-between transition-colors ${
                                isSelected ? 'bg-blue-50/90 dark:bg-blue-900/30 font-bold border-l-4 border-[#002172] dark:border-blue-400' : ''
                              }`}
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                  isSelected ? 'bg-[#002172] text-white shadow-xs' : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                                }`}>
                                  {initials}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className={`text-xs truncate ${isSelected ? 'text-[#002172] dark:text-blue-300 font-bold' : 'text-slate-800 dark:text-white font-medium'}`}>
                                      {destacarTermosBusca(pac.nome, termoBuscaPaciente)}
                                    </span>
                                    {pac.codigoProntuario && (
                                      <span className="text-[10px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-500 rounded font-mono">
                                        {pac.codigoProntuario}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 flex-wrap">
                                    {cart && (
                                      <span className="flex items-center gap-1 font-mono text-slate-600 dark:text-slate-300">
                                        <CreditCard className="w-2.5 h-2.5 text-slate-400" />
                                        {cart}
                                      </span>
                                    )}
                                    {conv && (
                                      <span className="text-blue-700 dark:text-blue-300 font-medium">
                                        • {conv}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              {isSelected && (
                                <div className="ml-2 flex items-center justify-center w-5 h-5 rounded-full bg-[#002172] text-white shrink-0 shadow-xs">
                                  <Check className="w-3 h-3" />
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}

                  {/* Resumo do Paciente Selecionado */}
                  {(pacienteSelecionadoObj || novoPacienteNomePersonalizado) && (
                    <div className="p-3 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/80 rounded-xl flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-8 h-8 rounded-full bg-[#002172] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                          <CheckCircle2 className="w-5 h-5 text-[#91CA0C]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {novoPacienteNomePersonalizado || pacienteSelecionadoObj?.nome}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-300 flex items-center gap-2.5 truncate mt-0.5">
                            {(pacienteSelecionadoObj?.carteirinha || novaCarteirinhaAvulsa) ? (
                              <span className="font-mono">
                                Carteirinha: {pacienteSelecionadoObj?.carteirinha || novaCarteirinhaAvulsa}
                              </span>
                            ) : null}
                            {pacienteSelecionadoObj?.convenioPrincipalNome || pacienteSelecionadoObj?.convenioNome ? (
                              <span className="text-blue-700 dark:text-blue-300 font-semibold">
                                • {pacienteSelecionadoObj?.convenioPrincipalNome || pacienteSelecionadoObj?.convenioNome}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTermoBuscaPaciente('');
                          setPacienteDropdownAberto(true);
                        }}
                        className="px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[#002172] dark:text-blue-300 font-bold text-xs rounded-lg border border-slate-200 dark:border-slate-700 transition-colors shrink-0 cursor-pointer shadow-2xs"
                      >
                        Alterar
                      </button>
                    </div>
                  )}
                </div>

                {/* Grid Operadora e Procedimento */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Operadora / Convênio *
                    </label>
                    <select
                      value={novoOperadora}
                      onChange={(e) => setNovoOperadora(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-white focus:ring-2 focus:ring-[#002172]"
                    >
                      {MOCK_CONVENIOS.map((conv) => (
                        <option key={conv.id} value={conv.nome}>
                          {conv.nome}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Procedimento Selecionável com Preços e CIDs */}
                  <div className="relative">
                    <div className="flex items-center justify-between mb-1">
                      <label className="block font-bold text-slate-700 dark:text-slate-300">
                        Procedimento *
                      </label>
                      {procedimentoSelecionadoObj && (
                        <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 font-bold">
                          R$ {procedimentoSelecionadoObj.preco.toFixed(2).replace('.', ',')} / sessão
                        </span>
                      )}
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        value={pesquisaProcedimento}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPesquisaProcedimento(val);
                          setNovoProcedimento(val);
                          setProcedimentoDropdownAberto(true);
                          if (pacienteSelecionadoObj) {
                            autoPreencherDadosDoPacienteEProcedimento(pacienteSelecionadoObj, val);
                          }
                        }}
                        onFocus={() => setProcedimentoDropdownAberto(true)}
                        placeholder="Selecione ou busque código, CID ou nome..."
                        className="w-full pl-3 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-white focus:ring-2 focus:ring-[#002172] transition-all placeholder:text-slate-400"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setProcedimentoDropdownAberto(!procedimentoDropdownAberto)}
                        className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                      >
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            procedimentoDropdownAberto ? 'rotate-180 text-blue-600' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {/* Dropdown com Lista de Procedimentos */}
                    {procedimentoDropdownAberto && (
                      <>
                        <div
                          className="fixed inset-0 z-40"
                          onClick={() => setProcedimentoDropdownAberto(false)}
                        />
                        <div className="absolute z-50 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 animate-in fade-in duration-100">
                          {pacienteSelecionadoObj && procedimentosDoPacienteSelecionado.length > 0 && (
                            <div className="p-2 bg-blue-50/90 dark:bg-blue-950/80 border-b border-blue-100 dark:border-blue-900 sticky top-0 z-10 flex items-center justify-between text-[11px] font-bold text-[#002172] dark:text-blue-300">
                              <span>🎯 Procedimentos do Paciente</span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMostrarTodosProcedimentos(!mostrarTodosProcedimentos);
                                }}
                                className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline font-bold cursor-pointer"
                              >
                                {mostrarTodosProcedimentos ? 'Filtrar do paciente' : 'Ver todos'}
                              </button>
                            </div>
                          )}

                          {listaProcedimentosFiltrados.length === 0 ? (
                            <div className="p-3 text-center text-xs text-slate-400">
                              Nenhum procedimento encontrado
                            </div>
                          ) : (
                            listaProcedimentosFiltrados.map((proc, idx) => {
                              const isSelected =
                                novoProcedimento.toLowerCase() === proc.descricao.toLowerCase() ||
                                novoProcedimento === proc.codigo;
                              const isAvaliacao = proc.categoria === 'AVALIACAO_ABA';
                              const isReavaliacao = proc.categoria === 'REAVALIACAO_ABA';
                              const isConvencional = proc.categoria === 'CONVENCIONAL';
                              const isDoPaciente = procedimentosDoPacienteSelecionado.some((pNome) => {
                                const pNorm = pNome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                                const descNorm = (proc.descricao || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                                return descNorm.includes(pNorm) || pNorm.includes(descNorm);
                              });

                              return (
                                <div
                                  key={`${proc.id || proc.codigo}-${idx}`}
                                  onClick={() => handleSelecionarProcedimento(proc)}
                                  className={`p-2.5 hover:bg-blue-50/80 dark:hover:bg-blue-950/40 cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-blue-50 dark:bg-blue-900/30 border-l-4 border-[#002172] dark:border-blue-400 font-bold'
                                      : ''
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-300 rounded">
                                          {proc.codigo}
                                        </span>
                                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                                          {proc.descricao}
                                        </span>
                                        {isDoPaciente && (
                                          <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                                            ✓ Do Paciente
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 dark:text-slate-400 flex-wrap">
                                        {proc.cid && (
                                          <span className="font-mono bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800 px-1.5 py-0.2 rounded">
                                            CID: {proc.cid}
                                          </span>
                                        )}
                                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                          R$ {proc.preco.toFixed(2).replace('.', ',')}
                                        </span>
                                      </div>
                                    </div>
                                    {isSelected && (
                                      <div className="w-4 h-4 rounded-full bg-[#002172] text-white flex items-center justify-center shrink-0 mt-0.5">
                                        <Check className="w-2.5 h-2.5" />
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Seleção do Prestador / Doutor */}
                <div className="relative pt-1">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block font-bold text-slate-700 dark:text-slate-300">
                      Prestadores / Doutor *
                    </label>
                    {prestadorSelecionadoObj && (
                      <span className="text-[10px] font-mono text-blue-700 dark:text-blue-400 font-bold">
                        {prestadorSelecionadoObj.orgaoClasse} {prestadorSelecionadoObj.crmOuCrp} • {prestadorSelecionadoObj.uf}
                      </span>
                    )}
                  </div>

                  <div className="relative">
                    <input
                      type="text"
                      value={pesquisaPrestador}
                      onChange={(e) => {
                        setPesquisaPrestador(e.target.value);
                        setNovoPrestador(e.target.value);
                        setPrestadorDropdownAberto(true);
                      }}
                      onFocus={() => setPrestadorDropdownAberto(true)}
                      placeholder="Pesquise por nome, CBO, CRM/CRP ou especialidade do Prestador..."
                      className="w-full pl-3 pr-8 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl font-medium text-slate-800 dark:text-white focus:ring-2 focus:ring-[#002172] transition-all placeholder:text-slate-400"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setPrestadorDropdownAberto(!prestadorDropdownAberto)}
                      className="absolute inset-y-0 right-0 pr-2.5 flex items-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          prestadorDropdownAberto ? 'rotate-180 text-blue-600' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {prestadorDropdownAberto && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setPrestadorDropdownAberto(false)}
                      />
                      <div className="absolute z-50 left-0 right-0 mt-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 animate-in fade-in duration-100">
                        {listaPrestadoresFiltrados.length === 0 ? (
                          <div className="p-3 text-xs text-slate-400 text-center">
                            Nenhum prestador encontrado
                          </div>
                        ) : (
                          listaPrestadoresFiltrados.map((pres, idx) => {
                            const isSelected =
                              novoPrestador.toLowerCase() === pres.nome.toLowerCase() ||
                              novoPrestador === pres.id;

                            return (
                              <div
                                key={`${pres.id}-${idx}`}
                                onClick={() => handleSelecionarPrestador(pres)}
                                className={`p-2.5 hover:bg-blue-50/80 dark:hover:bg-blue-950/40 cursor-pointer transition-colors ${
                                  isSelected
                                    ? 'bg-blue-50 dark:bg-blue-900/30 border-l-4 border-[#002172] dark:border-blue-400 font-bold'
                                    : ''
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                                        {pres.nome}
                                      </span>
                                      <span className="text-[10px] font-mono px-1.5 py-0.2 bg-blue-50 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 rounded border border-blue-200 dark:border-blue-800">
                                        {pres.orgaoClasse} {pres.crmOuCrp}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-500 dark:text-slate-400 flex-wrap">
                                      <span>CBO: <strong className="font-mono">{sanitizarCbo(pres.cbo)}</strong></span>
                                      <span>• UF: <strong>{pres.uf}</strong></span>
                                      {pres.especialidade && (
                                        <span className="text-blue-700 dark:text-blue-400 font-medium">
                                          • {pres.especialidade}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  {isSelected && (
                                    <div className="w-4 h-4 rounded-full bg-[#002172] text-white flex items-center justify-center shrink-0 mt-0.5">
                                      <Check className="w-2.5 h-2.5" />
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </>
                  )}

                  {/* Informações detalhadas do Prestador Selecionado */}
                  {prestadorSelecionadoObj && (
                    <div className="mt-2 p-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {prestadorSelecionadoObj.nome}
                        </span>
                        <span className="font-mono font-bold text-blue-700 dark:text-blue-300 text-[11px]">
                          {prestadorSelecionadoObj.orgaoClasse} {prestadorSelecionadoObj.crmOuCrp} ({prestadorSelecionadoObj.uf})
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 text-[11px] text-slate-600 dark:text-slate-300 flex-wrap pt-0.5">
                        <span>CBO: <strong className="font-mono">{sanitizarCbo(prestadorSelecionadoObj.cbo)}</strong></span>
                        <span>• Especialidade: <strong>{prestadorSelecionadoObj.especialidade || prestadorSelecionadoObj.titulo}</strong></span>
                        {prestadorSelecionadoObj.pastaAtribuida && (
                          <span>• Pasta: <strong>{prestadorSelecionadoObj.pastaAtribuida}</strong></span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* SEÇÃO 2: FREQUÊNCIA & PERÍODO DO CICLO */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    2. Frequência Semanal e Período do Ciclo
                  </span>
                </div>

                <div className="p-4 bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
                    {/* Frequência Semanal */}
                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700 dark:text-slate-300 text-[11px]">
                        Frequência Semanal do Paciente
                      </label>
                      <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 shadow-2xs">
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={novoSessoesPorSemana || ''}
                          onChange={(e) => {
                            setNovoQuantidadePdf(null);
                            setNovoSessoesPorSemana(e.target.value === '' ? 1 : Math.max(1, parseInt(e.target.value, 10)));
                          }}
                          className="w-12 text-center font-mono font-black text-[#002172] dark:text-blue-400 text-sm bg-transparent border-0 focus:outline-none"
                        />
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                          {novoSessoesPorSemana === 1 ? 'sessão/semana' : 'sessões/semana'}
                        </span>
                      </div>
                    </div>

                    {/* Total Automático Metric Box */}
                    <div className="md:col-span-2 flex items-center justify-between p-3 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/80 rounded-xl shadow-2xs gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-400 block">
                          {novoQuantidadePdf !== null ? 'Quantidade Extraída da Guia (PDF)' : 'Total Automático Calculado'}
                        </span>
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium">
                          {novoQuantidadePdf !== null
                            ? 'Valor lido diretamente da autorização em PDF'
                            : 'Baseado no calendário e dias de atendimento'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-base font-mono font-black text-emerald-900 dark:text-emerald-300 tabular-nums">
                          {novoQuantidade} {novoQuantidade === 1 ? 'sessão' : 'sessões'}
                        </span>
                        {novoQuantidadePdf !== null && (
                          <button
                            type="button"
                            onClick={() => setNovoQuantidadePdf(null)}
                            className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-[10px] font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                            title="Voltar ao cálculo automático pelo calendário do mês"
                          >
                            Recalcular
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mensagem de Cronograma Automático */}
                  <div className="mt-2 p-3.5 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/80 rounded-xl flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                    <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block mb-0.5">
                        Cronograma automático montado até a última sessão do mês da autorização.
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 text-[11px]">
                        Caso precise alterar, mude a data da Próxima autorização neste mesmo menu e personalize as datas no menu de faturamento desta mesma guia.
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* SEÇÃO 3: STATUS INICIAL & DATAS DA OPERADORA */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    3. Status Inicial e Dados Operacionais
                  </span>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      Status Inicial da Solicitação *
                    </label>
                    <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setNovoStatusCriacao('EM_ANALISE')}
                        className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          novoStatusCriacao === 'EM_ANALISE'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-white"></span>
                        <span>Em Análise</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setNovoStatusCriacao('CONCLUIDO')}
                        className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          novoStatusCriacao === 'CONCLUIDO'
                            ? 'bg-emerald-600 text-white shadow-xs'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-white"></span>
                        <span>Concluído</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setNovoStatusCriacao('RECUSADO')}
                        className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          novoStatusCriacao === 'RECUSADO'
                            ? 'bg-rose-600 text-white shadow-xs'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-white/50 dark:hover:bg-slate-700'
                        }`}
                      >
                        <span className="w-2 h-2 rounded-full bg-white"></span>
                        <span>Recusado</span>
                      </button>
                    </div>
                  </div>

                  {/* Detalhes para Em Análise */}
                  {novoStatusCriacao === 'EM_ANALISE' && (
                    <div className="p-4 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="block text-xs font-bold text-amber-900 dark:text-amber-300">
                          Desde que dia? *
                        </label>
                        <span className="text-[11px] text-amber-800 dark:text-amber-400 font-mono font-bold bg-amber-100 dark:bg-amber-900/60 px-2 py-0.5 rounded">
                          {calcularDiasCorridos(novaDataEmAnaliseDesde)} {calcularDiasCorridos(novaDataEmAnaliseDesde) === 1 ? 'dia corrido em análise' : 'dias corridos em análise'}
                        </span>
                      </div>
                      <input
                        type="date"
                        value={novaDataEmAnaliseDesde}
                        onChange={(e) => setNovaDataEmAnaliseDesde(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-amber-300 dark:border-amber-700 rounded-xl font-mono text-slate-800 dark:text-white focus:ring-2 focus:ring-amber-500"
                        required={novoStatusCriacao === 'EM_ANALISE'}
                      />
                    </div>
                  )}

                  {/* Detalhes para Concluído */}
                  {novoStatusCriacao === 'CONCLUIDO' && (
                    <div className="space-y-3 p-4 bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-300 mb-1">
                            N° da Guia / Autorização *
                          </label>
                          <input
                            type="text"
                            placeholder="Ex: OP-9882104"
                            value={novoNumeroGuiaCriacao}
                            onChange={(e) => setNovoNumeroGuiaCriacao(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 rounded-xl font-mono text-slate-800 dark:text-white"
                            required={novoStatusCriacao === 'CONCLUIDO'}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-300 mb-1">
                            Data da Autorização *
                          </label>
                          <input
                            type="date"
                            value={novaDataAutorizacaoCriacao}
                            onChange={(e) => setNovaDataAutorizacaoCriacao(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 rounded-xl font-mono text-slate-800 dark:text-white"
                            required={novoStatusCriacao === 'CONCLUIDO'}
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-300 mb-1">
                            Senha da Autorização *
                          </label>
                          <input
                            type="text"
                            placeholder="Ex: SENHA-83921"
                            value={novaSenhaCriacao}
                            onChange={(e) => setNovaSenhaCriacao(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 rounded-xl font-mono text-slate-800 dark:text-white"
                            required={novoStatusCriacao === 'CONCLUIDO'}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-emerald-900 dark:text-emerald-300 mb-1">
                            Validade da Senha *
                          </label>
                          <input
                            type="date"
                            value={novaValidadeSenhaCriacao}
                            onChange={(e) => setNovaValidadeSenhaCriacao(e.target.value)}
                            className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 rounded-xl font-mono text-slate-800 dark:text-white"
                            required={novoStatusCriacao === 'CONCLUIDO'}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Detalhes para Recusado */}
                  {novoStatusCriacao === 'RECUSADO' && (
                    <div className="p-4 bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800/60 rounded-xl">
                      <label className="block text-xs font-bold text-rose-900 dark:text-rose-300 mb-1">
                        Motivo / Justificativa da Recusa
                      </label>
                      <input
                        type="text"
                        placeholder="Ex: Carência contratual ou limite de sessões atingido"
                        value={novoMotivoRecusaCriacao}
                        onChange={(e) => setNovoMotivoRecusaCriacao(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-rose-300 dark:border-rose-700 rounded-xl text-slate-800 dark:text-white"
                      />
                    </div>
                  )}

                  {/* TOKEN & Validação */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                        🔑 Código do TOKEN
                      </label>
                      <input
                        ref={tokenInputRef}
                        type="text"
                        placeholder="Ex: TKN-9821-X"
                        value={novoToken}
                        onChange={(e) => setNovoToken(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl font-mono text-slate-800 dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 flex items-center justify-between">
                        <span>Validação do TOKEN</span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-black text-white ${
                          novoTokenStatusOpcao === 'V'
                            ? 'bg-emerald-600'
                            : novoTokenJustificativa.trim()
                            ? 'bg-red-600'
                            : 'bg-rose-950 text-rose-200 border border-rose-800 font-black'
                        }`}>
                          {novoTokenStatusOpcao === 'V'
                            ? 'V (VALIDADO)'
                            : novoTokenJustificativa.trim()
                            ? 'NVJ (NÃO VALIDADO; JUSTIFICADO)'
                            : 'NVNJ (NÃO VALIDADO; NÃO JUSTIFICADO)'}
                        </span>
                      </label>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setNovoTokenStatusOpcao('V')}
                          className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            novoTokenStatusOpcao === 'V'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          ✓ Validado (V)
                        </button>
                        <button
                          type="button"
                          onClick={() => setNovoTokenStatusOpcao('NV')}
                          className={`flex-1 py-1.5 px-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                            novoTokenStatusOpcao === 'NV'
                              ? 'bg-red-600 text-white border-red-600 shadow-2xs'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          ✕ Não Validado (NV)
                        </button>
                      </div>
                    </div>

                    {novoTokenStatusOpcao === 'NV' && (
                      <div className="sm:col-span-2 space-y-1 animate-in fade-in">
                        <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                          Justificativa da Não Validação (Preenchido = NVJ vermelho | Vazio = NVNJ vinho com alerta):
                        </label>
                        <input
                          type="text"
                          placeholder="Informe a justificativa..."
                          value={novoTokenJustificativa}
                          onChange={(e) => setNovoTokenJustificativa(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-red-300 dark:border-red-800 rounded-xl text-slate-900 dark:text-white"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* SEÇÃO 4: PRÓXIMA AUTORIZAÇÃO E PROJEÇÃO */}
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between pb-1 border-b border-slate-200 dark:border-slate-800">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    4. Próxima Autorização e Projeção de Ciclo
                  </span>
                  <span className="text-[10px] bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-200 px-2 py-0.5 rounded font-semibold">
                    Preview Editável
                  </span>
                </div>

                <div className="p-4 bg-blue-50/50 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-800/60 rounded-2xl space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                        Data da Próxima Autorização (Início do Próximo Ciclo)
                      </label>
                      <input
                        type="date"
                        value={novoProximaAutorizacao}
                        onChange={(e) => {
                          setNovoProximaAutorizacao(e.target.value);
                          setFoiEditadoProximaAut(true);
                        }}
                        className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-800 border border-blue-300 dark:border-blue-700 rounded-xl font-mono text-slate-800 dark:text-white focus:ring-2 focus:ring-[#002172]"
                      />
                    </div>

                    <div className="p-3 bg-white dark:bg-slate-800/80 border border-blue-100 dark:border-blue-900 rounded-xl space-y-0.5">
                      <span className="text-[10px] text-slate-400 block font-bold uppercase">Data formatada</span>
                      <strong className="text-xs text-[#002172] dark:text-blue-300 font-bold block">
                        {novoProximaAutorizacao ? formatarDataComDiaSemanaBr(novoProximaAutorizacao) : 'A definir'}
                      </strong>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-blue-200/60 dark:border-blue-800/60 text-[11px] space-y-1.5 text-slate-600 dark:text-slate-300">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-800 dark:text-slate-200">Dia(s) de atendimento deste procedimento:</span>
                      <span className="bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800 font-bold text-[#002172] dark:text-blue-300">
                        {diasAtendimentoProcedimentoAtual}
                      </span>
                    </div>

                    {dataUltimaSessaoCalculada && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-800 dark:text-slate-200">Última sessão calculada pelo sistema:</span>
                        <span className="bg-white dark:bg-slate-800 px-2 py-0.5 rounded border border-blue-200 dark:border-blue-800 font-bold font-mono text-emerald-700 dark:text-emerald-400">
                          {formatarDataComDiaSemanaBr(dataUltimaSessaoCalculada)}
                        </span>
                      </div>
                    )}

                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                      💡 <strong>Lembrete:</strong> Esta é a data prevista para a próxima solicitação. Você pode alterá-la livremente agora ou editar posteriormente na etapa de Faturamento.
                    </p>
                  </div>
                </div>
              </div>

              {/* SEÇÃO 5: OBSERVAÇÕES INICIAIS */}
              <div className="space-y-1.5 pt-1">
                <label className="block font-bold text-slate-700 dark:text-slate-300 text-xs">
                  Observações Iniciais
                </label>
                <textarea
                  rows={2}
                  placeholder="Informações relevantes para o acompanhamento..."
                  value={novaObservacoes}
                  onChange={(e) => setNovaObservacoes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-white focus:ring-2 focus:ring-[#002172] placeholder:text-slate-400"
                />
              </div>

              {/* Footer Actions */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    limparEstadoScanPdf();
                    setIsNovoModalAberto(false);
                  }}
                  className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-6 py-2.5 text-xs font-bold bg-[#002172] hover:bg-[#001752] text-white rounded-xl shadow-xs transition-colors cursor-pointer"
                >
                  Cadastrar para Acompanhamento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL RÁPIDO: REGISTRAR / EDITAR TOKEN DA AUTORIZAÇÃO */}
      {modalTokenState.aberto && modalTokenState.autorizacao && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4 text-slate-900 dark:text-white">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-purple-100 dark:bg-purple-950 text-purple-800 dark:text-purple-300 font-bold text-xs">
                  🔑 TOKEN
                </span>
                <div>
                  <h3 className="font-bold text-sm leading-tight font-['Quicksand']">
                    TOKEN da Autorização
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {modalTokenState.autorizacao.pacienteNome} · {modalTokenState.autorizacao.procedimento}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setModalTokenState({ aberto: false, autorizacao: null, codigoToken: '', opcaoStatus: 'V', justificativa: '' })}
                className="p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Código do TOKEN
                </label>
                <input
                  type="text"
                  placeholder="Ex: TKN-9821-X ou digite o código do token..."
                  value={modalTokenState.codigoToken}
                  onChange={(e) => setModalTokenState({ ...modalTokenState, codigoToken: e.target.value })}
                  className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl font-mono text-slate-900 dark:text-white focus:outline-[#002172]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Status da Validação *
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setModalTokenState({ ...modalTokenState, opcaoStatus: 'V' })}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                      modalTokenState.opcaoStatus === 'V'
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    ✓ VALIDADO (V)
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalTokenState({ ...modalTokenState, opcaoStatus: 'NV' })}
                    className={`py-2 px-3 rounded-xl text-xs font-extrabold border transition-all cursor-pointer ${
                      modalTokenState.opcaoStatus === 'NV'
                        ? 'bg-red-600 text-white border-red-600 shadow-2xs'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    ✕ NÃO VALIDADO (NV)
                  </button>
                </div>
              </div>

              {modalTokenState.opcaoStatus === 'NV' && (
                <div className="space-y-1 animate-in fade-in">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    Justificativa da Não Validação:
                  </label>
                  <textarea
                    placeholder="Digite a justificativa... (Se deixar em branco, ficará como NVNJ em vinho com alerta)"
                    value={modalTokenState.justificativa}
                    onChange={(e) => setModalTokenState({ ...modalTokenState, justificativa: e.target.value })}
                    rows={3}
                    className="w-full p-2.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white"
                  />
                  <p className="text-[11px] text-slate-500">
                    • <strong>Com justificativa:</strong> Status vira <span className="text-red-600 font-bold">NVJ (Vermelho)</span>.<br />
                    • <strong>Sem justificativa:</strong> Status vira <span className="text-rose-400 font-bold">NVNJ (Vinho)</span> e gera alerta na aba.
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setModalTokenState({ aberto: false, autorizacao: null, codigoToken: '', opcaoStatus: 'V', justificativa: '' })}
                className="px-4 py-2 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSalvarStatusTokenModal}
                className="px-4 py-2 text-xs font-bold text-white bg-[#002172] hover:bg-[#001752] rounded-xl shadow-2xs cursor-pointer"
              >
                Salvar Alteração
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
