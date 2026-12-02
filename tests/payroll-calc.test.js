'use strict';
/** Cálculo de nómina: funciones puras con cifras verificables a mano (valores FICTICIOS: SMMLV 1.500.000 y auxilio 200.000). */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calculatePayroll, commercialDays, overlapDays } = require('../src/modules/hr/payrollCalc');
const { DEFAULTS } = require('../src/modules/hr/hrParams');

const P = { ...DEFAULTS, smmlv: 1500000, transportAllowance: 200000 };
const contract = (o = {}) => ({ baseSalary: 1800000, salaryType: 'ordinary', startDate: '2025-01-01', endDate: null, arlRiskClass: 1, receivesTransportAllowance: true, ...o });
const march = { start: '2026-03-01', end: '2026-03-31', type: 'monthly' };
const calc = (o = {}) => calculatePayroll({ contract: contract(o.contract), period: o.period || march, params: o.params || P, absence: o.absence, overtime: o.overtime });
const amt = (r, code) => (r.items.find((i) => i.conceptCode === code) || { amount: 0 }).amount;

test('mes comercial: 30 días sin importar si el mes tiene 28 o 31', () => {
  assert.equal(commercialDays('2026-02-01', '2026-02-28'), 30);
  assert.equal(commercialDays('2026-01-01', '2026-01-31'), 30);
  assert.equal(commercialDays('2026-03-16', '2026-03-31'), 15);
  assert.equal(commercialDays('2026-02-16', '2026-02-28'), 15);
  assert.equal(commercialDays('2026-03-10', '2026-03-09'), 0);
  assert.equal(overlapDays('2026-03-25', '2026-04-05', '2026-03-01', '2026-03-31'), 7);
});

test('mes completo: salario 1.800.000 con auxilio de transporte', () => {
  const r = calc();
  assert.deepEqual([amt(r, 'SALARY'), amt(r, 'TRANSPORT'), r.totals.earningsTotal], [1800000, 200000, 2000000]);
  assert.deepEqual([amt(r, 'HEALTH_EE'), amt(r, 'PENSION_EE'), amt(r, 'SOLIDARITY'), r.totals.deductionsTotal, r.totals.netPay], [72000, 72000, 0, 144000, 1856000]);
  assert.equal(r.ibc, 1800000);                                                                                    // el auxilio de transporte no cotiza
  assert.deepEqual(['HEALTH_ER', 'PENSION_ER', 'ARL', 'CCF', 'SENA', 'ICBF'].map((c) => amt(r, c)), [153000, 216000, 9396, 72000, 36000, 54000]);
  assert.deepEqual(['CESANTIAS', 'INT_CESANTIAS', 'PRIMA', 'VACATIONS'].map((c) => amt(r, c)), [166600, 19992, 166600, 75060]);   // cesantías y prima incluyen el transporte; vacaciones no
  assert.equal(r.totals.employerCost, 2000000 + 540396 + 428252);
});

test('ingreso a mitad de mes y días sin pago reducen salario y transporte', () => {
  const half = calc({ contract: { startDate: '2026-03-16' } });
  assert.deepEqual([half.employedDays, amt(half, 'SALARY'), amt(half, 'TRANSPORT'), half.ibc], [15, 900000, 100000, 900000]);
  const unpaid = calc({ absence: { unpaid: 3, absent: 2 } });
  assert.deepEqual([unpaid.paidSalaryDays, amt(unpaid, 'SALARY'), amt(unpaid, 'TRANSPORT')], [25, 1500000, 166667]);
  const vac = calc({ absence: { vacation: 5 } });                                                                  // vacaciones: se paga el salario completo, pero no hay transporte
  assert.deepEqual([amt(vac, 'SALARY'), amt(vac, 'TRANSPORT')], [1800000, 166667]);
  const out = calc({ contract: { endDate: '2026-03-20' } });
  assert.deepEqual([out.employedDays, amt(out, 'SALARY')], [20, 1200000]);                                         // retiro el día 20
});

test('incapacidad: 2 primeros días al 100 %, el resto al 66,67 % con piso de un SMMLV diario', () => {
  const r = calc({ absence: { incapacity: 5 } });
  assert.equal(amt(r, 'SALARY'), 1500000);                                                                         // 25 días trabajados
  assert.equal(amt(r, 'INCAPACITY'), 120000 + 3 * 50000);                                                          // 2 × 60.000 + 3 × max(40.000, 1.500.000/30)
  assert.equal(r.ibc, 1500000 + 270000);
});

test('tope del auxilio de transporte: más de 2 SMMLV no lo recibe', () => {
  assert.equal(amt(calc({ contract: { baseSalary: 3000000 } }), 'TRANSPORT'), 200000);                              // 3.000.000 = 2 SMMLV: aún lo recibe
  assert.equal(amt(calc({ contract: { baseSalary: 3100000 } }), 'TRANSPORT'), 0);
  assert.equal(amt(calc({ contract: { receivesTransportAllowance: false } }), 'TRANSPORT'), 0);
});

test('fondo de solidaridad pensional desde 4 SMMLV, por tramos', () => {
  const at = (s) => calc({ contract: { baseSalary: s } });
  assert.equal(amt(at(5900000), 'SOLIDARITY'), 0);
  assert.equal(amt(at(6000000), 'SOLIDARITY'), 60000);                                                             // 4 SMMLV exactos: 1 %
  assert.equal(amt(at(7000000), 'SOLIDARITY'), 70000);
  assert.equal(amt(at(24000000), 'SOLIDARITY'), 288000);                                                           // 16 SMMLV: 1,2 %
  assert.equal(amt(at(25500000), 'SOLIDARITY'), 357000);                                                           // 17 SMMLV: 1,4 %
  assert.equal(amt(at(30000000), 'SOLIDARITY'), 600000);                                                           // 20 SMMLV: 2 %
});

test('IBC con piso de 1 SMMLV y tope de 25 SMMLV', () => {
  assert.equal(calc({ contract: { baseSalary: 1400000 } }).ibc, 1500000);                                          // por debajo del mínimo cotiza sobre el mínimo
  assert.equal(calc({ contract: { baseSalary: 60000000, receivesTransportAllowance: false } }).ibc, 37500000);     // 25 × 1.500.000
});

test('salario integral: IBC al 70 %, sin transporte ni cesantías ni prima', () => {
  const r = calc({ contract: { baseSalary: 20000000, salaryType: 'integral', receivesTransportAllowance: false } });
  assert.deepEqual([r.ibc, amt(r, 'TRANSPORT'), amt(r, 'HEALTH_EE'), amt(r, 'SOLIDARITY'), r.totals.netPay], [14000000, 0, 560000, 140000, 18740000]);
  assert.deepEqual(['HEALTH_ER', 'PENSION_ER', 'ARL', 'CCF', 'SENA', 'ICBF'].map((c) => amt(r, c)), [1190000, 1680000, 73080, 560000, 280000, 420000]);
  assert.deepEqual(['CESANTIAS', 'INT_CESANTIAS', 'PRIMA', 'VACATIONS'].map((c) => amt(r, c)), [0, 0, 0, 834000]);   // las vacaciones sí se provisionan
});

test('horas extra suman al devengado y al IBC; ARL por clase de riesgo; exoneración configurable', () => {
  const r = calc({ overtime: [{ amount: 20454.55 }, { amount: 11454.55 }] });
  assert.deepEqual([amt(r, 'OVERTIME'), r.ibc, r.totals.earningsTotal, amt(r, 'HEALTH_EE')], [31910, 1831910, 2031910, 73276]);
  assert.equal(amt(calc({ contract: { arlRiskClass: 3 } }), 'ARL'), 43848);                                         // 2,436 % de 1.800.000
  const ex = calc({ params: { ...P, exonerated: true } });
  assert.deepEqual([amt(ex, 'HEALTH_ER'), amt(ex, 'SENA'), amt(ex, 'ICBF'), amt(ex, 'PENSION_ER')], [0, 0, 0, 216000]);   // exonerada: sin salud/SENA/ICBF, sí pensión
});

test('quincena: 15 días comerciales', () => {
  const r = calc({ period: { start: '2026-03-16', end: '2026-03-31', type: 'biweekly' } });
  assert.deepEqual([r.employedDays, amt(r, 'SALARY'), amt(r, 'TRANSPORT')], [15, 900000, 100000]);
});
