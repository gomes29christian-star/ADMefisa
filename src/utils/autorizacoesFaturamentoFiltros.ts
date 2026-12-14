import { AutorizacaoV2 } from '../types/autorizacao';
import { matchDateFilter, matchTextFilter } from './filterUtils';

export type LayoutAutorizacoesFaturamento = 'lista' | 'cards';

export interface FiltrosAutorizacoesColunas {
  paciente: string;
  procedimento: string;
  ultimaSessao: string;
  faltam: string;
  dataAutorizacao: string;
  responsavel: string;
  token: string;
  tokenStatus: string;
  assinada: string;
  dataRetorno: string;
  responsavelColherAssinatura: string;
}

export const PADRAO_FILTROS_AUTORIZACOES_COLUNAS: FiltrosAutorizacoesColunas = {
  paciente: '',
  procedimento: '',
  ultimaSessao: '',
  faltam: '',
  dataAutorizacao: '',
  responsavel: '',
  token: '',
  tokenStatus: '',
  assinada: '',
  dataRetorno: '',
  responsavelColherAssinatura: '',
};

export interface AutorizacaoConcluidaItem {
  aut: AutorizacaoV2;
  sessoesPorSemana: number;
  info: {
    podeDigitar: boolean;
    dataUltimaSessaoBr: string;
    dataUltimaSessaoIso: string;
    diasAteUltimaSessao: number;
  };
}

export function obterStatusTokenEfetivo(aut: AutorizacaoV2): 'V' | 'NVJ' | 'NVNJ' | 'SEM_TOKEN' {
  if (!aut.token && !aut.tokenStatus) return 'SEM_TOKEN';
  return aut.tokenStatus || (aut.tokenJustificativa ? 'NVJ' : 'V');
}

export function temFiltrosAutorizacoesColunasAtivos(filtros: FiltrosAutorizacoesColunas): boolean {
  return Object.values(filtros).some((v) => Boolean(v && String(v).trim()));
}

export function corresponderAutorizacaoFiltrosColunas(
  item: AutorizacaoConcluidaItem,
  filtros: FiltrosAutorizacoesColunas
): boolean {
  const { aut, info, sessoesPorSemana } = item;

  if (filtros.paciente.trim()) {
    const batePaciente =
      matchTextFilter(aut.pacienteNome, filtros.paciente) ||
      matchTextFilter(aut.operadora, filtros.paciente) ||
      matchTextFilter(aut.numeroAutorizacao, filtros.paciente);
    if (!batePaciente) return false;
  }

  if (filtros.procedimento.trim()) {
    const freqLabel = `${sessoesPorSemana}x/sem ${sessoesPorSemana} sessoes/sem`;
    const bateProcedimento =
      matchTextFilter(aut.procedimento, filtros.procedimento) ||
      matchTextFilter(freqLabel, filtros.procedimento);
    if (!bateProcedimento) return false;
  }

  if (filtros.ultimaSessao.trim()) {
    const bateUltima =
      matchDateFilter(info.dataUltimaSessaoIso, filtros.ultimaSessao) ||
      matchDateFilter(info.dataUltimaSessaoBr, filtros.ultimaSessao);
    if (!bateUltima) return false;
  }

  if (filtros.faltam && !info.podeDigitar) {
    const dias = info.diasAteUltimaSessao;
    if (filtros.faltam === 'ATE_3' && dias > 3) return false;
    if (filtros.faltam === 'ATE_7' && dias > 7) return false;
    if (filtros.faltam === '8_MAIS' && dias < 8) return false;
  }

  if (filtros.dataAutorizacao.trim()) {
    const dataRef = aut.dataAutorizacao || aut.dataSolicitacao;
    if (!matchDateFilter(dataRef, filtros.dataAutorizacao)) return false;
  }

  if (filtros.responsavel.trim()) {
    if (!matchTextFilter(aut.responsavel, filtros.responsavel)) return false;
  }

  if (filtros.token.trim()) {
    const bateToken =
      matchTextFilter(aut.token, filtros.token) ||
      matchTextFilter(aut.tokenJustificativa, filtros.token);
    if (!bateToken) return false;
  }

  if (filtros.tokenStatus) {
    const st = obterStatusTokenEfetivo(aut);
    if (st !== filtros.tokenStatus) return false;
  }

  if (filtros.assinada) {
    const assinadaAtual = aut.assinada || 'NAO';
    if (filtros.assinada === 'NAO_ASSINADAS') {
      if (assinadaAtual === 'SIM') return false;
    } else if (assinadaAtual !== filtros.assinada) {
      return false;
    }
  }

  if (filtros.dataRetorno.trim()) {
    const termoRetorno = filtros.dataRetorno.trim().toLowerCase();
    const retornoVazio = !aut.dataRetorno || aut.dataRetorno.trim() === '';
    if (termoRetorno === 'em_branco' || termoRetorno.includes('branco')) {
      if (!retornoVazio) return false;
    } else if (!matchDateFilter(aut.dataRetorno, filtros.dataRetorno)) {
      return false;
    }
  }

  if (filtros.responsavelColherAssinatura) {
    const respColher = (aut.responsavelColherAssinatura || '').trim();
    if (filtros.responsavelColherAssinatura === 'EM_BRANCO') {
      if (respColher !== '') return false;
    } else if (!matchTextFilter(respColher, filtros.responsavelColherAssinatura)) {
      return false;
    }
  }

  return true;
}
