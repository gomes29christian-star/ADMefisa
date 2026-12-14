import { Convenio, Prestador } from '../types/clinic';
import { ProcedimentoCompleto } from './procedimentosService';
import { sanitizarCbo } from './businessRules';
import { isRegistroPlaceholder } from './prestadoresRecoveryService';

export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
  page: number;
  pageHeight: number;
  /** Coordenada vertical crescente de cima para baixo (pageHeight - y) */
  top: number;
}

export interface DadosGuiaPdfExtraidos {
  operadoraNome?: string;
  registroAns?: string;
  numeroGuia?: string;
  numeroGuiaPrestador?: string;
  dataAutorizacao?: string; // YYYY-MM-DD
  senha?: string;
  dataValidadeSenha?: string; // YYYY-MM-DD
  dataSolicitacao?: string; // YYYY-MM-DD
  carteirinha?: string;
  pacienteNome?: string;
  indicacaoClinica?: string;
  codigoProcedimento?: string;
  procedimentoDescricao?: string;
  quantidadeAutorizada?: number;
  prestador?: {
    nome?: string;
    orgaoClasse?: 'CRM' | 'CRP' | 'CREFITO' | 'CRFa' | 'Outro';
    conselhoRaw?: string;
    numeroConselho?: string;
    uf?: string;
    cbo?: string;
  };
  sessoesExecucaoCount?: number;
  datasExecucao?: string[];
  totalPaginasPdf?: number;
  folhasGuiaDetectadas?: number;
  somentePrimeiraFolhaAplicada?: boolean;
  camposIdentificados: string[];
  textoBruto?: string;
}

export interface ResultadoIsolamentoPrimeiraFolha {
  itens: PdfTextItem[];
  totalPaginasPdf: number;
  folhasGuiaDetectadas: number;
  somentePrimeiraFolhaAplicada: boolean;
}

export interface PrestadorSugeridoCadastro {
  nome: string;
  titulo: string;
  cbo: string;
  crmOuCrp: string;
  orgaoClasse: 'CRM' | 'CRP' | 'CREFITO' | 'CRFa' | 'Outro';
  uf: string;
  especialidade: string;
  pastaAtribuida: string;
  ativo: boolean;
  tipo: 'PRESTADOR';
}

export interface CampoDivergentePrestadorPdf {
  campo: 'crmOuCrp' | 'orgaoClasse' | 'uf' | 'cbo';
  label: string;
  valorAtual: string;
  valorPdf: string;
}

export interface PrestadorSugeridoAtualizacao {
  prestadorId: string;
  prestadorNome: string;
  orgaoClasse: 'CRM' | 'CRP' | 'CREFITO' | 'CRFa' | 'Outro';
  crmOuCrp: string;
  uf: string;
  cbo: string;
  divergencias: CampoDivergentePrestadorPdf[];
}

export interface ResultadoConciliacaoGuiaPdf {
  extraido: DadosGuiaPdfExtraidos;
  pacienteEncontrado: any | null;
  operadoraEncontrada: string | null;
  procedimentoEncontrado: ProcedimentoCompleto | null;
  prestadorEncontrado: Prestador | null;
  prestadorSugeridoCadastro: PrestadorSugeridoCadastro | null;
  prestadorSugeridoAtualizacao: PrestadorSugeridoAtualizacao | null;
}

const IBGE_UF_MAP: Record<string, string> = {
  '11': 'RO',
  '12': 'AC',
  '13': 'AM',
  '14': 'RR',
  '15': 'PA',
  '16': 'AP',
  '17': 'TO',
  '21': 'MA',
  '22': 'PI',
  '23': 'CE',
  '24': 'RN',
  '25': 'PB',
  '26': 'PE',
  '27': 'AL',
  '28': 'SE',
  '29': 'BA',
  '31': 'MG',
  '32': 'ES',
  '33': 'RJ',
  '35': 'SP',
  '41': 'PR',
  '42': 'SC',
  '43': 'RS',
  '50': 'MS',
  '51': 'MT',
  '52': 'GO',
  '53': 'DF',
};

const ESTADOS_NOME_UF: Record<string, string> = {
  'acre': 'AC',
  'alagoas': 'AL',
  'amapa': 'AP',
  'amazonas': 'AM',
  'bahia': 'BA',
  'ceara': 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  'goias': 'GO',
  'maranhao': 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  'para': 'PA',
  'paraiba': 'PB',
  'parana': 'PR',
  'pernambuco': 'PE',
  'piaui': 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  'rondonia': 'RO',
  'roraima': 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  'sergipe': 'SE',
  'tocantins': 'TO',
};

export function normalizarTextoComparacaoPdf(valor?: string): string {
  return (valor || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function converterDataBrParaIsoPdf(valor?: string): string | undefined {
  if (!valor) return undefined;
  const match = valor.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  if (!match) return undefined;
  const [, dd, mm, yyyy] = match;
  const d = parseInt(dd, 10);
  const m = parseInt(mm, 10);
  if (d < 1 || d > 31 || m < 1 || m > 12) return undefined;
  return `${yyyy}-${mm}-${dd}`;
}

export function extrairUfDeCampoTiss(valor?: string): string | undefined {
  if (!valor) return undefined;
  const trimmed = valor.trim();
  if (!trimmed) return undefined;

  // Ex: "[35] São Paulo" ou "35"
  const ibgeMatch = trimmed.match(/\[?(\d{2})\]?/);
  if (ibgeMatch && IBGE_UF_MAP[ibgeMatch[1]]) {
    return IBGE_UF_MAP[ibgeMatch[1]];
  }

  // Sigla direta de 2 letras (ex: "SP")
  const ufSigla = trimmed.match(/\b(AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\b/i);
  if (ufSigla) {
    return ufSigla[1].toUpperCase();
  }

  // Nome do estado por extenso
  const norm = normalizarTextoComparacaoPdf(trimmed);
  for (const [nome, sigla] of Object.entries(ESTADOS_NOME_UF)) {
    if (norm.includes(nome)) return sigla;
  }

  return undefined;
}

export function extrairConselhoDeCampoTiss(valor?: string): {
  orgaoClasse: 'CRM' | 'CRP' | 'CREFITO' | 'CRFa' | 'Outro';
  especialidadeSugerida: string;
} {
  const norm = normalizarTextoComparacaoPdf(valor);
  if (!norm) return { orgaoClasse: 'CRM', especialidadeSugerida: 'Medicina / Solicitante' };

  if (norm.includes('crm') || /\b0?6\b/.test(norm) || norm.includes('medicina')) {
    return { orgaoClasse: 'CRM', especialidadeSugerida: 'Médico Solicitante' };
  }
  if (norm.includes('crp') || /\b0?9\b/.test(norm) || norm.includes('psicologia')) {
    return { orgaoClasse: 'CRP', especialidadeSugerida: 'Psicologia' };
  }
  if (norm.includes('crfa') || /\b0?4\b/.test(norm) || norm.includes('fonoaudiologia')) {
    return { orgaoClasse: 'CRFa', especialidadeSugerida: 'Fonoaudiologia' };
  }
  if (norm.includes('crefito') || /\b0?5\b/.test(norm) || norm.includes('fisioterapia') || norm.includes('terapia ocupacional')) {
    return { orgaoClasse: 'CREFITO', especialidadeSugerida: 'Fisioterapia / Terapia Ocupacional' };
  }

  return { orgaoClasse: 'Outro', especialidadeSugerida: 'Profissional Solicitante' };
}

interface LinhaVisual {
  page: number;
  top: number;
  itens: PdfTextItem[];
  texto: string;
}

interface AnchorLabel {
  id: string;
  numero?: number;
  label: string;
  xStart: number;
  xEnd: number;
  top: number;
  page: number;
  lineIdx: number;
}

const REGEX_PREFIXO_CAMPO_TISS = /(?:^|\s)(\d{1,2})\s*-\s*(?=[A-ZÀ-Úa-zà-ú])/g;

function agruparItensEmLinhas(itens: PdfTextItem[]): LinhaVisual[] {
  if (!itens.length) return [];

  const ordenados = [...itens]
    .filter((it) => it.str && it.str.trim().length > 0)
    .sort((a, b) => {
      if (a.page !== b.page) return a.page - b.page;
      if (Math.abs(a.top - b.top) > 3.5) return a.top - b.top;
      return a.x - b.x;
    });

  const linhas: LinhaVisual[] = [];
  for (const item of ordenados) {
    const ultima = linhas[linhas.length - 1];
    if (ultima && ultima.page === item.page && Math.abs(ultima.top - item.top) <= 3.8) {
      ultima.itens.push(item);
      ultima.top = (ultima.top * (ultima.itens.length - 1) + item.top) / ultima.itens.length;
    } else {
      linhas.push({
        page: item.page,
        top: item.top,
        itens: [item],
        texto: '',
      });
    }
  }

  for (const linha of linhas) {
    linha.itens.sort((a, b) => a.x - b.x);
    linha.texto = linha.itens.map((it) => it.str.trim()).join(' ').replace(/\s+/g, ' ').trim();
  }

  return linhas;
}

function extrairAnchorsDaLinha(linha: LinhaVisual, lineIdx: number): AnchorLabel[] {
  const anchors: AnchorLabel[] = [];

  // Reconstroi segmentos contíguos horizontalmente dentro da linha mantendo X aproximado por caractere
  interface Segmento {
    text: string;
    xStart: number;
    xEnd: number;
  }

  const segmentos: Segmento[] = [];
  for (const it of linha.itens) {
    const txt = it.str.trim();
    if (!txt) continue;
    const width = it.width > 0 ? it.width : Math.max(8, txt.length * 4.5);
    const prev = segmentos[segmentos.length - 1];
    const gap = prev ? it.x - prev.xEnd : 999;

    const ehInicioNovoCampoTiss = /^\d{1,2}\s*-\s*(?:[A-ZÀ-Ú]|$)/.test(txt);

    // Junta pedaços muito próximos da MESMA célula/rótulo (ex: "3-Nº", "da", "Guia", "Principal"),
    // mas nunca mescla quando o item já inicia um novo campo numerado TISS (ex: "40-Código" após "39-Tabela")
    if (prev && !ehInicioNovoCampoTiss && gap >= -2 && gap <= 8) {
      prev.text = `${prev.text} ${txt}`;
      prev.xEnd = Math.max(prev.xEnd, it.x + width);
    } else {
      segmentos.push({
        text: txt,
        xStart: it.x,
        xEnd: it.x + width,
      });
    }
  }

  // Em layouts TISS, múltiplos rótulos podem tocar sem espaço (ex: "36-Data37-Hora Inicial40-Código...")
  for (const seg of segmentos) {
    const matches: Array<{ index: number; num: number }> = [];
    // Detecta "<num>-" mesmo quando colado após letra anterior ("36-Data37-Hora")
    const rxColado = /(?:^|(?<=[^0-9]))(\d{1,2})\s*-\s*(?=[A-ZÀ-Ú])/g;
    let m: RegExpExecArray | null;
    while ((m = rxColado.exec(seg.text)) !== null) {
      const num = parseInt(m[1], 10);
      if (num >= 1 && num <= 99) {
        matches.push({ index: m.index, num });
      }
    }

    if (matches.length === 0) continue;

    const totalChars = Math.max(1, seg.text.length);
    const totalWidth = Math.max(10, seg.xEnd - seg.xStart);

    for (let i = 0; i < matches.length; i++) {
      const startIdx = matches[i].index;
      const endIdx = i + 1 < matches.length ? matches[i + 1].index : totalChars;
      const subText = seg.text.slice(startIdx, endIdx).trim();
      const propStart = seg.xStart + (startIdx / totalChars) * totalWidth;
      const propEnd = seg.xStart + (endIdx / totalChars) * totalWidth;

      anchors.push({
        id: `${matches[i].num}-${lineIdx}-${i}`,
        numero: matches[i].num,
        label: subText,
        xStart: propStart,
        xEnd: propEnd,
        top: linha.top,
        page: linha.page,
        lineIdx,
      });
    }
  }

  anchors.sort((a, b) => a.xStart - b.xStart);

  // Define o limite direito de cada coluna até o início do próximo rótulo na mesma linha
  for (let i = 0; i < anchors.length; i++) {
    if (i + 1 < anchors.length) {
      anchors[i].xEnd = Math.max(anchors[i].xEnd, anchors[i + 1].xStart - 2);
    } else {
      anchors[i].xEnd = 9999;
    }
  }

  return anchors;
}

function limparPrefixosNumerados(texto: string): string {
  return texto
    .replace(REGEX_PREFIXO_CAMPO_TISS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Busca o valor imediatamente abaixo de uma âncora TISS identificada pelo número e/ou trecho de título.
 */
function lerValorAbaixoDaAncora(
  linhas: LinhaVisual[],
  anchorsPorLinha: AnchorLabel[][],
  numeroCampo: number,
  palavrasChaveLabel: string[],
  maxLinhasAbaixo = 2
): string | undefined {
  const palavrasNorm = palavrasChaveLabel.map((p) => normalizarTextoComparacaoPdf(p));

  for (let li = 0; li < anchorsPorLinha.length; li++) {
    const anchors = anchorsPorLinha[li];
    const alvo = anchors.find((anc) => {
      if (anc.numero !== numeroCampo) return false;
      if (palavrasNorm.length === 0) return true;
      const lblNorm = normalizarTextoComparacaoPdf(anc.label);
      return palavrasNorm.some((kw) => lblNorm.includes(kw));
    });

    if (!alvo) continue;

    // Primeiro verifica se o valor não veio na mesma célula (ex: "4-Data da Autorização 07/12/2026")
    const linhaAtual = linhas[li];
    const partesNaMesmaColuna: string[] = [];

    for (let offset = 1; offset <= maxLinhasAbaixo && li + offset < linhas.length; offset++) {
      const linhaSeg = linhas[li + offset];
      if (linhaSeg.page !== alvo.page) break;
      if (linhaSeg.top - alvo.top > 30) break;

      // Se a próxima linha já é outra linha de rótulos TISS ou título de seção, interrompe
      const temAncorasNaLinha = anchorsPorLinha[li + offset].length > 0;
      const linhaNorm = normalizarTextoComparacaoPdf(linhaSeg.texto);
      const ehTituloSecao =
        linhaNorm.startsWith('dados d') ||
        linhaNorm.startsWith('identificacao d') ||
        linhaNorm.startsWith('observacao') ||
        linhaNorm.startsWith('assinatura');

      if (temAncorasNaLinha || ehTituloSecao) break;

      const itensDaCelula = linhaSeg.itens.filter((it) => {
        const itX = it.x;
        const itCenter = it.x + (it.width > 0 ? it.width / 2 : 4);
        return (
          (itX >= alvo.xStart - 4 && itX < alvo.xEnd - 1) ||
          (itCenter >= alvo.xStart - 2 && itCenter <= alvo.xEnd)
        );
      });

      if (itensDaCelula.length > 0) {
        partesNaMesmaColuna.push(itensDaCelula.map((i) => i.str.trim()).join(' '));
        // Em blocos TISS padrão de 1 linha de dados, já encontramos a linha imediatamente abaixo
        break;
      }
    }

    const resultado = partesNaMesmaColuna.join(' ').replace(/\s+/g, ' ').trim();
    if (resultado) return resultado;

    // Fallback: se o próprio texto do rótulo contiver o valor após ":"
    const depoisDoisPontos = linhaAtual.texto.split(':').slice(1).join(':').trim();
    if (depoisDoisPontos && anchors.length === 1) {
      return limparPrefixosNumerados(depoisDoisPontos);
    }
  }

  return undefined;
}

/**
 * Extrai todos os itens de texto posicionados de um arquivo PDF usando pdfjs-dist.
 */
export async function extrairItensTextoPdf(file: File): Promise<PdfTextItem[]> {
  const [pdfjsLib, workerModule] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);

  try {
    if (pdfjsLib.GlobalWorkerOptions) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = workerModule.default;
    }
  } catch {
    // fallback silencioso caso já configurado
  }

  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdfDoc = await loadingTask.promise;

  const todosItens: PdfTextItem[] = [];

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const viewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();

    for (const rawItem of textContent.items as any[]) {
      if (!rawItem || typeof rawItem.str !== 'string') continue;
      const str = rawItem.str;
      if (!str.trim()) continue;

      const transform = Array.isArray(rawItem.transform) ? rawItem.transform : [1, 0, 0, 1, 0, 0];
      const x = Number(transform[4] || 0);
      const y = Number(transform[5] || 0);
      const width = Number(rawItem.width || 0);
      const height = Number(rawItem.height || Math.abs(transform[3]) || 10);

      todosItens.push({
        str,
        x,
        y,
        width,
        height,
        page: p,
        pageHeight: viewport.height,
        top: viewport.height - y,
      });
    }
  }

  return todosItens;
}

/**
 * Detecta quando um PDF contém duas ou mais folhas/guias SP/SADT distintas (ex.: cópias quase idênticas
 * ou múltiplas guias no mesmo arquivo) e isola exclusivamente os itens da 1ª guia.
 * Preserva normalmente guias únicas elásticas que continuam a tabela "Dados da Execução" na página seguinte.
 */
export function filtrarItensPrimeiraFolhaGuia(itens: PdfTextItem[]): ResultadoIsolamentoPrimeiraFolha {
  const itensValidos = itens.filter((it) => it.str && it.str.trim().length > 0);
  if (itensValidos.length === 0) {
    return {
      itens: [],
      totalPaginasPdf: 0,
      folhasGuiaDetectadas: 0,
      somentePrimeiraFolhaAplicada: false,
    };
  }

  const itensPorPagina = new Map<number, PdfTextItem[]>();
  for (const it of itensValidos) {
    const pg = it.page || 1;
    const lista = itensPorPagina.get(pg);
    if (lista) {
      lista.push(it);
    } else {
      itensPorPagina.set(pg, [it]);
    }
  }

  const paginasOrdenadas = Array.from(itensPorPagina.keys()).sort((a, b) => a - b);
  const totalPaginasPdf = paginasOrdenadas.length;

  if (totalPaginasPdf <= 1) {
    return {
      itens: itensValidos,
      totalPaginasPdf,
      folhasGuiaDetectadas: 1,
      somentePrimeiraFolhaAplicada: false,
    };
  }

  const paginasInicioGuia: number[] = [];

  for (const pg of paginasOrdenadas) {
    const itensPg = itensPorPagina.get(pg) || [];
    const linhasPg = agruparItensEmLinhas(itensPg);
    const anchorsPg = linhasPg.flatMap((l, idx) => extrairAnchorsDaLinha(l, idx));

    const anchorsCabecalho1a28 = new Set<number>();
    const anchorsCorpoCabecalho8a28 = new Set<number>();

    for (const anc of anchorsPg) {
      if (anc.numero && anc.numero >= 1 && anc.numero <= 28) {
        anchorsCabecalho1a28.add(anc.numero);
        if (anc.numero >= 8) {
          anchorsCorpoCabecalho8a28.add(anc.numero);
        }
      }
    }

    const textoPgNorm = normalizarTextoComparacaoPdf(linhasPg.map((l) => l.texto).join(' '));
    let marcadoresSecao = 0;
    if (textoPgNorm.includes('guia de servico profissional')) marcadoresSecao += 1;
    if (textoPgNorm.includes('dados do beneficiario')) marcadoresSecao += 1;
    if (textoPgNorm.includes('dados do contratado solicitante')) marcadoresSecao += 1;
    if (textoPgNorm.includes('dados da solicitacao')) marcadoresSecao += 1;

    const ehInicioGuia =
      anchorsCorpoCabecalho8a28.size >= 2 ||
      anchorsCabecalho1a28.size >= 4 ||
      marcadoresSecao >= 2;

    if (ehInicioGuia) {
      paginasInicioGuia.push(pg);
    }
  }

  if (paginasInicioGuia.length >= 2) {
    const primeiraPaginaGuia = paginasInicioGuia[0];
    const segundaPaginaGuia = paginasInicioGuia[1];
    return {
      itens: itensValidos.filter((it) => it.page >= primeiraPaginaGuia && it.page < segundaPaginaGuia),
      totalPaginasPdf,
      folhasGuiaDetectadas: paginasInicioGuia.length,
      somentePrimeiraFolhaAplicada: true,
    };
  }

  return {
    itens: itensValidos,
    totalPaginasPdf,
    folhasGuiaDetectadas: 1,
    somentePrimeiraFolhaAplicada: false,
  };
}

/**
 * Interpreta uma lista de itens de texto com coordenadas (x, y) de uma Guia TISS SP/SADT.
 * Funciona independentemente da altura variável da tabela "Dados da Execução".
 */
export function parseGuiaSadtDeItens(itens: PdfTextItem[]): DadosGuiaPdfExtraidos {
  const isolamento = filtrarItensPrimeiraFolhaGuia(itens);
  const linhas = agruparItensEmLinhas(isolamento.itens);
  const anchorsPorLinha = linhas.map((l, idx) => extrairAnchorsDaLinha(l, idx));
  const textoBruto = linhas.map((l) => l.texto).join('\n');

  // 1. Registro ANS e Operadora
  const registroAnsRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 1, ['ans', 'registro']);
  const registroAnsMatch = registroAnsRaw?.match(/\b(\d{6})\b/) || textoBruto.match(/\b(006246)\b/);
  const registroAns = registroAnsMatch ? registroAnsMatch[1] : undefined;

  let operadoraNome: string | undefined;
  const textoNorm = normalizarTextoComparacaoPdf(textoBruto);
  if (textoNorm.includes('sulamerica') || registroAns === '006246') {
    operadoraNome = 'SULAMÉRICA';
  }

  // 2. Número da Guia Principal (Azul Escuro #7888b0) -> Fallback Box 7 -> Fallback Box 2
  const guiaPrincipalRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 3, ['guia principal', 'principal']);
  const guiaOperadoraRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 7, ['operadora', 'atribuido']);
  const guiaPrestadorRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 2, ['guia do prestador', 'prestador']);

  const limparNumeroGuia = (v?: string) => {
    if (!v) return undefined;
    const m = v.match(/[A-Z0-9-]{4,}/i);
    return m ? m[0].trim() : v.trim() || undefined;
  };

  const numeroGuia =
    limparNumeroGuia(guiaPrincipalRaw) ||
    limparNumeroGuia(guiaOperadoraRaw) ||
    limparNumeroGuia(guiaPrestadorRaw);
  const numeroGuiaPrestador = limparNumeroGuia(guiaPrestadorRaw);

  // 3. Data da Autorização (Marrom #c5b478)
  const dataAutRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 4, ['autorizacao', 'data']);
  const dataAutorizacao = converterDataBrParaIsoPdf(dataAutRaw);

  // 4. Senha (Verde musgo #a6be78)
  const senhaRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 5, ['senha']);
  const senha = senhaRaw ? senhaRaw.split(/\s+/)[0]?.trim() : undefined;

  // 5. Data de Validade da Senha (Lilás #a478ac)
  const validadeSenhaRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 6, ['validade']);
  const dataValidadeSenha = converterDataBrParaIsoPdf(validadeSenhaRaw);

  // 6. Carteirinha (Azul claro #78f8ff) & Nome do Beneficiário
  const carteirinhaRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 8, ['carteira']);
  const carteirinhaLimpa = carteirinhaRaw?.replace(/[^A-Za-z0-9]/g, '').trim();
  const carteirinha = carteirinhaLimpa && carteirinhaLimpa.length >= 4 ? carteirinhaLimpa : undefined;

  const pacienteNomeRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 10, ['nome']);
  const pacienteNome = pacienteNomeRaw ? pacienteNomeRaw.replace(/\s+/g, ' ').trim() : undefined;

  // 7. Dados do Prestador Solicitante (Laranja #ffa17a: boxes 15, 16, 17, 18, 19)
  const prestadorNomeRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 15, ['profissional solicitante', 'solicitante', 'nome']);
  const conselhoRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 16, ['conselho']);
  const numeroConselhoRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 17, ['numero do conselho', 'conselho']);
  const ufRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 18, ['uf']);
  const cboRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 19, ['cbo']);

  const conselhoInfo = extrairConselhoDeCampoTiss(conselhoRaw);
  const numeroConselhoLimpo = numeroConselhoRaw?.replace(/[^0-9A-Za-z/-]/g, '').trim();
  const ufExtraida = extrairUfDeCampoTiss(ufRaw);
  const cboLimpo = cboRaw?.replace(/\D/g, '').trim();

  // 8. Data da Solicitação (box 22) & Indicação Clínica (box 23)
  const dataSolicRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 22, ['solicitacao', 'data']);
  const dataSolicitacao = converterDataBrParaIsoPdf(dataSolicRaw);

  const indicacaoRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 23, ['indicacao', 'clinica']);
  const indicacaoClinica = indicacaoRaw?.trim() || undefined;

  // 9. Tabela de Solicitação (boxes 25, 26, 27, 28)
  const codSolRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 25, ['codigo', 'procedimento']);
  const descSolRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 26, ['descricao']);
  const qtdeSolicRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 27, ['solic']);
  const qtdeAutorizRaw = lerValorAbaixoDaAncora(linhas, anchorsPorLinha, 28, ['autoriz']);

  // 10. Tabela Elástica: Dados da Execução / Procedimentos e Exames Realizados (Verde #a8e7c1: boxes 36, 40, 41, 42)
  let codigoExecucao: string | undefined;
  let descricaoExecucao: string | undefined;
  let somaQtdeExecucao = 0;
  let sessoesExecucaoCount = 0;
  const datasExecucao: string[] = [];

  let linhaHeaderExecIdx = -1;
  let ancCodExec: AnchorLabel | undefined;
  let ancDescExec: AnchorLabel | undefined;
  let ancQtdeExec: AnchorLabel | undefined;
  let ancDataExec: AnchorLabel | undefined;

  for (let li = 0; li < anchorsPorLinha.length; li++) {
    const ancs = anchorsPorLinha[li];
    const cod40 = ancs.find((a) => a.numero === 40);
    if (cod40) {
      linhaHeaderExecIdx = li;
      ancCodExec = cod40;
      ancDescExec = ancs.find((a) => a.numero === 41);
      ancQtdeExec = ancs.find((a) => a.numero === 42);
      ancDataExec = ancs.find((a) => a.numero === 36);
      break;
    }
  }

  if (linhaHeaderExecIdx !== -1 && ancCodExec) {
    for (let li = linhaHeaderExecIdx + 1; li < linhas.length; li++) {
      const linha = linhas[li];
      const linhaNorm = normalizarTextoComparacaoPdf(linha.texto);

      // Condições de parada da tabela variável de Dados da Execução
      const ancsLinha = anchorsPorLinha[li];
      if (
        linhaNorm.includes('identificacao do(s) profissional') ||
        linhaNorm.includes('identificacao dos profissionais') ||
        linhaNorm.includes('data de realizacao de procedimentos') ||
        linhaNorm.includes('dados do beneficiario') ||
        linhaNorm.includes('dados do contratado solicitante') ||
        ancsLinha.some((a) => (a.numero ?? 0) >= 48)
      ) {
        break;
      }

      // Ignora eventual repetição de cabeçalho após quebra de página
      if (ancsLinha.some((a) => a.numero === 40)) continue;

      const lerColuna = (anc?: AnchorLabel): string => {
        if (!anc) return '';
        return linha.itens
          .filter((it) => {
            const center = it.x + (it.width > 0 ? it.width / 2 : 4);
            return (
              (it.x >= anc.xStart - 4 && it.x < anc.xEnd - 1) ||
              (center >= anc.xStart - 2 && center <= anc.xEnd)
            );
          })
          .map((i) => i.str.trim())
          .join(' ')
          .trim();
      };

      const codCel = lerColuna(ancCodExec).replace(/\D/g, '');
      const descCel = lerColuna(ancDescExec);
      const qtdeCel = lerColuna(ancQtdeExec);
      const dataCel = lerColuna(ancDataExec);

      if (codCel.length >= 6) {
        sessoesExecucaoCount += 1;
        if (!codigoExecucao) codigoExecucao = codCel;
        if (!descricaoExecucao && descCel) descricaoExecucao = descCel;

        const qtdeNum = parseInt(qtdeCel.replace(/\D/g, ''), 10);
        if (!isNaN(qtdeNum) && qtdeNum > 0) {
          somaQtdeExecucao += qtdeNum;
        }
        const dtIso = converterDataBrParaIsoPdf(dataCel);
        if (dtIso) datasExecucao.push(dtIso);
      }
    }
  }

  const codigoSolicLimpo = codSolRaw?.replace(/\D/g, '').trim();
  const codigoProcedimento =
    codigoExecucao || (codigoSolicLimpo && codigoSolicLimpo.length >= 6 ? codigoSolicLimpo : undefined);
  const procedimentoDescricao = descricaoExecucao || descSolRaw?.trim() || undefined;

  const parseIntPositivo = (raw?: string): number | undefined => {
    if (!raw) return undefined;
    const n = parseInt(raw.replace(/\D/g, ''), 10);
    return !isNaN(n) && n > 0 ? n : undefined;
  };

  const quantidadeAutorizada =
    parseIntPositivo(qtdeAutorizRaw) ||
    (somaQtdeExecucao > 0 ? somaQtdeExecucao : undefined) ||
    parseIntPositivo(qtdeSolicRaw);

  const prestadorData =
    prestadorNomeRaw || numeroConselhoLimpo || ufExtraida || cboLimpo
      ? {
          nome: prestadorNomeRaw,
          orgaoClasse: conselhoInfo.orgaoClasse,
          conselhoRaw,
          numeroConselho: numeroConselhoLimpo,
          uf: ufExtraida,
          cbo: cboLimpo,
        }
      : undefined;

  const camposIdentificados: string[] = [];
  if (numeroGuia) camposIdentificados.push('Número da Guia');
  if (dataAutorizacao) camposIdentificados.push('Data da Autorização');
  if (senha) camposIdentificados.push('Senha');
  if (dataValidadeSenha) camposIdentificados.push('Validade da Senha');
  if (carteirinha) camposIdentificados.push('Carteirinha');
  if (pacienteNome) camposIdentificados.push('Paciente');
  if (codigoProcedimento || procedimentoDescricao) camposIdentificados.push('Procedimento');
  if (prestadorData?.nome) camposIdentificados.push('Prestador');
  if (quantidadeAutorizada) camposIdentificados.push('Quantidade');

  // Fallback textual caso o PDF tenha sido gerado sem coordenadas separadas
  if (camposIdentificados.length < 3 && textoBruto) {
    return mesclarComFallbackTexto(
      {
        operadoraNome,
        registroAns,
        numeroGuia,
        numeroGuiaPrestador,
        dataAutorizacao,
        senha,
        dataValidadeSenha,
        dataSolicitacao,
        carteirinha,
        pacienteNome,
        indicacaoClinica,
        codigoProcedimento,
        procedimentoDescricao,
        quantidadeAutorizada,
        prestador: prestadorData,
        sessoesExecucaoCount: sessoesExecucaoCount || undefined,
        datasExecucao: datasExecucao.length > 0 ? datasExecucao : undefined,
        totalPaginasPdf: isolamento.totalPaginasPdf,
        folhasGuiaDetectadas: isolamento.folhasGuiaDetectadas,
        somentePrimeiraFolhaAplicada: isolamento.somentePrimeiraFolhaAplicada,
        camposIdentificados,
        textoBruto,
      },
      textoBruto
    );
  }

  return {
    operadoraNome,
    registroAns,
    numeroGuia,
    numeroGuiaPrestador,
    dataAutorizacao,
    senha,
    dataValidadeSenha,
    dataSolicitacao,
    carteirinha,
    pacienteNome,
    indicacaoClinica,
    codigoProcedimento,
    procedimentoDescricao,
    quantidadeAutorizada,
    prestador: prestadorData,
    sessoesExecucaoCount: sessoesExecucaoCount || undefined,
    datasExecucao: datasExecucao.length > 0 ? datasExecucao : undefined,
    totalPaginasPdf: isolamento.totalPaginasPdf,
    folhasGuiaDetectadas: isolamento.folhasGuiaDetectadas,
    somentePrimeiraFolhaAplicada: isolamento.somentePrimeiraFolhaAplicada,
    camposIdentificados,
    textoBruto,
  };
}

function mesclarComFallbackTexto(base: DadosGuiaPdfExtraidos, texto: string): DadosGuiaPdfExtraidos {
  const resultado = { ...base };
  const linhasTexto = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  for (let i = 0; i < linhasTexto.length; i++) {
    const l = linhasTexto[i];
    const prox = linhasTexto[i + 1] || '';

    if (!resultado.carteirinha && /8\s*-\s*n[uú]mero da carteira/i.test(l)) {
      const m = prox.match(/\b(\d{10,25})\b/);
      if (m) resultado.carteirinha = m[1];
    }
    if (!resultado.numeroGuia && /3\s*-\s*n[º°o]?\s*da guia principal/i.test(l)) {
      const m = prox.match(/\b(\d{6,15})\b/);
      if (m) resultado.numeroGuia = m[1];
    }
    if (!resultado.codigoProcedimento && /40\s*-\s*c[óo]digo do procedimento/i.test(l)) {
      const m = prox.match(/\b(\d{8})\b/);
      if (m) resultado.codigoProcedimento = m[1];
    }
  }

  const novosCampos = new Set(resultado.camposIdentificados);
  if (resultado.numeroGuia) novosCampos.add('Número da Guia');
  if (resultado.carteirinha) novosCampos.add('Carteirinha');
  if (resultado.codigoProcedimento) novosCampos.add('Procedimento');
  resultado.camposIdentificados = Array.from(novosCampos);

  return resultado;
}

/**
 * Concilia os dados extraídos da Guia PDF com os cadastros atuais de Pacientes, Operadoras,
 * Procedimentos e Prestadores. Gera sugestão automática de cadastro caso o Prestador não exista.
 */
export function conciliarGuiaPdfComCadastros(
  extraido: DadosGuiaPdfExtraidos,
  deps: {
    pacientes: any[];
    procedimentos: ProcedimentoCompleto[];
    prestadores: Prestador[];
    convenios: Convenio[];
  }
): ResultadoConciliacaoGuiaPdf {
  const { pacientes, procedimentos, prestadores, convenios } = deps;

  // 1. Vincular Paciente: primeiro por carteirinha (dígitos exatos), depois por nome normalizado
  const cartPdfDigitos = (extraido.carteirinha || '').replace(/\D/g, '');
  const nomePacPdfNorm = normalizarTextoComparacaoPdf(extraido.pacienteNome);

  let pacienteEncontrado: any | null = null;
  if (cartPdfDigitos.length >= 6) {
    pacienteEncontrado =
      pacientes.find((p) => {
        const candidatos = [
          p.carteirinhaAtual,
          p.carteirinha,
          ...(Array.isArray(p.carteirinhas) ? p.carteirinhas.map((c: any) => c?.numero || c) : []),
        ];
        return candidatos.some((c) => {
          const dig = String(c || '').replace(/\D/g, '');
          return dig && (dig === cartPdfDigitos || dig.replace(/^0+/, '') === cartPdfDigitos.replace(/^0+/, ''));
        });
      }) || null;
  }

  if (!pacienteEncontrado && nomePacPdfNorm) {
    pacienteEncontrado =
      pacientes.find((p) => normalizarTextoComparacaoPdf(p.nome) === nomePacPdfNorm) ||
      pacientes.find((p) => {
        const tokens = nomePacPdfNorm.split(' ').filter((t) => t.length >= 3);
        const nomeCad = normalizarTextoComparacaoPdf(p.nome);
        return tokens.length >= 2 && tokens.every((t) => nomeCad.includes(t));
      }) ||
      null;
  }

  // 2. Vincular Operadora
  let operadoraEncontrada: string | null = null;
  if (extraido.registroAns) {
    const convPorAns = convenios.find(
      (c) => (c.codigoAns || '').replace(/\D/g, '') === extraido.registroAns?.replace(/\D/g, '')
    );
    if (convPorAns) operadoraEncontrada = convPorAns.nome;
  }
  if (!operadoraEncontrada && extraido.operadoraNome) {
    const opNorm = normalizarTextoComparacaoPdf(extraido.operadoraNome);
    const convPorNome = convenios.find((c) => {
      const cNorm = normalizarTextoComparacaoPdf(c.nome);
      return cNorm.includes(opNorm) || opNorm.includes(cNorm);
    });
    operadoraEncontrada = convPorNome ? convPorNome.nome : convenios[0]?.nome || null;
  }
  if (!operadoraEncontrada && pacienteEncontrado) {
    operadoraEncontrada = pacienteEncontrado.convenioPrincipalNome || pacienteEncontrado.convenioNome || null;
  }

  // 3. Vincular Procedimento (Código TUSS exato -> fallback por descrição)
  let procedimentoEncontrado: ProcedimentoCompleto | null = null;
  const codPdf = (extraido.codigoProcedimento || '').replace(/\D/g, '');
  if (codPdf) {
    procedimentoEncontrado =
      procedimentos.find((p) => (p.codigo || '').replace(/\D/g, '') === codPdf) || null;
  }

  if (!procedimentoEncontrado && extraido.procedimentoDescricao) {
    const descNorm = normalizarTextoComparacaoPdf(extraido.procedimentoDescricao);
    const ehAba = descNorm.includes('tea') || descNorm.includes('tgd') || descNorm.includes('aba');

    procedimentoEncontrado =
      procedimentos.find((p) => normalizarTextoComparacaoPdf(p.descricao) === descNorm) ||
      procedimentos.find((p) => {
        const pNorm = normalizarTextoComparacaoPdf(p.descricao);
        if (descNorm.includes('fonoaudiolog')) {
          return ehAba ? pNorm.includes('fonoaudiologia aba') : pNorm.includes('sessao de fonoaudiologia');
        }
        if (descNorm.includes('psicolog')) {
          return ehAba ? pNorm.includes('psicologia aba') : pNorm.includes('sessao de psicologia');
        }
        if (descNorm.includes('terapia ocupacional')) {
          return ehAba ? pNorm.includes('terapia ocupacional aba') : pNorm.includes('sessao de terapia ocupacional');
        }
        if (descNorm.includes('musicoterap')) {
          return pNorm.includes('musicoterapia');
        }
        if (descNorm.includes('psicomotric')) {
          return pNorm.includes('psicomotricidade');
        }
        if (descNorm.includes('fisioterap')) {
          return pNorm.includes('fisioterapia');
        }
        return false;
      }) ||
      null;
  }

  // 4. Vincular Prestador (Nº Conselho -> Nome completo normalizado)
  let prestadorEncontrado: Prestador | null = null;
  const numConselhoPdf = (extraido.prestador?.numeroConselho || '').replace(/\D/g, '').replace(/^0+/, '');
  const nomePresPdfNorm = normalizarTextoComparacaoPdf(extraido.prestador?.nome);

  const nomesPrestadoresCoincidem = (pNome: string): boolean => {
    if (!nomePresPdfNorm) return false;
    const pNorm = normalizarTextoComparacaoPdf(pNome).replace(/^(dr\.?|dra\.?)\s+/i, '');
    const pdfSemTitulo = nomePresPdfNorm.replace(/^(dr\.?|dra\.?)\s+/i, '');
    return (
      pNorm === pdfSemTitulo ||
      (pdfSemTitulo.length >= 6 && (pNorm.includes(pdfSemTitulo) || pdfSemTitulo.includes(pNorm)))
    );
  };

  if (numConselhoPdf) {
    const candidatosCrm = prestadores.filter((p) => {
      if (isRegistroPlaceholder(p.crmOuCrp)) return false;
      const regDigits = (p.crmOuCrp || '').replace(/\D/g, '').replace(/^0+/, '');
      if (!regDigits) return false;
      const mesmoNumero = regDigits === numConselhoPdf;
      if (!mesmoNumero) return false;
      if (extraido.prestador?.uf && p.uf) {
        return p.uf.toUpperCase() === extraido.prestador.uf.toUpperCase();
      }
      return true;
    });

    if (candidatosCrm.length > 0) {
      prestadorEncontrado =
        candidatosCrm.find((p) => nomesPrestadoresCoincidem(p.nome)) || candidatosCrm[0];
    }
  }

  if (!prestadorEncontrado && nomePresPdfNorm) {
    prestadorEncontrado =
      prestadores.find((p) => normalizarTextoComparacaoPdf(p.nome) === nomePresPdfNorm) ||
      prestadores.find((p) => nomesPrestadoresCoincidem(p.nome)) ||
      null;
  }

  // Caso Prestador não esteja registrado no sistema, prepara sugestão pronta para cadastro automático
  let prestadorSugeridoCadastro: PrestadorSugeridoCadastro | null = null;
  if (!prestadorEncontrado && extraido.prestador?.nome) {
    const orgao = extraido.prestador.orgaoClasse || 'CRM';
    const conselhoInfo = extrairConselhoDeCampoTiss(extraido.prestador.conselhoRaw || orgao);
    const numCrm = extraido.prestador.numeroConselho || '';
    const uf = extraido.prestador.uf || 'SP';
    const cbo = extraido.prestador.cbo || '';

    prestadorSugeridoCadastro = {
      nome: extraido.prestador.nome.trim(),
      titulo: `${orgao} ${numCrm}${uf ? `/${uf}` : ''}`.trim(),
      cbo,
      crmOuCrp: numCrm,
      orgaoClasse: orgao,
      uf,
      especialidade: conselhoInfo.especialidadeSugerida,
      pastaAtribuida: 'Solicitante Externo (Guia PDF)',
      ativo: true,
      tipo: 'PRESTADOR',
    };
  }

  const prestadorSugeridoAtualizacao = prestadorEncontrado
    ? detectarDivergenciasPrestadorPdf(prestadorEncontrado, extraido.prestador)
    : null;

  return {
    extraido,
    pacienteEncontrado,
    operadoraEncontrada,
    procedimentoEncontrado,
    prestadorEncontrado,
    prestadorSugeridoCadastro,
    prestadorSugeridoAtualizacao,
  };
}

/**
 * Compara CRM/Conselho, CBO e UF lidos do PDF com o cadastro atual do prestador vinculado.
 * Retorna sugestão de atualização quando houver valores diferentes ou ausentes no cadastro.
 */
export function detectarDivergenciasPrestadorPdf(
  prestador: Prestador,
  dadosPdf?: DadosGuiaPdfExtraidos['prestador']
): PrestadorSugeridoAtualizacao | null {
  if (!prestador || !dadosPdf) return null;

  const divergencias: CampoDivergentePrestadorPdf[] = [];

  const crmAtualLimpo = isRegistroPlaceholder(prestador.crmOuCrp) ? '' : (prestador.crmOuCrp || '').trim();
  const crmAtualNorm = crmAtualLimpo.replace(/[^0-9A-Za-z]/g, '').replace(/^0+/, '').toUpperCase();
  const crmPdfRaw = (dadosPdf.numeroConselho || '').trim();
  const crmPdfNorm = crmPdfRaw.replace(/[^0-9A-Za-z]/g, '').replace(/^0+/, '').toUpperCase();

  if (crmPdfNorm && crmPdfNorm !== crmAtualNorm) {
    divergencias.push({
      campo: 'crmOuCrp',
      label: 'CRM / Nº do Conselho',
      valorAtual: crmAtualLimpo,
      valorPdf: crmPdfRaw,
    });
  }

  const orgaoAtual = (prestador.orgaoClasse || '').trim();
  const orgaoPdf = dadosPdf.orgaoClasse;
  if (orgaoPdf && orgaoPdf !== 'Outro' && orgaoPdf !== orgaoAtual) {
    divergencias.push({
      campo: 'orgaoClasse',
      label: 'Conselho',
      valorAtual: orgaoAtual,
      valorPdf: orgaoPdf,
    });
  }

  const cboAtualRaw = sanitizarCbo(prestador.cbo);
  const cboAtualSemZero = !cboAtualRaw || /^0+$/.test(cboAtualRaw) ? '' : cboAtualRaw;
  const cboPdfRaw = sanitizarCbo(dadosPdf.cbo);
  const cboPdfValido = cboPdfRaw && !/^0+$/.test(cboPdfRaw) ? cboPdfRaw : '';

  if (cboPdfValido && cboPdfValido !== cboAtualSemZero) {
    divergencias.push({
      campo: 'cbo',
      label: 'Código CBO',
      valorAtual: cboAtualSemZero,
      valorPdf: cboPdfValido,
    });
  }

  const ufAtual = (prestador.uf || '').trim().toUpperCase();
  const ufPdf = (dadosPdf.uf || '').trim().toUpperCase();

  if (ufPdf && ufPdf !== ufAtual) {
    divergencias.push({
      campo: 'uf',
      label: 'UF',
      valorAtual: ufAtual,
      valorPdf: ufPdf,
    });
  }

  if (divergencias.length === 0) return null;

  return {
    prestadorId: prestador.id,
    prestadorNome: prestador.nome,
    orgaoClasse: (orgaoPdf && orgaoPdf !== 'Outro' ? orgaoPdf : prestador.orgaoClasse) || 'CRM',
    crmOuCrp: crmPdfRaw || crmAtualLimpo,
    uf: ufPdf || ufAtual || 'SP',
    cbo: cboPdfValido || cboAtualSemZero,
    divergencias,
  };
}

export async function escanearArquivoGuiaPdf(
  file: File,
  deps: {
    pacientes: any[];
    procedimentos: ProcedimentoCompleto[];
    prestadores: Prestador[];
    convenios: Convenio[];
  }
): Promise<ResultadoConciliacaoGuiaPdf> {
  const itens = await extrairItensTextoPdf(file);
  if (itens.length === 0) {
    throw new Error(
      'Nenhum texto selecionável foi encontrado neste PDF. Verifique se o arquivo é a guia digital oficial emitida pelo portal.'
    );
  }

  const extraido = parseGuiaSadtDeItens(itens);
  return conciliarGuiaPdfComCadastros(extraido, deps);
}
