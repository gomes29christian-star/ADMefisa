import { Procedimento } from '../types/clinic';
import { CloudSyncService } from './cloudSyncService';

export type CategoriaProcedimento = 'ABA_REGULAR' | 'AVALIACAO_ABA' | 'REAVALIACAO_ABA' | 'CONVENCIONAL' | 'OUTROS';

export interface ProcedimentoCompleto extends Procedimento {
  preco: number;
  categoria: CategoriaProcedimento;
  permiteDigitacao: boolean; // false para Avaliações e Reavaliações
  permiteAutorizacao: boolean; // true para todos
  observacaoRegra?: string;
  cid?: string;
}

const STORAGE_KEY = 'mefisa_procedimentos_tuss_v1';

export const PROCEDIMENTOS_INICIAIS: ProcedimentoCompleto[] = [
  // 1. AS ABAS REGULARES (Custam R$ 91,40 - Permitidas em Digitação e Autorização)
  {
    id: 'proc-66600480',
    codigo: '66600480',
    descricao: 'Psicologia ABA',
    especialidade: 'Psicologia ABA',
    sessoesPorSemanaPadrao: 3,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'ABA_REGULAR',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão regular terapêutica ABA. Permitida em autorizações e digitações de guias.',
  },
  {
    id: 'proc-66600499',
    codigo: '66600499',
    descricao: 'Fonoaudiologia ABA',
    especialidade: 'Fonoaudiologia ABA',
    sessoesPorSemanaPadrao: 2,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'ABA_REGULAR',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão regular terapêutica ABA. Permitida em autorizações e digitações de guias.',
  },
  {
    id: 'proc-66600502',
    codigo: '66600502',
    descricao: 'TO Terapia Ocupacional ABA',
    especialidade: 'Terapia Ocupacional ABA',
    sessoesPorSemanaPadrao: 2,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'ABA_REGULAR',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão regular terapêutica ABA. Permitida em autorizações e digitações de guias.',
  },
  {
    id: 'proc-66601070',
    codigo: '66601070',
    descricao: 'Musicoterapia ABA',
    especialidade: 'Musicoterapia ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'ABA_REGULAR',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão regular terapêutica ABA. Permitida em autorizações e digitações de guias.',
  },
  {
    id: 'proc-66601088',
    codigo: '66601088',
    descricao: 'Psicomotricidade ABA',
    especialidade: 'Psicomotricidade ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'ABA_REGULAR',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão regular terapêutica ABA. Permitida em autorizações e digitações de guias.',
  },

  // 2. CONVENCIONAIS (Sessões Convencionais)
  {
    id: 'proc-50000470',
    codigo: '50000470',
    descricao: 'Sessão de Psicologia',
    especialidade: 'Psicologia',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 62.05,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão Convencional de Psicologia.',
  },
  {
    id: 'proc-50000616',
    codigo: '50000616',
    descricao: 'Sessão de Fonoaudiologia',
    especialidade: 'Fonoaudiologia',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 62.05,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão Convencional de Fonoaudiologia.',
  },
  {
    id: 'proc-50000080',
    codigo: '50000080',
    descricao: 'Sessão de Terapia Ocupacional',
    especialidade: 'Terapia Ocupacional',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 64.39,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão Convencional de Terapia Ocupacional.',
  },
  {
    id: 'proc-50000010',
    codigo: '50000010',
    descricao: 'Sessão de Fisioterapia',
    especialidade: 'Fisioterapia',
    sessoesPorSemanaPadrao: 2,
    duracaoHoras: 0.5,
    preco: 62.05,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão Convencional de Fisioterapia.',
  },
  {
    id: 'proc-50000011',
    codigo: '50000011',
    descricao: 'Sessão de Fisioterapia Motor',
    especialidade: 'Fisioterapia',
    sessoesPorSemanaPadrao: 2,
    duracaoHoras: 0.5,
    preco: 62.05,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão Convencional de Fisioterapia Motora.',
  },
  {
    id: 'proc-50000012',
    codigo: '50000012',
    descricao: 'Sessão de Fisioterapia Respiratória',
    especialidade: 'Fisioterapia',
    sessoesPorSemanaPadrao: 2,
    duracaoHoras: 0.5,
    preco: 62.05,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão Convencional de Fisioterapia Respiratória.',
  },
  {
    id: 'proc-50000560',
    codigo: '50000560',
    descricao: 'Sessão de Nutricionismo',
    especialidade: 'Nutrição',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 67.01,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Sessão Convencional de Nutricionismo.',
  },
  {
    id: 'proc-64623548',
    codigo: '64623548',
    descricao: 'Sessão de Neurologia',
    especialidade: 'Neurologia',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 720.00,
    categoria: 'CONVENCIONAL',
    cid: 'F84.0',
    permiteDigitacao: true,
    permiteAutorizacao: true,
    observacaoRegra: 'Consulta/Sessão Convencional de Neurologia.',
  },

  // 3. AS AVALIAÇÕES (NÃO PODEM SER COLOCADAS NAS DIGITAÇÕES; SOMENTE NA AUTORIZAÇÃO)
  {
    id: 'proc-66600510',
    codigo: '66600510',
    descricao: 'Avaliação Psicologia ABA',
    especialidade: 'Psicologia ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'AVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de AVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66600529',
    codigo: '66600529',
    descricao: 'Avaliação Fonoaudiologia ABA',
    especialidade: 'Fonoaudiologia ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'AVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de AVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66600537',
    codigo: '66600537',
    descricao: 'Avaliação TO Terapia Ocupacional ABA',
    especialidade: 'Terapia Ocupacional ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'AVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de AVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66601118',
    codigo: '66601118',
    descricao: 'Avaliação Musicoterapia ABA',
    especialidade: 'Musicoterapia ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'AVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de AVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66601134',
    codigo: '66601134',
    descricao: 'Avaliação Psicomotricidade ABA',
    especialidade: 'Psicomotricidade ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'AVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de AVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },

  // 4. AS REAVALIAÇÕES (NÃO PODEM SER COLOCADAS NAS DIGITAÇÕES; SOMENTE NA AUTORIZAÇÃO)
  {
    id: 'proc-66600545',
    codigo: '66600545',
    descricao: 'Reavaliação Psicologia ABA',
    especialidade: 'Psicologia ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'REAVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de REAVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66600553',
    codigo: '66600553',
    descricao: 'Reavaliação Fonoaudiologia ABA',
    especialidade: 'Fonoaudiologia ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'REAVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de REAVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66600561',
    codigo: '66600561',
    descricao: 'Reavaliação TO Terapia Ocupacional ABA',
    especialidade: 'Terapia Ocupacional ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'REAVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de REAVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66601126',
    codigo: '66601126',
    descricao: 'Reavaliação Musicoterapia ABA',
    especialidade: 'Musicoterapia ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'REAVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de REAVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
  {
    id: 'proc-66601142',
    codigo: '66601142',
    descricao: 'Reavaliação Psicomotricidade ABA',
    especialidade: 'Psicomotricidade ABA',
    sessoesPorSemanaPadrao: 1,
    duracaoHoras: 1,
    preco: 91.4,
    categoria: 'REAVALIACAO_ABA',
    cid: 'F84.0',
    permiteDigitacao: false,
    permiteAutorizacao: true,
    observacaoRegra: 'Variante de REAVALIAÇÃO: Permitida SOMENTE no fluxo de Autorização prévia. Proibida inclusão em digitações operacionais.',
  },
];

export class ProcedimentosService {
  public static obterTodos(): ProcedimentoCompleto[] {
    try {
      const salvo = localStorage.getItem(STORAGE_KEY);
      if (salvo) {
        const parsed = JSON.parse(salvo);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Garante que novos procedimentos padrão (como os Convencionais) sejam mesclados automaticamente
          const idsSalvos = new Set(parsed.map((p: ProcedimentoCompleto) => p.codigo || p.id));
          const novosFaltantes = PROCEDIMENTOS_INICIAIS.filter((p) => !idsSalvos.has(p.codigo) && !idsSalvos.has(p.id));
          let alterou = false;

          // Atualiza preço oficial do 50000080 se estiver desatualizado
          parsed.forEach((p: ProcedimentoCompleto) => {
            if (p.codigo === '50000080' && p.preco === 67.01) {
              p.preco = 64.39;
              alterou = true;
            }
          });

          if (novosFaltantes.length > 0 || alterou) {
            const mesclado = novosFaltantes.length > 0 ? [...parsed, ...novosFaltantes] : parsed;
            this.salvarTodos(mesclado);
            return mesclado;
          }
          return parsed;
        }
      }
    } catch {
      // fallback
    }
    return [...PROCEDIMENTOS_INICIAIS];
  }

  public static salvarTodos(procedimentos: ProcedimentoCompleto[]): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(procedimentos));
      CloudSyncService.salvarConfiguracaoNuvem('procedimentos_tuss', 'PROCEDIMENTOS_TUSS', procedimentos).catch(() => {});
      if (typeof window !== 'undefined') {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('configuracoes_updated'));
        }, 0);
      }
    } catch {
      // ignore
    }
  }

  public static atualizarProcedimento(
    idOuCodigo: string,
    campos: Partial<Pick<ProcedimentoCompleto, 'codigo' | 'preco' | 'descricao'>>
  ): ProcedimentoCompleto[] {
    const lista = this.obterTodos();
    const index = lista.findIndex((p) => p.id === idOuCodigo || p.codigo === idOuCodigo);
    if (index >= 0) {
      lista[index] = {
        ...lista[index],
        ...campos,
      };
      this.salvarTodos(lista);
    }
    return lista;
  }

  public static obterPermitidosParaDigitacao(): ProcedimentoCompleto[] {
    return this.obterTodos().filter((p) => p.permiteDigitacao);
  }

  public static obterPermitidosParaAutorizacao(): ProcedimentoCompleto[] {
    return this.obterTodos().filter((p) => p.permiteAutorizacao);
  }

  public static obterPorCodigo(codigo: string): ProcedimentoCompleto | undefined {
    return this.obterTodos().find((p) => p.codigo === codigo);
  }

  /**
   * REGRA DE NEGÓCIO DA MEFISA:
   * "Agora há suas variantes que NÃO PODEM SER COLOCADAS NAS DIGITAÇÕES; somente na autorização...
   * As AVALIAÇÕES (...) E as REAVALIAÇÕES..."
   */
  public static validarInclusaoEmDigitacao(codigoOuNome: string): {
    permitido: boolean;
    motivoBloqueio?: string;
    procedimento?: ProcedimentoCompleto;
  } {
    const todos = this.obterTodos();
    const encontrado = todos.find(
      (p) => p.codigo === codigoOuNome || p.descricao.toLowerCase() === codigoOuNome.toLowerCase()
    );

    if (!encontrado) {
      // Procedimento desconhecido ou customizado
      return { permitido: true };
    }

    if (!encontrado.permiteDigitacao) {
      const tipoRotulo = encontrado.categoria === 'AVALIACAO_ABA' ? 'AVALIAÇÃO' : 'REAVALIAÇÃO';
      return {
        permitido: false,
        procedimento: encontrado,
        motivoBloqueio: `REGRA CLÍNICA: O procedimento "${encontrado.descricao}" (cód. ${encontrado.codigo}) é uma ${tipoRotulo} e NÃO PODE ser inserido em Digitações operacionais. Deve ser processado exclusivamente na Autorização.`,
      };
    }

    return { permitido: true, procedimento: encontrado };
  }

  public static resetarPadroes(): ProcedimentoCompleto[] {
    try {
      localStorage.removeItem(STORAGE_KEY);
      CloudSyncService.salvarConfiguracaoNuvem('procedimentos_tuss', 'PROCEDIMENTOS_TUSS', PROCEDIMENTOS_INICIAIS).catch(() => {});
      if (typeof window !== 'undefined') {
        setTimeout(() => {
          window.dispatchEvent(new CustomEvent('configuracoes_updated'));
        }, 0);
      }
    } catch {
      // ignore
    }
    return [...PROCEDIMENTOS_INICIAIS];
  }
}
