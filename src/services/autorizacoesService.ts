import { AutorizacaoV2, HistoricoStatusAutorizacao, StatusAutorizacao } from '../types/autorizacao';
import { GuiaDigitacao, StatusTokenPaciente } from '../types/clinic';
import { MOCK_AUDITORIA } from '../data/mockClinicData';
import { CloudSyncService } from './cloudSyncService';
import { validarEManterDatasCustomizadas } from './procedimentosPacienteService';
import { matchDateFilter, matchTextFilter } from '../utils/filterUtils';
import { converterDataParaIso } from './pacientesService';

const STORAGE_KEY_AUTORIZACOES = 'clinica_mefisa_autorizacoes_v2';
const STORAGE_KEY_GUIAS_FATURAMENTO = 'clinica_mefisa_guias_faturamento_v2';

export const calcularDiasCorridos = (dataInicioStr: string): number => {
  if (!dataInicioStr) return 0;
  const inicio = new Date(dataInicioStr);
  const hoje = new Date();
  inicio.setHours(0, 0, 0, 0);
  hoje.setHours(0, 0, 0, 0);
  const diffTime = hoje.getTime() - inicio.getTime();
  const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
};

export interface FiltroAutorizacoesListaParams {
  secaoAtiva: 'TODAS' | 'ABA' | 'CONVENCIONAL';
  filtroStatus: string;
  filtroResponsavel: string;
  apenasMinhas: boolean;
  filtroTempo: string;
  filtroAlerta: string;
  pesquisa: string;
  filtroDataInicio: string;
  filtroDataFim: string;
  filtrosColunas: {
    paciente: string;
    token?: string;
    procedimento: string;
    prestador: string;
    solicitacao: string;
    quantidade: string;
    status: string;
    responsavel: string;
  };
  usuarioAtualNome?: string;
}

const normalizarTextoFiltroAut = (str?: string): string =>
  (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

export const filtrarAutorizacoesLista = (
  autorizacoes: AutorizacaoV2[],
  params: FiltroAutorizacoesListaParams
): AutorizacaoV2[] => {
  const {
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
    usuarioAtualNome,
  } = params;

  const usuarioNorm = normalizarTextoFiltroAut(usuarioAtualNome);
  const respFiltroNorm = normalizarTextoFiltroAut(filtroResponsavel);

  return autorizacoes.filter((aut) => {
    if (filtroStatus !== 'TODOS' && aut.status !== filtroStatus) return false;

    if (filtroResponsavel !== 'TODOS' && normalizarTextoFiltroAut(aut.responsavel) !== respFiltroNorm) {
      return false;
    }

    const isConv =
      aut.classificacao === 'CONVENCIONAL' ||
      (aut.procedimento || '').toLowerCase().includes('sessão de');
    if (secaoAtiva === 'ABA' && isConv) return false;
    if (secaoAtiva === 'CONVENCIONAL' && !isConv) return false;

    if (apenasMinhas && usuarioNorm) {
      const respNorm = normalizarTextoFiltroAut(aut.responsavel);
      if (!respNorm || respNorm !== usuarioNorm) return false;
    }

    const diasCalc =
      aut.status === 'EM_ANALISE' ? calcularDiasCorridos(aut.dataSolicitacao) : aut.diasEmAnalise || 0;

    if (filtroTempo === 'MENOS_7' && (aut.status !== 'EM_ANALISE' || diasCalc >= 7)) return false;
    if (filtroTempo === 'MAIOR_OU_IGUAL_7' && (aut.status !== 'EM_ANALISE' || diasCalc < 7)) return false;

    if (filtroAlerta === 'COM_ALERTA' && !(aut.status === 'EM_ANALISE' && diasCalc > 7)) return false;
    if (filtroAlerta === 'SEM_ALERTA' && aut.status === 'EM_ANALISE' && diasCalc > 7) return false;

    if (filtroDataInicio || filtroDataFim) {
      const dataSolIso = converterDataParaIso(aut.dataSolicitacao) || aut.dataSolicitacao || '';
      if (filtroDataInicio && dataSolIso < filtroDataInicio) return false;
      if (filtroDataFim && dataSolIso > filtroDataFim) return false;
    }

    if (pesquisa && pesquisa.trim()) {
      const termo = pesquisa.trim();
      const matchPaciente = matchTextFilter(aut.pacienteNome, termo);
      const matchCart = matchTextFilter(aut.carteirinha, termo);
      const matchToken =
        matchTextFilter(aut.token, termo) ||
        matchTextFilter(aut.tokenJustificativa, termo);
      const matchProc = matchTextFilter(aut.procedimento, termo);
      const matchOp = matchTextFilter(aut.operadora, termo);
      const matchPrest = matchTextFilter(aut.prestador, termo);
      const matchNum = matchTextFilter(aut.numeroAutorizacao, termo);
      const matchResp = matchTextFilter(aut.responsavel, termo);
      const matchData = matchDateFilter(aut.dataSolicitacao, termo) || matchDateFilter(aut.dataAutorizacao, termo);

      if (!matchPaciente && !matchCart && !matchToken && !matchProc && !matchOp && !matchPrest && !matchNum && !matchResp && !matchData) {
        return false;
      }
    }

    if (filtrosColunas.paciente) {
      const matchPac = matchTextFilter(aut.pacienteNome, filtrosColunas.paciente);
      const matchCart = matchTextFilter(aut.carteirinha, filtrosColunas.paciente);
      if (!matchPac && !matchCart) return false;
    }

    if (filtrosColunas.token) {
      const tokenStatusEfetivo =
        aut.tokenStatus || (aut.tokenJustificativa ? 'NVJ' : aut.token ? 'V' : '');
      const matchCodigo = matchTextFilter(aut.token || '', filtrosColunas.token);
      const matchStatusToken = matchTextFilter(tokenStatusEfetivo, filtrosColunas.token);
      const matchJust = matchTextFilter(aut.tokenJustificativa || '', filtrosColunas.token);
      const buscaSemToken =
        filtrosColunas.token.toLowerCase().includes('sem') ||
        filtrosColunas.token.toLowerCase().includes('branco');
      const matchSemToken = buscaSemToken && !aut.token && !aut.tokenStatus;
      if (!matchCodigo && !matchStatusToken && !matchJust && !matchSemToken) return false;
    }

    if (filtrosColunas.procedimento) {
      const matchProc = matchTextFilter(aut.procedimento, filtrosColunas.procedimento);
      const matchOp = matchTextFilter(aut.operadora, filtrosColunas.procedimento);
      if (!matchProc && !matchOp) return false;
    }

    if (filtrosColunas.prestador && !matchTextFilter(aut.prestador, filtrosColunas.prestador)) {
      return false;
    }

    if (filtrosColunas.solicitacao && !matchDateFilter(aut.dataSolicitacao, filtrosColunas.solicitacao)) {
      return false;
    }

    if (filtrosColunas.quantidade && String(aut.quantidadeSolicitada) !== filtrosColunas.quantidade.trim()) {
      return false;
    }

    if (filtrosColunas.status && aut.status !== filtrosColunas.status) {
      return false;
    }

    if (filtrosColunas.responsavel && !matchTextFilter(aut.responsavel, filtrosColunas.responsavel)) {
      return false;
    }

    return true;
  });
};

export const carregarAutorizacoesIniciais = (): AutorizacaoV2[] => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = localStorage.getItem(STORAGE_KEY_AUTORIZACOES);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((a: any) => {
            const datasCustomValidas = validarEManterDatasCustomizadas(
              a.datasSessoesCustomizadas,
              a.pacienteNome || a.pacienteId,
              a.procedimento
            );
            return {
              ...a,
              operadora: 'SULAMÉRICA',
              datasSessoesCustomizadas: datasCustomValidas,
              diasEmAnalise: a.status === 'EM_ANALISE' ? calcularDiasCorridos(a.dataSolicitacao) : (a.diasEmAnalise || 0),
            };
          });
        }
      }
    }
  } catch (e) {
    console.error('Erro ao carregar autorizações do localStorage', e);
  }

  const dataAntiga = new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]; // 9 dias atrás (> 7 dias)
  const dataRecente = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]; // 3 dias atrás

  return [
    {
      id: 'aut-v2-1',
      numeroAutorizacao: 'AUT-2026-9901',
      pacienteId: 'pac-1',
      pacienteNome: 'Lucas Gabriel da Silva',
      carteirinha: '00624689123',
      operadora: 'SULAMÉRICA',
      procedimento: 'Psicologia ABA',
      prestador: 'Dra. Ana Beatriz Albuquerque',
      cbo: '251510',
      crm: 'CRP 06/12345',
      dataSolicitacao: dataAntiga,
      quantidadeSolicitada: 12,
      competencia: '2026-10',
      proximaAutorizacao: '2026-10-28',
      status: 'EM_ANALISE',
      responsavel: 'Ana Beatriz',
      ultimaAtualizacao: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toISOString(),
      diasEmAnalise: 9,
      historico: [
        {
          id: 'hist-1',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'EM_ANALISE',
          usuarioNome: 'Ana Beatriz',
          dataHora: new Date(Date.now() - 9 * 24 * 60 * 60 * 1000).toLocaleString('pt-BR'),
          justificativa: 'Solicitação inicial enviada via portal da operadora.',
        },
      ],
      observacoes: 'Aguardando liberação de auditoria médica da operadora.',
    },
    {
      id: 'aut-v2-2',
      numeroAutorizacao: 'AUT-2026-9902',
      pacienteId: 'pac-2',
      pacienteNome: 'Beatriz Lima Souza',
      carteirinha: '00571123456',
      operadora: 'SULAMÉRICA',
      procedimento: 'Fonoaudiologia',
      prestador: 'Dr. Carlos Eduardo Neves',
      cbo: '223810',
      crm: 'CRFa 2-4567',
      dataSolicitacao: dataRecente,
      quantidadeSolicitada: 8,
      competencia: '2026-10',
      proximaAutorizacao: '2026-11-02',
      status: 'EM_ANALISE',
      responsavel: 'Christian Gomes',
      ultimaAtualizacao: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(),
      diasEmAnalise: 3,
      historico: [
        {
          id: 'hist-2',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'EM_ANALISE',
          usuarioNome: 'Christian Gomes',
          dataHora: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toLocaleString('pt-BR'),
          justificativa: 'Em análise padrão.',
        },
      ],
      observacoes: 'Documentação entregue no prazo.',
    },
    {
      id: 'aut-v2-3',
      numeroAutorizacao: 'AUT-2026-9895',
      pacienteId: 'pac-3',
      pacienteNome: 'Matheus Henrique',
      carteirinha: '30536788990',
      operadora: 'SULAMÉRICA',
      procedimento: 'Terapia Ocupacional',
      prestador: 'Dra. Mariana Souza',
      cbo: '251510',
      crm: 'CREFITO 15892',
      dataSolicitacao: '2026-09-10',
      dataAutorizacao: '2026-09-12',
      quantidadeSolicitada: 10,
      competencia: '2026-09',
      proximaAutorizacao: '2026-10-15',
      status: 'CONCLUIDO',
      responsavel: 'Ana Beatriz',
      ultimaAtualizacao: '2026-09-12T14:30:00.000Z',
      diasEmAnalise: 2,
      historico: [
        {
          id: 'hist-3-1',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'EM_ANALISE',
          usuarioNome: 'Ana Beatriz',
          dataHora: '2026-09-10 09:00',
          justificativa: 'Início da solicitação',
        },
        {
          id: 'hist-3-2',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'CONCLUIDO',
          usuarioNome: 'Ana Beatriz',
          dataHora: '2026-09-12 14:30',
          justificativa: 'Autorizado com sucesso pela operadora.',
        },
      ],
      observacoes: 'Guia emitida e validada.',
      polo: 'M1',
      dataColocacaoPasta: '2026-09-13',
      pastaDoutora: 'Pasta Dra. Mariana Souza',
      responsavelColocacaoPasta: 'Maria Clara Fonseca',
      dataRetorno: '2026-09-18',
      assinada: 'PARCIAL',
      responsavelColherAssinatura: 'Ana Beatriz Silveira',
    },
    {
      id: 'aut-v2-5',
      numeroAutorizacao: 'AUT-2026-9770',
      pacienteId: 'pac-5',
      pacienteNome: 'Gabriel Costa Silva',
      carteirinha: '006246112233',
      operadora: 'SulAmérica Saúde',
      procedimento: 'Psicopedagogia ABA',
      prestador: 'Dra. Ana Beatriz Albuquerque',
      cbo: '251510',
      crm: 'CRP 06/12345',
      dataSolicitacao: '2026-09-14',
      dataAutorizacao: '2026-09-15',
      quantidadeSolicitada: 12,
      competencia: '2026-09',
      proximaAutorizacao: '2026-10-20',
      status: 'CONCLUIDO',
      responsavel: 'Maria Clara Fonseca',
      ultimaAtualizacao: '2026-09-15T10:15:00.000Z',
      diasEmAnalise: 1,
      historico: [
        {
          id: 'hist-5-1',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'CONCLUIDO',
          usuarioNome: 'Maria Clara Fonseca',
          dataHora: '2026-09-15 10:15',
          justificativa: 'Concluído via portal de autorização rápida.',
        },
      ],
      observacoes: 'Guia autorizada pronta para digitação.',
      polo: 'M2',
      dataColocacaoPasta: '2026-09-16',
      pastaDoutora: 'Pasta Dra. Ana Beatriz Albuquerque',
      responsavelColocacaoPasta: 'Christian Gomes',
      dataRetorno: '',
      assinada: 'NAO',
      responsavelColherAssinatura: 'Ana Beatriz Silveira',
    },
    {
      id: 'aut-v2-theo-psico',
      numeroAutorizacao: 'AUT-2026-9889',
      pacienteId: 'pac-theo-pio',
      pacienteNome: 'Theo Pio Correia Silva',
      carteirinha: '005711998877',
      operadora: 'SulAmérica Saúde',
      procedimento: 'Psicologia ABA',
      prestador: 'Dra. Ana Beatriz Albuquerque',
      cbo: '251510',
      crm: 'CRP 06/12345',
      dataSolicitacao: '2026-09-20',
      dataAutorizacao: '2026-09-22',
      quantidadeSolicitada: 8,
      sessoesPorSemana: 2,
      competencia: '2026-09',
      proximaAutorizacao: '2026-10-25',
      status: 'CONCLUIDO',
      responsavel: 'Christian Gomes',
      ultimaAtualizacao: '2026-09-22T16:00:00.000Z',
      diasEmAnalise: 2,
      historico: [
        {
          id: 'hist-theo-psico-1',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'CONCLUIDO',
          usuarioNome: 'Christian Gomes',
          dataHora: '2026-09-22 16:00',
          justificativa: 'Autorizado 8 sessões (2x por semana em Psicologia ABA). Início em 22/09/2026.',
        },
      ],
      observacoes: 'Psicologia ABA: 2 sessões por semana.',
      polo: 'M1',
      dataColocacaoPasta: '2026-09-23',
      pastaDoutora: 'Pasta Dra. Ana Beatriz Albuquerque',
      responsavelColocacaoPasta: 'Maria Clara Fonseca',
      assinada: 'SIM',
      responsavelColherAssinatura: 'Christian Gomes',
    },
    {
      id: 'aut-v2-6',
      numeroAutorizacao: 'AUT-2026-9888',
      pacienteId: 'pac-theo-pio',
      pacienteNome: 'Theo Pio Correia Silva',
      carteirinha: '005711998877',
      operadora: 'SulAmérica Saúde',
      procedimento: 'TO Terapia Ocupacional ABA',
      prestador: 'Dra. Mariana Souza',
      cbo: '251510',
      crm: 'CREFITO 15892',
      dataSolicitacao: '2026-09-20',
      dataAutorizacao: '2026-09-22',
      quantidadeSolicitada: 4,
      sessoesPorSemana: 1,
      competencia: '2026-09',
      proximaAutorizacao: '2026-10-25',
      status: 'CONCLUIDO',
      responsavel: 'Christian Gomes',
      ultimaAtualizacao: '2026-09-22T16:00:00.000Z',
      diasEmAnalise: 2,
      historico: [
        {
          id: 'hist-6-1',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'CONCLUIDO',
          usuarioNome: 'Christian Gomes',
          dataHora: '2026-09-22 16:00',
          justificativa: 'Autorizado 4 sessões (1x por semana na Quarta-feira). Início em 22/09/2026.',
        },
      ],
      observacoes: 'Atenção: A 4ª e última sessão ocorre em 14/10/2026. 1 vez na semana na quarta-feira.',
      polo: 'M1',
      dataColocacaoPasta: '2026-09-23',
      pastaDoutora: 'Pasta Dra. Mariana Souza',
      responsavelColocacaoPasta: 'Maria Clara Fonseca',
      assinada: 'SIM',
      responsavelColherAssinatura: 'Christian Gomes',
    },
    {
      id: 'aut-v2-7',
      numeroAutorizacao: 'AUT-2026-9890',
      pacienteId: 'pac-7',
      pacienteNome: 'Alice de Oliveira Leão',
      carteirinha: '305367332211',
      operadora: 'SulAmérica Saúde',
      procedimento: 'Fonoaudiologia ABA',
      prestador: 'Dr. Carlos Eduardo Neves',
      cbo: '223810',
      crm: 'CRFa 2-4567',
      dataSolicitacao: '2026-09-22',
      dataAutorizacao: '2026-09-24',
      quantidadeSolicitada: 6,
      competencia: '2026-09',
      proximaAutorizacao: '2026-10-28',
      status: 'CONCLUIDO',
      responsavel: 'Christian Gomes',
      ultimaAtualizacao: '2026-09-24T11:00:00.000Z',
      diasEmAnalise: 2,
      historico: [
        {
          id: 'hist-7-1',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'CONCLUIDO',
          usuarioNome: 'Christian Gomes',
          dataHora: '2026-09-24 11:00',
          justificativa: 'Autorizado 6 sessões.',
        },
      ],
      observacoes: 'A última sessão do pacote é no dia 01/10/2026 (após hoje 25/09/2026).',
      polo: 'M2',
      dataColocacaoPasta: '2026-09-24',
      pastaDoutora: 'Pasta Dr. Carlos Eduardo Neves',
      responsavelColocacaoPasta: 'João Pedro Alves',
      assinada: 'SIM',
      responsavelColherAssinatura: 'Christian Gomes',
    },
    {
      id: 'aut-v2-4',
      numeroAutorizacao: 'AUT-2026-9880',
      pacienteId: 'pac-4',
      pacienteNome: 'Sophia Ribeiro',
      carteirinha: '32630511223',
      operadora: 'SulAmérica Saúde',
      procedimento: 'Musicoterapia',
      prestador: 'Dr. Carlos Eduardo Neves',
      cbo: '223810',
      crm: 'CRFa 2-4567',
      dataSolicitacao: '2026-09-01',
      quantidadeSolicitada: 6,
      competencia: '2026-09',
      proximaAutorizacao: '2026-10-01',
      status: 'RECUSADO',
      responsavel: 'Christian Gomes',
      ultimaAtualizacao: '2026-09-05T11:00:00.000Z',
      diasEmAnalise: 4,
      historico: [
        {
          id: 'hist-4-1',
          statusAnterior: 'EM_ANALISE',
          novoStatus: 'RECUSADO',
          usuarioNome: 'Christian Gomes',
          dataHora: '2026-09-05 11:00',
          justificativa: 'Recusado pela operadora: CID divergente do formulário de encaminhamento médico.',
        },
      ],
      observacoes: 'Necessário reemitir laudo com CID correto.',
    },
  ];
};

export const carregarGuiasIniciais = (padraoIniciais: GuiaDigitacao[]): GuiaDigitacao[] => {
  const padraoUnico = padraoIniciais.map((g) => ({ ...g, convenioNome: 'SulAmérica Saúde' }));
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = localStorage.getItem(STORAGE_KEY_GUIAS_FATURAMENTO);
      if (saved !== null) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((g: any) => ({ ...g, convenioNome: 'SulAmérica Saúde' }));
        }
      }
    }
  } catch (e) {
    console.error('Erro ao carregar guias faturadas do localStorage', e);
  }
  return padraoUnico;
};

export const salvarGuiasStorage = (guias: GuiaDigitacao[]) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      let anteriores: GuiaDigitacao[] = [];
      try {
        const rawAnt = localStorage.getItem(STORAGE_KEY_GUIAS_FATURAMENTO);
        if (rawAnt) {
          const parsedAnt = JSON.parse(rawAnt);
          if (Array.isArray(parsedAnt)) anteriores = parsedAnt;
        }
      } catch {}

      const nextJson = JSON.stringify(guias);
      localStorage.setItem(STORAGE_KEY_GUIAS_FATURAMENTO, nextJson);

      const mapaAnt = new Map<string, string>();
      anteriores.forEach((g) => {
        if (g?.id) mapaAnt.set(g.id, JSON.stringify(g));
      });
      const idsAtuais = new Set<string>();

      guias.forEach((g) => {
        if (!g?.id) return;
        idsAtuais.add(g.id);
        const prevStr = mapaAnt.get(g.id);
        if (prevStr !== JSON.stringify(g)) {
          CloudSyncService.salvarGuiaNuvem(g).catch(() => {});
        }
      });

      anteriores.forEach((g) => {
        if (g?.id && !idsAtuais.has(g.id)) {
          CloudSyncService.removerGuiaNuvem(g.id).catch(() => {});
        }
      });

      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('guias_updated'));
        window.dispatchEvent(new Event('storage'));
      }, 0);
    }
  } catch (e) {
    console.error('Erro ao salvar guias faturadas no localStorage', e);
  }
};

export const salvarAutorizacoesStorage = (autorizacoes: AutorizacaoV2[], autorizacaoModificada?: AutorizacaoV2) => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      let anteriores: AutorizacaoV2[] = [];
      try {
        const rawAnt = localStorage.getItem(STORAGE_KEY_AUTORIZACOES);
        if (rawAnt) {
          const parsedAnt = JSON.parse(rawAnt);
          if (Array.isArray(parsedAnt)) anteriores = parsedAnt;
        }
      } catch {}

      localStorage.setItem(STORAGE_KEY_AUTORIZACOES, JSON.stringify(autorizacoes));

      if (autorizacaoModificada) {
        CloudSyncService.salvarAutorizacaoNuvem(autorizacaoModificada).catch(() => {});
      } else {
        const mapaAnt = new Map<string, string>();
        anteriores.forEach((a) => {
          if (a?.id) mapaAnt.set(a.id, JSON.stringify(a));
        });
        const idsAtuais = new Set<string>();

        autorizacoes.forEach((a) => {
          if (!a?.id) return;
          idsAtuais.add(a.id);
          const prevStr = mapaAnt.get(a.id);
          if (prevStr !== JSON.stringify(a)) {
            CloudSyncService.salvarAutorizacaoNuvem(a).catch(() => {});
          }
        });

        anteriores.forEach((a) => {
          if (a?.id && !idsAtuais.has(a.id)) {
            CloudSyncService.removerAutorizacaoNuvem(a.id).catch(() => {});
          }
        });
      }

      setTimeout(() => {
        window.dispatchEvent(new CustomEvent('autorizacoes_updated'));
        window.dispatchEvent(new Event('storage'));
      }, 0);
    }
  } catch (e) {
    console.error('Erro ao salvar autorizações no localStorage', e);
  }
};

export const sincronizarTokenComGuias = (
  autorizacaoId: string,
  token?: string,
  tokenStatus?: StatusTokenPaciente,
  tokenJustificativa?: string
) => {
  try {
    if (!autorizacaoId || typeof window === 'undefined' || !window.localStorage) return;
    const raw = localStorage.getItem(STORAGE_KEY_GUIAS_FATURAMENTO);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;

    let alterou = false;
    const atualizadas: GuiaDigitacao[] = parsed.map((g: GuiaDigitacao) => {
      if (g.autorizacaoId === autorizacaoId) {
        alterou = true;
        return {
          ...g,
          token,
          tokenStatus,
          tokenJustificativa,
        };
      }
      return g;
    });

    if (alterou) {
      salvarGuiasStorage(atualizadas);
    }
  } catch (e) {
    console.error('Erro ao sincronizar TOKEN da autorização com guias de faturamento', e);
  }
};

export const sincronizarTokenComAutorizacao = (
  autorizacaoId: string,
  token?: string,
  tokenStatus?: StatusTokenPaciente,
  tokenJustificativa?: string
) => {
  try {
    if (!autorizacaoId || typeof window === 'undefined' || !window.localStorage) return;
    const raw = localStorage.getItem(STORAGE_KEY_AUTORIZACOES);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;

    let autAlterada: AutorizacaoV2 | undefined;
    const atualizadas: AutorizacaoV2[] = parsed.map((a: AutorizacaoV2) => {
      if (a.id === autorizacaoId) {
        autAlterada = {
          ...a,
          token,
          tokenStatus,
          tokenJustificativa,
          ultimaAtualizacao: new Date().toISOString(),
        };
        return autAlterada;
      }
      return a;
    });

    if (autAlterada) {
      salvarAutorizacoesStorage(atualizadas, autAlterada);
    }
  } catch (e) {
    console.error('Erro ao sincronizar TOKEN da guia com autorização', e);
  }
};

export const registrarAuditoriaAutorizacao = (
  acao: string,
  descricao: string,
  usuarioNome: string,
  autorizacaoId: string,
  campoAlterado = 'status',
  valorAnterior = 'EM_ANALISE',
  valorNovo = 'ATUALIZADO',
  motivo = ''
) => {
  try {
    MOCK_AUDITORIA.unshift({
      id: `audit-aut-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      dataHora: new Date().toLocaleString('pt-BR'),
      usuarioId: 'usr-sistema',
      usuarioNome,
      papelUsuario: 'ADMINISTRADOR',
      acao,
      entidade: 'AUTORIZACAO',
      registroId: autorizacaoId,
      descricaoRegistro: descricao,
      campoAlterado,
      valorAnterior,
      valorNovo,
      motivo,
    });
  } catch (e) {
    console.error('Erro ao registrar auditoria', e);
  }
};
