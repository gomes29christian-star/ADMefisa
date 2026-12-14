import assert from 'node:assert/strict';
import {
  calcularVencimentoFormulario,
  isFormularioVencido,
  obterInfoPrazoFormulario,
  PACIENTES_TEST_FIXTURES,
} from './pacientesService';
import { formatIsoDate } from './businessRules';

// 1. Mapeamento das opções selecionáveis
assert.equal(obterInfoPrazoFormulario('3_MESES').dias, 90);
assert.equal(obterInfoPrazoFormulario('6_MESES').dias, 180);
assert.equal(obterInfoPrazoFormulario('1_ANO').dias, 365);
assert.equal(obterInfoPrazoFormulario(undefined).id, '6_MESES');

// 2. Cálculo com 3 meses (90 dias), 6 meses (180 dias) e 1 ano (365 dias)
const calc3m = calcularVencimentoFormulario('2026-01-05', '2026-04-01', '3_MESES');
assert.equal(calc3m.dataVencimento, '2026-04-05');
assert.equal(calc3m.diasRestantes, 4);
assert.equal(calc3m.status, 'ALERTA_PROXIMO_VENCIMENTO');
assert.equal(calc3m.prazoValidade, '3_MESES');

const calc6m = calcularVencimentoFormulario('2026-01-05', '2026-12-10', '6_MESES');
assert.equal(calc6m.dataVencimento, '2026-07-04');
assert.equal(calc6m.diasRestantes, -159);
assert.equal(calc6m.status, 'VENCIDO');
assert.equal(calc6m.alertaUrgenteEmpregados, true);

const calc1a = calcularVencimentoFormulario('2026-01-05', '2026-12-10', '1_ANO');
assert.equal(calc1a.dataVencimento, '2027-01-05');
assert.equal(calc1a.diasRestantes, 26);
assert.equal(calc1a.status, 'ALERTA_PROXIMO_VENCIMENTO');
assert.equal(calc1a.alertaUrgenteEmpregados, false);

// 3. Data de referência padrão deve usar a data atual (e não a data fixa antiga '2026-10-24')
const hojeIso = formatIsoDate(new Date());
const calcHoje = calcularVencimentoFormulario(hojeIso, undefined, '6_MESES');
assert.equal(calcHoje.diasRestantes, 180);
assert.equal(calcHoje.status, 'VALIDO');

// 4. isFormularioVencido recalcula dinamicamente mesmo se statusVencimento salvo estiver desatualizado
const basePaciente = PACIENTES_TEST_FIXTURES[0];
const pacCom1Ano = {
  ...basePaciente,
  formulario: {
    dataEmissao: '2026-01-05',
    dataVencimento: '2026-07-04',
    prazoValidade: '1_ANO' as const,
    statusVencimento: 'VENCIDO' as const,
  },
};
assert.equal(isFormularioVencido(pacCom1Ano, '2026-12-10'), false);

const pacCom6Meses = {
  ...basePaciente,
  formulario: {
    dataEmissao: '2026-01-05',
    dataVencimento: '2026-07-04',
    prazoValidade: '6_MESES' as const,
    statusVencimento: 'VALIDO' as const,
  },
};
assert.equal(isFormularioVencido(pacCom6Meses, '2026-12-10'), true);

console.log('✓ Todos os testes de validade configurável do formulário passaram!');
