import assert from 'node:assert/strict';
import {
  AutorizacaoConcluidaItem,
  PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
  corresponderAutorizacaoFiltrosColunas,
  temFiltrosAutorizacoesColunasAtivos,
} from './autorizacoesFaturamentoFiltros';
import { AutorizacaoV2 } from '../types/autorizacao';

function criarItem(overrides?: Partial<AutorizacaoV2>, infoOverrides?: Partial<AutorizacaoConcluidaItem['info']>): AutorizacaoConcluidaItem {
  const aut: AutorizacaoV2 = {
    id: 'aut-1',
    numeroAutorizacao: '249754818',
    pacienteId: 'pac-1',
    pacienteNome: 'Alice de Oliveira Leão',
    carteirinha: '58288888488811410107',
    operadora: 'SULAMÉRICA',
    procedimento: 'Psicologia ABA',
    prestador: 'Dra. Marcia Listik',
    dataSolicitacao: '2026-11-20',
    dataAutorizacao: '2026-11-21',
    quantidadeSolicitada: 8,
    sessoesPorSemana: 2,
    competencia: '2026-11',
    proximaAutorizacao: '2026-12-20',
    status: 'CONCLUIDO',
    responsavel: 'Christian Gomes',
    ultimaAtualizacao: '2026-11-21',
    diasEmAnalise: 1,
    historico: [],
    token: 'TK-9012',
    tokenStatus: 'V',
    assinada: 'NAO',
    responsavelColherAssinatura: 'Ana Beatriz Silveira',
    ...overrides,
  };

  return {
    aut,
    sessoesPorSemana: aut.sessoesPorSemana || 2,
    info: {
      podeDigitar: true,
      dataUltimaSessaoBr: '07/12/2026',
      dataUltimaSessaoIso: '2026-12-07',
      diasAteUltimaSessao: 0,
      ...infoOverrides,
    },
  };
}

console.log('TESTES — FILTROS POR COLUNA EM FATURAMENTOS (AUTORIZAÇÕES CONCLUÍDAS)');

const itemLiberada = criarItem();
const itemAssinada = criarItem({ id: 'aut-2', pacienteNome: 'Téo Rodrigues', assinada: 'SIM', tokenStatus: 'NVJ', tokenJustificativa: 'Portal offline' });
const itemAguardando = criarItem(
  { id: 'aut-3', pacienteNome: 'Lucas Ferreira', assinada: 'PARCIAL', responsavelColherAssinatura: '' },
  { podeDigitar: false, dataUltimaSessaoBr: '18/12/2026', dataUltimaSessaoIso: '2026-12-18', diasAteUltimaSessao: 8 }
);

// 1. Sem filtros ativos aceita todos
assert.equal(temFiltrosAutorizacoesColunasAtivos(PADRAO_FILTROS_AUTORIZACOES_COLUNAS), false);
assert.equal(corresponderAutorizacaoFiltrosColunas(itemLiberada, PADRAO_FILTROS_AUTORIZACOES_COLUNAS), true);

// 2. Filtro digitável de paciente + data flexível
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemLiberada, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    paciente: 'alice leao',
    ultimaSessao: '07/12',
  }),
  true
);
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemLiberada, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    paciente: 'teo',
  }),
  false
);

// 3. Filtro selecionável de assinatura (NAO, SIM, PARCIAL, NAO_ASSINADAS)
const filtroNaoAssinadas = { ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS, assinada: 'NAO_ASSINADAS' };
assert.equal(temFiltrosAutorizacoesColunasAtivos(filtroNaoAssinadas), true);
assert.equal(corresponderAutorizacaoFiltrosColunas(itemLiberada, filtroNaoAssinadas), true);
assert.equal(corresponderAutorizacaoFiltrosColunas(itemAguardando, filtroNaoAssinadas), true);
assert.equal(corresponderAutorizacaoFiltrosColunas(itemAssinada, filtroNaoAssinadas), false);

// 4. Filtro selecionável de status de TOKEN e responsável sem preenchimento
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemAssinada, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    tokenStatus: 'NVJ',
  }),
  true
);
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemAguardando, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    responsavelColherAssinatura: 'EM_BRANCO',
    faltam: '8_MAIS',
  }),
  true
);
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemAguardando, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    faltam: 'ATE_3',
  }),
  false
);

const itemComRetorno = criarItem({ id: 'aut-4', dataRetorno: '2026-12-09' });
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemComRetorno, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    dataRetorno: '09/12',
  }),
  true
);
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemComRetorno, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    dataRetorno: 'branco',
  }),
  false
);
assert.equal(
  corresponderAutorizacaoFiltrosColunas(itemLiberada, {
    ...PADRAO_FILTROS_AUTORIZACOES_COLUNAS,
    dataRetorno: 'branco',
  }),
  true
);

console.log('✓ Todos os testes dos filtros por coluna em Faturamentos passaram!');
