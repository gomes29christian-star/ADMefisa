/**
 * Testes Unitários — Escaneador Automático de Guias PDF (TISS SP/SADT Tivita)
 */

import assert from 'node:assert/strict';
import {
  PdfTextItem,
  filtrarItensPrimeiraFolhaGuia,
  parseGuiaSadtDeItens,
  conciliarGuiaPdfComCadastros,
  detectarDivergenciasPrestadorPdf,
  extrairUfDeCampoTiss,
  extrairConselhoDeCampoTiss,
  converterDataBrParaIsoPdf,
} from './pdfGuiaScannerService';
import { PROCEDIMENTOS_INICIAIS } from './procedimentosService';
import { Convenio, Prestador } from '../types/clinic';

const PAGE_HEIGHT = 842;

function item(
  str: string,
  x: number,
  top: number,
  width = Math.max(10, str.length * 4.6),
  page = 1
): PdfTextItem {
  return {
    str,
    x,
    y: PAGE_HEIGHT - top,
    width,
    height: 8,
    page,
    pageHeight: PAGE_HEIGHT,
    top,
  };
}

function buildCabecalhoTivitaItens(overrides?: {
  numeroGuiaPrincipal?: string;
  numeroGuiaOperadora?: string;
  numeroGuiaPrestador?: string;
  dataAutorizacao?: string;
  senha?: string;
  validadeSenha?: string;
  carteirinha?: string;
  pacienteNome?: string;
  prestadorNome?: string;
  conselho?: string;
  numeroConselho?: string;
  uf?: string;
  cbo?: string;
  codigoSolic?: string;
  qtdeSolic?: string;
  qtdeAutoriz?: string;
  page?: number;
}): PdfTextItem[] {
  const pg = overrides?.page ?? 1;
  const pItem = (
    str: string,
    x: number,
    top: number,
    width = Math.max(10, str.length * 4.6)
  ) => item(str, x, top, width, pg);

  const o = {
    numeroGuiaPrincipal: '249754818',
    numeroGuiaOperadora: '249754818',
    numeroGuiaPrestador: '20281291',
    dataAutorizacao: '07/12/2026',
    senha: '5059905257',
    validadeSenha: '06/01/2027',
    carteirinha: '58288888488811410107',
    pacienteNome: 'Téo Rodrigues Cuoghi',
    prestadorNome: 'Heloisa Brunow Ventura Di Nubila',
    conselho: '[06] Conselho Regional de Medicina (CRM)',
    numeroConselho: '61996',
    uf: '[35] São Paulo',
    cbo: '225112',
    codigoSolic: '66600499',
    qtdeSolic: '8',
    qtdeAutoriz: '8',
    ...overrides,
  };

  const itens: PdfTextItem[] = [
    pItem('GUIA DE SERVIÇO PROFISSIONAL / SERVIÇO AUXILIAR DE DIAGNÓSTICO E TERAPIA - SP/SADT', 110, 26, 360),
    pItem('2 - Nº Guia do Prestador', 485, 22, 95),
    pItem(o.numeroGuiaPrestador, 512, 36, 45),

    // Linha 1: Boxes 1, 3, 4, 5, 6, 7
    pItem('1-Registro ANS', 18, 52, 62),
    pItem('3-Nº da Guia Principal', 92, 52, 95),
    pItem('4-Data da Autorização', 202, 52, 90),
    pItem('5-Senha', 310, 52, 55),
    pItem('6-Data de Validade da Senha', 370, 52, 118),
    pItem('7-Número da Guia Atribuído pela Operadora', 495, 52, 180),

    pItem('006246', 18, 63, 35),
    ...(o.numeroGuiaPrincipal ? [pItem(o.numeroGuiaPrincipal, 92, 63, 52)] : []),
    pItem(o.dataAutorizacao, 202, 63, 48),
    pItem(o.senha, 310, 63, 52),
    pItem(o.validadeSenha, 370, 63, 48),
    ...(o.numeroGuiaOperadora ? [pItem(o.numeroGuiaOperadora, 495, 63, 52)] : []),

    // Linha 2: Dados do Beneficiário (Boxes 8, 9, 10, 12)
    pItem('Dados do Beneficiário', 18, 76, 90),
    pItem('8-Número da Carteira', 18, 88, 90),
    pItem('9-Validade da Carteira', 198, 88, 95),
    pItem('10-Nome', 362, 88, 42),
    pItem('12 - Atendimento à RN', 520, 88, 90),

    pItem(o.carteirinha, 18, 99, 105),
    // Box 9 vazio
    pItem(o.pacienteNome, 362, 99, 115),
    pItem('N', 520, 99, 10),

    // Linha 3: Dados do Contratado Solicitante (Boxes 15..20)
    pItem('Dados do Contratado Solicitante', 18, 125, 130),
    pItem('13-Código na Operadora / CNPJ / CPF', 18, 137, 130),
    pItem('14-Nome do Contratado', 165, 137, 95),
    pItem('100000022806', 18, 148, 68),
    pItem('Clínica Mefisa I', 165, 148, 72),

    pItem('15-Nome do Profissional Solicitante', 18, 161, 142),
    pItem('16-Conselho Profissional', 166, 161, 105),
    pItem('17-Número do Conselho', 318, 161, 92),
    pItem('18-UF', 415, 161, 35),
    pItem('19-Código CBO', 468, 161, 60),
    pItem('20-Assinatura do Profissional Solicitante', 532, 161, 145),

    pItem(o.prestadorNome, 18, 172, 135),
    pItem(o.conselho, 166, 172, 146),
    pItem(o.numeroConselho, 318, 172, 32),
    pItem(o.uf, 415, 172, 50),
    pItem(o.cbo, 468, 172, 38),

    // Solicitação
    pItem('Dados da Solicitação / Procedimentos e Exames Solicitados', 18, 195, 220),
    pItem('21-Caráter do Atendimento', 18, 207, 110),
    pItem('22-Data da Solicitação', 190, 207, 95),
    pItem('23-Indicação Clínica', 330, 207, 85),
    pItem('[1] Eletivo', 18, 218, 52),
    pItem('07/12/2026', 190, 218, 48),
    pItem('F840', 330, 218, 24),

    // Labels tocando na mesma linha (24, 25, 26, 27, 28)
    pItem('24-Tabela', 18, 232, 36),
    pItem('25-Código do Procedimento', 54, 232, 106),
    pItem('26-Descrição', 160, 232, 55),
    pItem('27-Qtde. Solic.', 595, 232, 50),
    pItem('28-Qtde. Autoriz.', 645, 232, 55),

    pItem('00', 18, 243, 12),
    ...(o.codigoSolic ? [pItem(o.codigoSolic, 54, 243, 42)] : []),
    pItem('SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', 160, 243, 240),
    ...(o.qtdeSolic ? [pItem(o.qtdeSolic, 595, 243, 12)] : []),
    ...(o.qtdeAutoriz ? [pItem(o.qtdeAutoriz, 645, 243, 12)] : []),
  ];

  return itens;
}

function buildExecucaoTabelaItens(
  rows: Array<{
    data?: string;
    horaIni?: string;
    horaFim?: string;
    tabela?: string;
    codigo: string;
    descricao: string;
    qtde: string;
    page?: number;
    top?: number;
  }>,
  startTop = 325,
  incluirHeaderExec = true
): { itens: PdfTextItem[]; nextTop: number } {
  const itens: PdfTextItem[] = [];
  let top = startTop;

  if (incluirHeaderExec) {
    itens.push(
      item('Dados da Execução / Procedimentos e Exames Realizados', 18, top - 12, 220, rows[0]?.page || 1),
      item('36-Data', 18, top, 28, rows[0]?.page || 1),
      item('37-Hora Inicial', 46, top, 52, rows[0]?.page || 1),
      item('38-Hora Final', 98, top, 48, rows[0]?.page || 1),
      item('39-Tabela', 146, top, 36, rows[0]?.page || 1),
      item('40-Código do Procedimento', 182, top, 100, rows[0]?.page || 1),
      item('41-Descrição', 282, top, 56, rows[0]?.page || 1),
      item('42-Qtde.', 510, top, 32, rows[0]?.page || 1),
      item('43-Via', 544, top, 24, rows[0]?.page || 1)
    );
    top += 12;
  }

  for (const r of rows) {
    const pg = r.page || 1;
    const rowTop = r.top ?? top;
    if (r.data) itens.push(item(r.data, 18, rowTop, 40, pg));
    itens.push(
      item(r.horaIni || '08:00', 46, rowTop, 22, pg),
      item(r.horaFim || '09:00', 98, rowTop, 22, pg),
      item(r.tabela || '00', 146, rowTop, 12, pg),
      item(r.codigo, 182, rowTop, 42, pg),
      item(r.descricao, 282, rowTop, 210, pg),
      item(r.qtde, 510, rowTop, 10, pg),
      item('1', 544, rowTop, 8, pg)
    );
    top = rowTop + 12;
  }

  // Bloco inferior após tabela variável
  const lastPage = rows[rows.length - 1]?.page || 1;
  itens.push(
    item('Identificação do(s) Profissional(is) Executante(s)', 18, top + 6, 200, lastPage),
    item('48-Seq. Ref', 18, top + 18, 44, lastPage),
    item('51-Nome do Profissional', 140, top + 18, 95, lastPage),
    item('1', 18, top + 29, 8, lastPage),
    item('Bianca Karoliny Almeida de Sousa', 140, top + 29, 130, lastPage)
  );

  return { itens, nextTop: top + 40 };
}

console.log('======================================================');
console.log('TESTES UNITÁRIOS — ESCANEADOR DE GUIAS PDF (TISS SP/SADT)');
console.log('======================================================\n');

// TESTE 1: Utilitários TISS (datas, UF IBGE e conselhos)
{
  assert.equal(converterDataBrParaIsoPdf('07/12/2026'), '2026-12-07');
  assert.equal(converterDataBrParaIsoPdf('06/01/2027'), '2027-01-06');
  assert.equal(extrairUfDeCampoTiss('[35] São Paulo'), 'SP');
  assert.equal(extrairUfDeCampoTiss('[33] Rio de Janeiro'), 'RJ');
  assert.equal(extrairUfDeCampoTiss('31'), 'MG');
  assert.equal(extrairUfDeCampoTiss('SP'), 'SP');
  assert.equal(extrairConselhoDeCampoTiss('[06] Conselho Regional de Medicina (CRM)').orgaoClasse, 'CRM');
  assert.equal(extrairConselhoDeCampoTiss('[09] Conselho Regional de Psicologia (CRP)').orgaoClasse, 'CRP');
  assert.equal(extrairConselhoDeCampoTiss('[04] Conselho Regional de Fonoaudiologia').orgaoClasse, 'CRFa');
  assert.equal(extrairConselhoDeCampoTiss('[05] CREFITO').orgaoClasse, 'CREFITO');
  console.log('✓ [PASSOU] Teste 1: Conversões de Data, UF IBGE e Conselhos TISS');
}

// TESTE 2: Leitura fiel do modelo exato do print enviado pelo usuário (4 linhas de execução)
{
  const headerItens = buildCabecalhoTivitaItens();
  const { itens: execItens } = buildExecucaoTabelaItens([
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
  ]);

  const extraido = parseGuiaSadtDeItens([...headerItens, ...execItens]);

  assert.equal(extraido.registroAns, '006246');
  assert.equal(extraido.operadoraNome, 'SULAMÉRICA');
  assert.equal(extraido.numeroGuia, '249754818');
  assert.equal(extraido.numeroGuiaPrestador, '20281291');
  assert.equal(extraido.dataAutorizacao, '2026-12-07');
  assert.equal(extraido.senha, '5059905257');
  assert.equal(extraido.dataValidadeSenha, '2027-01-06');
  assert.equal(extraido.dataSolicitacao, '2026-12-07');
  assert.equal(extraido.carteirinha, '58288888488811410107');
  assert.equal(extraido.pacienteNome, 'Téo Rodrigues Cuoghi');
  assert.equal(extraido.codigoProcedimento, '66600499');
  assert.equal(extraido.quantidadeAutorizada, 8);
  assert.equal(extraido.sessoesExecucaoCount, 4);

  assert.equal(extraido.prestador?.nome, 'Heloisa Brunow Ventura Di Nubila');
  assert.equal(extraido.prestador?.orgaoClasse, 'CRM');
  assert.equal(extraido.prestador?.numeroConselho, '61996');
  assert.equal(extraido.prestador?.uf, 'SP');
  assert.equal(extraido.prestador?.cbo, '225112');
  console.log('✓ [PASSOU] Teste 2: Extração exata do modelo Tivita SulAmérica SP/SADT (print)');
}

// TESTE 3: Layout elástico (1 sessão vs 12 sessões em 2 páginas com quebra e repetição de cabeçalho)
{
  const header1 = buildCabecalhoTivitaItens({ qtdeAutoriz: '' });
  const { itens: exec1 } = buildExecucaoTabelaItens([
    { codigo: '66600480', descricao: 'SESSÃO PSICOLOGIA TEA/TGD', qtde: '1' },
  ]);
  const res1 = parseGuiaSadtDeItens([...header1, ...exec1]);
  assert.equal(res1.codigoProcedimento, '66600480');
  assert.equal(res1.quantidadeAutorizada, 1);
  assert.equal(res1.sessoesExecucaoCount, 1);

  const header12 = buildCabecalhoTivitaItens({ qtdeAutoriz: '' });
  const rowsPage1 = Array.from({ length: 7 }, (_, i) => ({
    codigo: '66600502',
    descricao: 'SESSÃO TERAPIA OCUPACIONAL TEA/TGD',
    qtde: '1',
    page: 1,
    top: 337 + i * 12,
  }));
  const repeatedHeaderPage2 = [
    item('36-Data', 18, 40, 28, 2),
    item('40-Código do Procedimento', 182, 40, 100, 2),
    item('41-Descrição', 282, 40, 56, 2),
    item('42-Qtde.', 510, 40, 32, 2),
  ];
  const rowsPage2 = Array.from({ length: 5 }, (_, i) => ({
    codigo: '66600502',
    descricao: 'SESSÃO TERAPIA OCUPACIONAL TEA/TGD',
    qtde: '1',
    page: 2,
    top: 52 + i * 12,
  }));

  const { itens: exec12 } = buildExecucaoTabelaItens([...rowsPage1, ...rowsPage2], 325, true);
  // Injeta cabeçalho repetido na página 2 + rodapé de página 1 antes da continuação
  const res12 = parseGuiaSadtDeItens([
    ...header12,
    ...exec12,
    item('Emitido por: Tivita em 07/12/2026 18:59:19', 420, 815, 160, 1),
    ...repeatedHeaderPage2,
  ]);

  assert.equal(res12.codigoProcedimento, '66600502');
  assert.equal(res12.sessoesExecucaoCount, 12);
  assert.equal(res12.quantidadeAutorizada, 12);
  assert.equal(res12.numeroGuia, '249754818');
  assert.equal(res12.prestador?.numeroConselho, '61996');
  console.log('✓ [PASSOU] Teste 3: Layout elástico multi-página (1 vs 12 sessões) preserva todos os blocos');
}

// TESTE 4: Fallbacks (Guia Principal vazia -> Box 7; Tabela Execução vazia -> Box 25)
{
  const headerFallback = buildCabecalhoTivitaItens({
    numeroGuiaPrincipal: '',
    numeroGuiaOperadora: '99887766',
    codigoSolic: '66601070',
    qtdeAutoriz: '6',
    uf: '[33] Rio de Janeiro',
    conselho: '[09] Conselho Regional de Psicologia (CRP)',
    numeroConselho: '12345',
    cbo: '251510',
  });
  const resFallback = parseGuiaSadtDeItens(headerFallback);

  assert.equal(resFallback.numeroGuia, '99887766');
  assert.equal(resFallback.codigoProcedimento, '66601070');
  assert.equal(resFallback.quantidadeAutorizada, 6);
  assert.equal(resFallback.prestador?.uf, 'RJ');
  assert.equal(resFallback.prestador?.orgaoClasse, 'CRP');
  console.log('✓ [PASSOU] Teste 4: Fallbacks de Nº da Guia (Box 7) e Código do Procedimento (Box 25)');
}

// TESTE 5: Conciliação com cadastros existentes e sugestão automática de Prestador não cadastrado
{
  const headerItens = buildCabecalhoTivitaItens();
  const { itens: execItens } = buildExecucaoTabelaItens([
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD, Independente Do Método', qtde: '2' },
  ]);
  const extraido = parseGuiaSadtDeItens([...headerItens, ...execItens]);

  const conveniosMock: Convenio[] = [
    {
      id: 'conv-1',
      nome: 'SULAMÉRICA',
      codigoAns: '006246',
      portalUrl: 'https://portal.sulamerica.com.br',
      alertaAnaliseDiasPadrao: 7,
    },
  ];

  const pacientesMock = [
    {
      id: 'pac-teo',
      nome: 'Téo Rodrigues Cuoghi',
      carteirinhaAtual: '58288888488811410107',
      convenioPrincipalNome: 'SULAMÉRICA',
    },
  ];

  const prestadoresSemSolicitante: Prestador[] = [
    {
      id: 'pres-1',
      nome: 'Bianca Karoliny Almeida de Sousa',
      titulo: 'CRFa 24582',
      cbo: '223810',
      crmOuCrp: '24582',
      orgaoClasse: 'CRFa',
      uf: 'SP',
      especialidade: 'Fonoaudiologia',
      pastaAtribuida: 'Mefisa I',
      ativo: true,
      tipo: 'EQUIPE_INTERNA',
    },
  ];

  // 5a) Prestador não registrado -> gera prestadorSugeridoCadastro pronto para adicionar automaticamente
  const conc1 = conciliarGuiaPdfComCadastros(extraido, {
    pacientes: pacientesMock,
    procedimentos: PROCEDIMENTOS_INICIAIS,
    prestadores: prestadoresSemSolicitante,
    convenios: conveniosMock,
  });

  assert.equal(conc1.pacienteEncontrado?.id, 'pac-teo');
  assert.equal(conc1.operadoraEncontrada, 'SULAMÉRICA');
  assert.equal(conc1.procedimentoEncontrado?.codigo, '66600499');
  assert.equal(conc1.procedimentoEncontrado?.descricao, 'Fonoaudiologia ABA');
  assert.equal(conc1.prestadorEncontrado, null);
  assert.ok(conc1.prestadorSugeridoCadastro, 'Deve gerar sugestão de cadastro para prestador ausente');
  assert.equal(conc1.prestadorSugeridoCadastro?.nome, 'Heloisa Brunow Ventura Di Nubila');
  assert.equal(conc1.prestadorSugeridoCadastro?.crmOuCrp, '61996');
  assert.equal(conc1.prestadorSugeridoCadastro?.orgaoClasse, 'CRM');
  assert.equal(conc1.prestadorSugeridoCadastro?.uf, 'SP');
  assert.equal(conc1.prestadorSugeridoCadastro?.cbo, '225112');
  assert.equal(conc1.prestadorSugeridoCadastro?.tipo, 'PRESTADOR');

  // 5b) Prestador já registrado por CRM + UF -> vincula automaticamente sem sugestão de duplicar
  const prestadoresComSolicitante: Prestador[] = [
    ...prestadoresSemSolicitante,
    {
      id: 'pres-heloisa',
      nome: 'Dra. Heloisa Brunow Ventura Di Nubila',
      titulo: 'CRM 61996/SP',
      cbo: '225112',
      crmOuCrp: '61996',
      orgaoClasse: 'CRM',
      uf: 'SP',
      especialidade: 'Médico Solicitante',
      pastaAtribuida: 'Solicitante Externo (Guia PDF)',
      ativo: true,
      tipo: 'PRESTADOR',
    },
  ];

  const conc2 = conciliarGuiaPdfComCadastros(extraido, {
    pacientes: pacientesMock,
    procedimentos: PROCEDIMENTOS_INICIAIS,
    prestadores: prestadoresComSolicitante,
    convenios: conveniosMock,
  });

  assert.equal(conc2.prestadorEncontrado?.id, 'pres-heloisa');
  assert.equal(conc2.prestadorSugeridoCadastro, null);
  assert.equal(conc2.prestadorSugeridoAtualizacao, null);
  console.log('✓ [PASSOU] Teste 5: Conciliação completa com Paciente, Procedimento e Prestador');
}

// TESTE 6: Detecção de informações novas ou divergentes (CRM, CBO, UF) em prestador já registrado
{
  const headerItens = buildCabecalhoTivitaItens();
  const { itens: execItens } = buildExecucaoTabelaItens([
    { codigo: '66600499', descricao: 'SESSÃO FONOAUDIOLOGIA TEA/TGD', qtde: '2' },
  ]);
  const extraido = parseGuiaSadtDeItens([...headerItens, ...execItens]);
  const conveniosMock: Convenio[] = [
    {
      id: 'conv-1',
      nome: 'SULAMÉRICA',
      codigoAns: '006246',
      portalUrl: 'https://portal.sulamerica.com.br',
      alertaAnaliseDiasPadrao: 7,
    },
  ];

  // 6a) Prestador com CRM igual, mas CBO ausente e UF vazia ("sem registro")
  const prestadorSemCboUf: Prestador = {
    id: 'pres-sem-dados',
    nome: 'Heloisa Brunow Ventura Di Nubila',
    titulo: 'CRM 61996',
    cbo: '',
    crmOuCrp: '61996',
    orgaoClasse: 'CRM',
    uf: '',
    especialidade: 'Médico Solicitante',
    pastaAtribuida: 'Solicitante Externo',
    ativo: true,
    tipo: 'PRESTADOR',
  };

  const resSemDados = conciliarGuiaPdfComCadastros(extraido, {
    pacientes: [],
    procedimentos: PROCEDIMENTOS_INICIAIS,
    prestadores: [prestadorSemCboUf],
    convenios: conveniosMock,
  });

  assert.equal(resSemDados.prestadorEncontrado?.id, 'pres-sem-dados');
  assert.ok(resSemDados.prestadorSugeridoAtualizacao);
  assert.equal(resSemDados.prestadorSugeridoAtualizacao?.cbo, '225112');
  assert.equal(resSemDados.prestadorSugeridoAtualizacao?.uf, 'SP');
  assert.deepEqual(
    resSemDados.prestadorSugeridoAtualizacao?.divergencias.map((d) => d.campo).sort(),
    ['cbo', 'uf']
  );

  // 6b) Prestador vinculado por nome com CRM placeholder, UF divergente (RJ vs SP) e CBO diferente
  const prestadorDivergente: Prestador = {
    id: 'pres-divergente',
    nome: 'Dra. Heloisa Brunow Ventura Di Nubila',
    titulo: 'Solicitante',
    cbo: '225125',
    crmOuCrp: 'Sem registro',
    orgaoClasse: 'CRM',
    uf: 'RJ',
    especialidade: 'Médico Solicitante',
    pastaAtribuida: 'Solicitante Externo',
    ativo: true,
    tipo: 'PRESTADOR',
  };

  const resDivergente = conciliarGuiaPdfComCadastros(extraido, {
    pacientes: [],
    procedimentos: PROCEDIMENTOS_INICIAIS,
    prestadores: [prestadorDivergente],
    convenios: conveniosMock,
  });

  assert.equal(resDivergente.prestadorEncontrado?.id, 'pres-divergente');
  assert.ok(resDivergente.prestadorSugeridoAtualizacao);
  assert.equal(resDivergente.prestadorSugeridoAtualizacao?.crmOuCrp, '61996');
  assert.equal(resDivergente.prestadorSugeridoAtualizacao?.uf, 'SP');
  assert.equal(resDivergente.prestadorSugeridoAtualizacao?.cbo, '225112');
  const divCrm = resDivergente.prestadorSugeridoAtualizacao?.divergencias.find((d) => d.campo === 'crmOuCrp');
  assert.equal(divCrm?.valorAtual, '');
  assert.equal(divCrm?.valorPdf, '61996');
  console.log('✓ [PASSOU] Teste 6: Detecta CRM, CBO e UF ausentes ou divergentes no prestador vinculado');
}

// TESTE 7: PDF sem UF informada não gera falsa divergência contra prestador de outro estado (RJ)
{
  const headerSemUf = buildCabecalhoTivitaItens({ uf: '' });
  const extraidoSemUf = parseGuiaSadtDeItens(headerSemUf);
  assert.equal(extraidoSemUf.prestador?.uf, undefined);

  const prestadorRj: Prestador = {
    id: 'pres-rj',
    nome: 'Heloisa Brunow Ventura Di Nubila',
    titulo: 'CRM 61996/RJ',
    cbo: '225112',
    crmOuCrp: '61996',
    orgaoClasse: 'CRM',
    uf: 'RJ',
    especialidade: 'Médico Solicitante',
    pastaAtribuida: 'Solicitante Externo',
    ativo: true,
    tipo: 'PRESTADOR',
  };

  const divSemUf = detectarDivergenciasPrestadorPdf(prestadorRj, extraidoSemUf.prestador);
  assert.equal(divSemUf, null);
  console.log('✓ [PASSOU] Teste 7: PDF sem UF não acusa falsa divergência em prestador cadastrado');
}

// TESTE 8: PDF com duas folhas de guia quase idênticas (ou distintas) lê SOMENTE a 1ª folha
{
  const folha1Cab = buildCabecalhoTivitaItens({
    page: 1,
    numeroGuiaPrincipal: '111111111',
    senha: 'SENHA-FOLHA-1',
    validadeSenha: '',
    qtdeAutoriz: '',
    qtdeSolic: '',
    pacienteNome: 'Paciente Primeira Folha',
  });
  // Simula 2 linhas de execução na folha 1 SEM bloco 48+ no rodapé (caso mais crítico onde poderia vazar para a folha 2)
  const folha1Exec: PdfTextItem[] = [
    item('Dados da Execução / Procedimentos e Exames Realizados', 18, 313, 220, 1),
    item('36-Data', 18, 325, 28, 1),
    item('40-Código do Procedimento', 182, 325, 100, 1),
    item('41-Descrição', 282, 325, 56, 1),
    item('42-Qtde.', 510, 325, 32, 1),
    item('66600499', 182, 337, 42, 1),
    item('SESSÃO FONOAUDIOLOGIA TEA/TGD', 282, 337, 190, 1),
    item('2', 510, 337, 10, 1),
    item('66600499', 182, 349, 42, 1),
    item('SESSÃO FONOAUDIOLOGIA TEA/TGD', 282, 349, 190, 1),
    item('2', 510, 349, 10, 1),
  ];

  // Folha 2: guia quase idêntica (com outro número de guia/senha e mais execuções)
  const folha2Cab = buildCabecalhoTivitaItens({
    page: 2,
    numeroGuiaPrincipal: '222222222',
    senha: 'SENHA-FOLHA-2',
    validadeSenha: '31/12/2027',
    qtdeAutoriz: '20',
    pacienteNome: 'Paciente Primeira Folha',
  });
  const { itens: folha2Exec } = buildExecucaoTabelaItens([
    { codigo: '66600480', descricao: 'SESSÃO PSICOLOGIA TEA/TGD', qtde: '5', page: 2, top: 337 },
    { codigo: '66600480', descricao: 'SESSÃO PSICOLOGIA TEA/TGD', qtde: '5', page: 2, top: 349 },
  ]);

  const isolamento = filtrarItensPrimeiraFolhaGuia([
    ...folha1Cab,
    ...folha1Exec,
    ...folha2Cab,
    ...folha2Exec,
  ]);
  assert.equal(isolamento.totalPaginasPdf, 2);
  assert.equal(isolamento.folhasGuiaDetectadas, 2);
  assert.equal(isolamento.somentePrimeiraFolhaAplicada, true);
  assert.ok(isolamento.itens.every((it) => it.page === 1));

  const extraido = parseGuiaSadtDeItens([
    ...folha1Cab,
    ...folha1Exec,
    ...folha2Cab,
    ...folha2Exec,
  ]);
  assert.equal(extraido.somentePrimeiraFolhaAplicada, true);
  assert.equal(extraido.folhasGuiaDetectadas, 2);
  assert.equal(extraido.numeroGuia, '111111111');
  assert.equal(extraido.senha, 'SENHA-FOLHA-1');
  // Garante que não vazou validade nem somou sessões da folha 2
  assert.equal(extraido.dataValidadeSenha, undefined);
  assert.equal(extraido.sessoesExecucaoCount, 2);
  assert.equal(extraido.quantidadeAutorizada, 4);
  assert.equal(extraido.codigoProcedimento, '66600499');
  console.log('✓ [PASSOU] Teste 8: PDF com duas folhas de guia isola e escaneia somente a 1ª folha');
}

// TESTE 9: Guia única de 2 páginas com banner compacto repetido no topo da página 2 NÃO é cortada
{
  const cab1 = buildCabecalhoTivitaItens({ page: 1, qtdeAutoriz: '' });
  const rowsPg1 = Array.from({ length: 4 }, (_, i) => ({
    codigo: '66600502',
    descricao: 'SESSÃO TERAPIA OCUPACIONAL TEA/TGD',
    qtde: '1',
    page: 1,
    top: 337 + i * 12,
  }));
  const bannerCompactoPg2 = [
    item('GUIA DE SERVIÇO PROFISSIONAL / SERVIÇO AUXILIAR DE DIAGNÓSTICO E TERAPIA - SP/SADT', 110, 18, 360, 2),
    item('1-Registro ANS', 18, 30, 62, 2),
    item('3-Nº da Guia Principal', 92, 30, 95, 2),
    item('36-Data', 18, 52, 28, 2),
    item('40-Código do Procedimento', 182, 52, 100, 2),
    item('41-Descrição', 282, 52, 56, 2),
    item('42-Qtde.', 510, 52, 32, 2),
  ];
  const rowsPg2 = Array.from({ length: 3 }, (_, i) => ({
    codigo: '66600502',
    descricao: 'SESSÃO TERAPIA OCUPACIONAL TEA/TGD',
    qtde: '1',
    page: 2,
    top: 64 + i * 12,
  }));
  const { itens: execItens } = buildExecucaoTabelaItens([...rowsPg1, ...rowsPg2], 325, true);

  const res = parseGuiaSadtDeItens([...cab1, ...execItens, ...bannerCompactoPg2]);
  assert.equal(res.somentePrimeiraFolhaAplicada, false);
  assert.equal(res.folhasGuiaDetectadas, 1);
  assert.equal(res.sessoesExecucaoCount, 7);
  assert.equal(res.quantidadeAutorizada, 7);
  console.log('✓ [PASSOU] Teste 9: Guia única multi-página com banner compacto repetido preserva continuação');
}

console.log('\n🎉 TODOS OS TESTES DO ESCANEADOR DE GUIAS PDF PASSARAM!');
