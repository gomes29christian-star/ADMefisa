import { AutorizacaoV2 } from '../types/autorizacao';
import { Paciente, Prestador } from '../types/clinic';

export const SEED_DEFAULT_PRESTADOR_IDS = new Set([
  'prest-angelica',
  'prest-1',
  'prest-2',
  'prest-3',
]);

export type OrgaoClasseTipo = 'CRM' | 'CRP' | 'CREFITO' | 'CRFa' | 'Outro';

const REGISTROS_PLACEHOLDER = new Set([
  '',
  'naoinformado',
  'aconfirmar',
  'sn',
  'semregistro',
  '000000',
  '0600000',
  '0000',
]);

export function normalizarTextoComparacao(str?: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isRegistroPlaceholder(reg?: string): boolean {
  const limpo = (reg || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .trim();
  return REGISTROS_PLACEHOLDER.has(limpo);
}

export function normalizarOrgaoClasse(raw?: string): OrgaoClasseTipo {
  const upper = (raw || '')
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (upper === 'CRM') return 'CRM';
  if (upper === 'CRP') return 'CRP';
  if (upper === 'CREFITO') return 'CREFITO';
  if (upper === 'CRFA' || upper === 'CRFª') return 'CRFa';
  return 'Outro';
}

export function parseNomeEConselho(rawStr: string): {
  nome: string;
  orgaoClasse?: OrgaoClasseTipo;
  crmOuCrp?: string;
} {
  const texto = (rawStr || '').trim();
  if (!texto) return { nome: '' };

  const match = texto.match(
    /^(.*?)\s*\(\s*(CRM|CRP|CREFITO|CRFA|CRFª|OUTRO)\s*[:\-]?\s*([^)]+?)\s*\)\s*$/i
  );
  if (match) {
    const nomeLimpo = match[1].trim();
    const orgaoClasse = normalizarOrgaoClasse(match[2]);
    const numero = match[3].trim();
    return {
      nome: nomeLimpo || texto,
      orgaoClasse,
      crmOuCrp: numero || undefined,
    };
  }

  return { nome: texto };
}

export function inferirCboEEspecialidade(
  orgaoClasse: OrgaoClasseTipo,
  procedimentos: string[],
  isMefisa: boolean
): { cbo: string; especialidade: string } {
  const procsNorm = normalizarTextoComparacao(procedimentos.join(' '));
  const temAba = procsNorm.includes('aba');

  if (!isMefisa || orgaoClasse === 'CRM') {
    if (procsNorm.includes('neurolog')) {
      return {
        cbo: '225112',
        especialidade: isMefisa ? 'Neurologia / Corpo Clínico' : 'Médico Solicitante — Neurologia',
      };
    }
    if (procsNorm.includes('psiquiatr')) {
      return {
        cbo: '225133',
        especialidade: isMefisa ? 'Psiquiatria / Corpo Clínico' : 'Médico Solicitante — Psiquiatria',
      };
    }
    if (procsNorm.includes('pediatr')) {
      return {
        cbo: '225124',
        especialidade: isMefisa ? 'Pediatria / Corpo Clínico' : 'Médico Solicitante — Pediatria',
      };
    }
    return {
      cbo: '225125',
      especialidade: isMefisa ? 'Medicina / Corpo Clínico' : 'Médico Solicitante',
    };
  }

  if (orgaoClasse === 'CRP') {
    return {
      cbo: '251510',
      especialidade: temAba
        ? 'Psicologia / Análise do Comportamento Aplicada (ABA)'
        : 'Psicologia Clínica',
    };
  }

  if (orgaoClasse === 'CRFa') {
    return {
      cbo: '223810',
      especialidade: temAba ? 'Fonoaudiologia / ABA' : 'Fonoaudiologia',
    };
  }

  if (orgaoClasse === 'CREFITO') {
    if (procsNorm.includes('terapia ocupacional') || procsNorm.includes('to ')) {
      return {
        cbo: '223905',
        especialidade: temAba ? 'Terapia Ocupacional / ABA' : 'Terapia Ocupacional',
      };
    }
    return {
      cbo: '223605',
      especialidade: 'Fisioterapia',
    };
  }

  if (procsNorm.includes('musicoterap') || procsNorm.includes('musica')) {
    return { cbo: '226305', especialidade: 'Musicoterapia' };
  }
  if (procsNorm.includes('nutri')) {
    return { cbo: '223710', especialidade: 'Nutrição' };
  }
  if (procsNorm.includes('fono')) {
    return { cbo: '223810', especialidade: 'Fonoaudiologia' };
  }
  if (procsNorm.includes('ocupacional') || procsNorm.includes('to ')) {
    return { cbo: '223905', especialidade: 'Terapia Ocupacional' };
  }
  if (procsNorm.includes('fisio')) {
    return { cbo: '223605', especialidade: 'Fisioterapia' };
  }

  return {
    cbo: '251510',
    especialidade: 'Especialista Clínico',
  };
}

function criarSlugId(prefixo: string, texto: string): string {
  const slug = normalizarTextoComparacao(texto)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return `${prefixo}-${slug || Date.now()}`;
}

function sanitizarIdDoc(rawId?: string): string {
  const cleaned = (rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);
  return cleaned;
}

function isPastaGenerica(nomeSemPastaNorm: string): boolean {
  return (
    !nomeSemPastaNorm ||
    nomeSemPastaNorm === 'mefisa' ||
    nomeSemPastaNorm.includes('corpo clinico') ||
    nomeSemPastaNorm.includes('credenciado') ||
    nomeSemPastaNorm.includes('externo') ||
    nomeSemPastaNorm.includes('nao informado')
  );
}

interface CandidatoAcumulado {
  id: string;
  nome: string;
  orgaoClasse?: OrgaoClasseTipo;
  crmOuCrp?: string;
  procedimentos: Set<string>;
  tipo: 'MEFISA' | 'PRESTADOR';
}

export interface ResultadoReconstrucaoPrestadores {
  prestadores: Prestador[];
  restauradosCount: number;
  novosMefisa: number;
  novosPrestadores: number;
}

/**
 * Reconstrói a lista de Doutores Mefisa e Prestadores Externos a partir dos registros de pacientes
 * (e autorizações opcionais) já sincronizados, preservando registros existentes e deduplicando.
 */
export function reconstruirPrestadoresDePacientes(
  pacientes: Paciente[],
  existentes: Prestador[] = [],
  excluidosIds: Set<string> = new Set(),
  autorizacoes: AutorizacaoV2[] = []
): ResultadoReconstrucaoPrestadores {
  const pastaNomesNorm = new Set<string>();
  const idsReferenciados = new Set<string>();

  for (const p of pacientes || []) {
    if (!p) continue;
    if (p.pastaDoutoraMefisa) {
      const limpo = p.pastaDoutoraMefisa.replace(/^Pasta\s+/i, '').trim();
      const norm = normalizarTextoComparacao(limpo);
      if (!isPastaGenerica(norm)) {
        pastaNomesNorm.add(norm);
      }
    }
    if (p.prestadorId) idsReferenciados.add(p.prestadorId);
    if (Array.isArray(p.doutoresAtendentesIds)) {
      p.doutoresAtendentesIds.forEach((id) => id && idsReferenciados.add(id));
    }
  }

  for (const a of autorizacoes || []) {
    if (a?.pastaDoutora) {
      const limpo = a.pastaDoutora.replace(/^Pasta\s+/i, '').trim();
      const norm = normalizarTextoComparacao(limpo);
      if (!isPastaGenerica(norm)) {
        pastaNomesNorm.add(norm);
      }
    }
  }

  const candidatosPorNome = new Map<string, CandidatoAcumulado>();

  const coletarProcedimentosPaciente = (p: Paciente): string[] => {
    const lista: string[] = [];
    if (p.procedimentoPrincipal && p.procedimentoPrincipal.trim()) {
      lista.push(p.procedimentoPrincipal.trim());
    }
    if (Array.isArray(p.procedimentos)) {
      for (const proc of p.procedimentos) {
        if (proc && proc.trim()) lista.push(proc.trim());
      }
    }
    return lista;
  };

  const upsertCandidato = (params: {
    idSugerido?: string;
    nomeBruto: string;
    orgaoFallback?: OrgaoClasseTipo;
    crmFallback?: string;
    procedimentos: string[];
    tipo: 'MEFISA' | 'PRESTADOR';
  }) => {
    const parsed = parseNomeEConselho(params.nomeBruto);
    const nomeLimpo = parsed.nome.trim();
    const nomeNorm = normalizarTextoComparacao(nomeLimpo);
    if (!nomeNorm || nomeNorm === 'nao informado' || nomeNorm === 'mefisa') return;

    const idLimpo = sanitizarIdDoc(params.idSugerido);
    if (idLimpo && excluidosIds.has(idLimpo)) return;

    const orgao = parsed.orgaoClasse || params.orgaoFallback;
    const crm = parsed.crmOuCrp || params.crmFallback;

    const atual = candidatosPorNome.get(nomeNorm);
    if (atual) {
      // Mefisa prevalece se o mesmo profissional estiver nos dois papéis
      if (params.tipo === 'MEFISA' && atual.tipo !== 'MEFISA') {
        atual.tipo = 'MEFISA';
        if (idLimpo) atual.id = idLimpo;
      }
      if (!atual.orgaoClasse && orgao) atual.orgaoClasse = orgao;
      if ((!atual.crmOuCrp || isRegistroPlaceholder(atual.crmOuCrp)) && crm && !isRegistroPlaceholder(crm)) {
        atual.crmOuCrp = crm;
        if (orgao) atual.orgaoClasse = orgao;
      }
      if ((!atual.id || atual.id.startsWith('prest-rec-')) && idLimpo) {
        atual.id = idLimpo;
      }
      params.procedimentos.forEach((pr) => atual.procedimentos.add(pr));
      return;
    }

    const idFinal =
      idLimpo ||
      criarSlugId(params.tipo === 'MEFISA' ? 'prest-mefisa-rec' : 'prest-ext-rec', nomeLimpo);

    if (excluidosIds.has(idFinal)) return;

    candidatosPorNome.set(nomeNorm, {
      id: idFinal,
      nome: nomeLimpo,
      orgaoClasse: orgao,
      crmOuCrp: crm,
      procedimentos: new Set(params.procedimentos),
      tipo: params.tipo,
    });
  };

  // 1. Varre doutoresAtendentesNomes e pastaDoutoraMefisa nos pacientes
  for (const p of pacientes || []) {
    if (!p) continue;
    const procs = coletarProcedimentosPaciente(p);
    const dNomes = Array.isArray(p.doutoresAtendentesNomes) ? p.doutoresAtendentesNomes : [];
    const dIds = Array.isArray(p.doutoresAtendentesIds) ? p.doutoresAtendentesIds : [];

    dNomes.forEach((rawNome, idx) => {
      if (!rawNome || !rawNome.trim()) return;
      const parsed = parseNomeEConselho(rawNome);
      const nomeNorm = normalizarTextoComparacao(parsed.nome);
      const docId = dIds[idx] || '';

      const ehIdMefisa =
        docId.startsWith('prest-imp-1790300320155') ||
        (docId.startsWith('prest-179') && !docId.startsWith('prest-imp-'));
      const ehMefisa = ehIdMefisa || pastaNomesNorm.has(nomeNorm);

      upsertCandidato({
        idSugerido: docId,
        nomeBruto: rawNome,
        procedimentos: procs,
        tipo: ehMefisa ? 'MEFISA' : 'PRESTADOR',
      });
    });

    if (p.pastaDoutoraMefisa) {
      const limpo = p.pastaDoutoraMefisa.replace(/^Pasta\s+/i, '').trim();
      const nomeNorm = normalizarTextoComparacao(limpo);
      if (!isPastaGenerica(nomeNorm)) {
        upsertCandidato({
          nomeBruto: limpo,
          procedimentos: procs,
          tipo: 'MEFISA',
        });
      }
    }
  }

  // 2. Varre prestadorNome / prestadorId nos pacientes
  for (const p of pacientes || []) {
    if (!p || !p.prestadorNome || !p.prestadorNome.trim()) continue;
    const procs = coletarProcedimentosPaciente(p);
    const parsed = parseNomeEConselho(p.prestadorNome);
    const nomeNorm = normalizarTextoComparacao(parsed.nome);
    const pId = p.prestadorId || '';

    const ehMefisa =
      pId.startsWith('prest-imp-1790300320155') ||
      (pId.startsWith('prest-179') && !pId.startsWith('prest-imp-')) ||
      pastaNomesNorm.has(nomeNorm);

    upsertCandidato({
      idSugerido: pId,
      nomeBruto: p.prestadorNome,
      orgaoFallback: ehMefisa ? 'CRP' : 'CRM',
      procedimentos: procs,
      tipo: ehMefisa ? 'MEFISA' : 'PRESTADOR',
    });
  }

  // 3. Varre autorizações para não perder prestadores citados apenas em autorizações
  for (const a of autorizacoes || []) {
    const rawNome = (a?.prestador || '').trim();
    if (!rawNome) continue;
    const parsedCrm = parseNomeEConselho(a.crm ? ` (${a.crm})` : '');
    const nomeNorm = normalizarTextoComparacao(parseNomeEConselho(rawNome).nome);
    const ehMefisa = pastaNomesNorm.has(nomeNorm);

    upsertCandidato({
      nomeBruto: rawNome,
      orgaoFallback: parsedCrm.orgaoClasse || (ehMefisa ? 'CRP' : 'CRM'),
      crmFallback: parsedCrm.crmOuCrp || a.crm,
      procedimentos: a.procedimento ? [a.procedimento] : [],
      tipo: ehMefisa ? 'MEFISA' : 'PRESTADOR',
    });
  }

  // Converte candidatos acumulados para objetos Prestador completos
  const reconstruidos: Prestador[] = [];
  for (const cand of candidatosPorNome.values()) {
    const isMefisa = cand.tipo === 'MEFISA';
    let orgaoClasse: OrgaoClasseTipo = cand.orgaoClasse || (isMefisa ? 'CRP' : 'CRM');
    if (!isMefisa && orgaoClasse === 'CRP') {
      orgaoClasse = 'CRM';
    }
    const crmOuCrp = cand.crmOuCrp && cand.crmOuCrp.trim() ? cand.crmOuCrp.trim() : 'Não informado';
    const procedimentos = Array.from(cand.procedimentos);
    const { cbo, especialidade } = inferirCboEEspecialidade(orgaoClasse, procedimentos, isMefisa);

    reconstruidos.push({
      id: cand.id,
      nome: cand.nome,
      titulo: `${orgaoClasse} ${crmOuCrp} - ${isMefisa ? 'Especialista Mefisa' : 'Credenciado Externo'}`,
      cbo,
      crmOuCrp,
      orgaoClasse,
      uf: 'SP',
      especialidade,
      procedimentos: procedimentos.length > 0 ? procedimentos : [isMefisa ? 'Psicologia' : 'Consulta Médica'],
      pastaAtribuida: isMefisa ? 'Pasta Corpo Clínico — Mefisa' : 'Pasta Credenciados Externos',
      ativo: true,
      tipo: cand.tipo,
    });
  }

  // Ordena alfabeticamente (Mefisa e Prestadores)
  reconstruidos.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  // Mescla preservando registros reais já existentes
  const existemReais = existentes.some((p) => p?.id && !SEED_DEFAULT_PRESTADOR_IDS.has(p.id));
  const temReconstruidosSuficientes = reconstruidos.length > 0;

  // Se existem apenas defaults de semente E temos dados reais reconstruídos, descartamos defaults não referenciados
  const baseExistentes = existentes.filter((p) => {
    if (!p || !p.id || !p.nome) return false;
    if (!SEED_DEFAULT_PRESTADOR_IDS.has(p.id)) return true;
    if (!temReconstruidosSuficientes) return true;
    // Se 'prest-angelica' tem versão completa reconstruída (ANGÉLICA DA CRUZ NASCIMENTO), substitui pela reconstruída
    if (p.id === 'prest-angelica' && reconstruidos.some((r) => r.crmOuCrp === p.crmOuCrp)) {
      return false;
    }
    // Se um paciente referencia explicitamente este ID padrão, mantém; senão remove placeholder
    return idsReferenciados.has(p.id) || (!existemReais && reconstruidos.length === 0);
  });

  const porChaveExistente = new Map<string, number>();
  const resultado: Prestador[] = [];

  const registrarIndices = (item: Prestador, idx: number) => {
    porChaveExistente.set(`id:${item.id}`, idx);
    const nomeKey = `nome:${normalizarTextoComparacao(item.nome)}`;
    porChaveExistente.set(nomeKey, idx);
    if (!isRegistroPlaceholder(item.crmOuCrp)) {
      const regLimpo = (item.crmOuCrp || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const orgaoNorm = (item.orgaoClasse || '').toLowerCase().trim();
      if (regLimpo) {
        porChaveExistente.set(`reg:${orgaoNorm}:${regLimpo}`, idx);
      }
    }
  };

  baseExistentes.forEach((p) => {
    const idx = resultado.length;
    resultado.push({ ...p });
    registrarIndices(p, idx);
  });

  let novosMefisa = 0;
  let novosPrestadores = 0;

  for (const rec of reconstruidos) {
    const regLimpo = !isRegistroPlaceholder(rec.crmOuCrp)
      ? (rec.crmOuCrp || '').toLowerCase().replace(/[^a-z0-9]/g, '')
      : '';
    const regKey = regLimpo ? `reg:${(rec.orgaoClasse || '').toLowerCase().trim()}:${regLimpo}` : '';
    const nomeKey = `nome:${normalizarTextoComparacao(rec.nome)}`;

    const idxExistente =
      porChaveExistente.get(`id:${rec.id}`) ??
      (regKey ? porChaveExistente.get(regKey) : undefined) ??
      porChaveExistente.get(nomeKey);

    if (idxExistente !== undefined) {
      // Atualiza procedimentos faltantes no registro existente sem perder CPF/edições manuais
      const ex = resultado[idxExistente];
      const procsUnidos = Array.from(
        new Set([...(ex.procedimentos || []), ...(rec.procedimentos || [])].filter(Boolean))
      );
      resultado[idxExistente] = {
        ...ex,
        procedimentos: procsUnidos,
        crmOuCrp:
          isRegistroPlaceholder(ex.crmOuCrp) && !isRegistroPlaceholder(rec.crmOuCrp)
            ? rec.crmOuCrp
            : ex.crmOuCrp,
      };
    } else {
      const idx = resultado.length;
      resultado.push(rec);
      registrarIndices(rec, idx);
      if (rec.tipo === 'MEFISA') novosMefisa++;
      else novosPrestadores++;
    }
  }

  return {
    prestadores: resultado,
    restauradosCount: novosMefisa + novosPrestadores,
    novosMefisa,
    novosPrestadores,
  };
}
