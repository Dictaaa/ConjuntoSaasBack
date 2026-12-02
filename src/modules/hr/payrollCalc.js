'use strict';
/**
 * Liquidación de nómina (funciones PURAS: sin base de datos, fáciles de auditar y probar).
 * Es nómina INTERNA de la copropiedad. Simplificaciones declaradas:
 *  - Mes comercial de 30 días; todo se redondea al peso.
 *  - Incapacidades: primeros 2 días al 100 % a cargo del empleador; desde el 3.º al 66,67 % (mínimo un SMMLV/30 diario).
 *  - Licencias remuneradas y vacaciones se pagan como días normales (sin auxilio de transporte).
 *  - Si hay varios contratos en el periodo se liquida el vigente al final (sin partir el periodo entre contratos).
 */
const { addDays } = require('../../core/tz');

const round = (n) => Math.round(n);
const d30 = (s) => { const [y, m, d] = s.split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); return { y, m, d: (m === 2 && d === last) || d > 30 ? 30 : d }; };
/** Días comerciales (30/360) entre dos fechas inclusive: 1-feb → 28-feb = 30. */
function commercialDays(from, to) {
  if (to < from) return 0;
  const a = d30(from), b = d30(to);
  return (b.y - a.y) * 360 + (b.m - a.m) * 30 + (b.d - a.d) + 1;
}
const calendarDays = (from, to) => (to < from ? 0 : Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1);
const overlapDays = (a1, a2, b1, b2) => calendarDays(a1 > b1 ? a1 : b1, a2 < b2 ? a2 : b2);

function calculatePayroll({ contract, period, params: P, absence = {}, overtime = [] }) {
  const salary = Number(contract.baseSalary), integral = contract.salaryType === 'integral', smmlv = Number(P.smmlv);
  const start = period.start > contract.startDate ? period.start : contract.startDate;
  const end = contract.endDate && contract.endDate < period.end ? contract.endDate : period.end;
  const employedDays = period.type === 'weekly' ? calendarDays(start, end) : commercialDays(start, end);
  const unpaid = absence.unpaid || 0, absent = absence.absent || 0, incap = absence.incapacity || 0, vacation = absence.vacation || 0, paidLeave = absence.paidLeave || 0;
  const daily = salary / 30;

  const paidSalaryDays = Math.max(0, employedDays - unpaid - absent - incap);
  const salaryPay = round(daily * paidSalaryDays);
  const incapPay = incap > 0 ? round(daily * Math.min(2, incap) + (incap > 2 ? Math.max((daily * 2) / 3, smmlv / 30) * (incap - 2) : 0)) : 0;
  const transportDays = Math.max(0, employedDays - unpaid - absent - incap - vacation - paidLeave);
  const transportEligible = !integral && contract.receivesTransportAllowance !== false && salary <= P.transportCapSmmlv * smmlv;
  const transport = transportEligible ? round((Number(P.transportAllowance) / 30) * transportDays) : 0;
  const overtimePay = integral ? 0 : overtime.reduce((s, o) => s + round(Number(o.amount)), 0);
  const earningsTotal = salaryPay + incapPay + overtimePay + transport;

  // Ingreso Base de Cotización: sin auxilio de transporte; salario integral cotiza sobre el 70 %; piso 1 SMMLV y tope 25 SMMLV (proporcionales)
  const factor = employedDays / 30;
  let ibc = integral ? round(salary * P.integralFactor * factor) : salaryPay + incapPay + overtimePay;
  ibc = Math.min(Math.max(ibc, round(smmlv * P.ibcMinSmmlv * factor)), round(smmlv * P.ibcMaxSmmlv * factor));
  const monthlyIbc = factor > 0 ? ibc / factor : 0;
  const solidarity = [...P.solidarity].sort((a, b) => b.fromSmmlv - a.fromSmmlv).find((t) => monthlyIbc / smmlv >= t.fromSmmlv);

  const items = []; let n = 0;
  const add = (itemType, conceptCode, name, base, rate, amount) => { if (amount > 0 || itemType === 'earning') items.push({ itemType, conceptCode, name, baseAmount: base, rate, amount, sortOrder: n++ }); };
  add('earning', 'SALARY', 'Salario', salary, null, salaryPay);
  add('earning', 'INCAPACITY', 'Incapacidad', null, null, incapPay);
  add('earning', 'OVERTIME', 'Horas extra y recargos', null, null, overtimePay);
  add('earning', 'TRANSPORT', 'Auxilio de transporte', Number(P.transportAllowance), null, transport);
  const health = round((ibc * P.healthEePct) / 100), pension = round((ibc * P.pensionEePct) / 100), fsp = solidarity ? round((ibc * solidarity.pct) / 100) : 0;
  add('deduction', 'HEALTH_EE', 'Salud (empleado)', ibc, P.healthEePct, health);
  add('deduction', 'PENSION_EE', 'Pensión (empleado)', ibc, P.pensionEePct, pension);
  add('deduction', 'SOLIDARITY', 'Fondo de solidaridad pensional', ibc, solidarity ? solidarity.pct : 0, fsp);
  const deductionsTotal = health + pension + fsp;

  const exonerated = P.exonerated && monthlyIbc < 10 * smmlv;
  const arlRate = P.arlPct[contract.arlRiskClass || 1];
  const er = [['HEALTH_ER', 'Salud (empleador)', exonerated ? 0 : P.healthErPct], ['PENSION_ER', 'Pensión (empleador)', P.pensionErPct], ['ARL', `ARL riesgo ${contract.arlRiskClass || 1}`, arlRate],
    ['CCF', 'Caja de compensación', P.cajaPct], ['SENA', 'SENA', exonerated ? 0 : P.senaPct], ['ICBF', 'ICBF', exonerated ? 0 : P.icbfPct]];
  let employerTotal = 0;
  for (const [code, name, rate] of er) { const a = round((ibc * rate) / 100); employerTotal += a; add('employer_contribution', code, name, ibc, rate, a); }

  const prestBase = salaryPay + incapPay + overtimePay + transport;               // cesantías y prima incluyen el auxilio de transporte
  const cesantias = integral ? 0 : round((prestBase * P.cesantiasPct) / 100);
  const provisions = [['CESANTIAS', 'Cesantías', prestBase, P.cesantiasPct, cesantias], ['INT_CESANTIAS', 'Intereses sobre cesantías', cesantias, P.interesCesantiasPct, integral ? 0 : round((cesantias * P.interesCesantiasPct) / 100)],
    ['PRIMA', 'Prima de servicios', prestBase, P.primaPct, integral ? 0 : round((prestBase * P.primaPct) / 100)], ['VACATIONS', 'Vacaciones', salaryPay, P.vacacionesPct, round((salaryPay * P.vacacionesPct) / 100)]];
  let provisionsTotal = 0;
  for (const [code, name, base, rate, a] of provisions) { provisionsTotal += a; add('provision', code, name, base, rate, a); }

  return { employedDays, paidSalaryDays, items, ibc, totals: { earningsTotal, deductionsTotal, employerTotal, provisionsTotal, netPay: earningsTotal - deductionsTotal,
    employerCost: earningsTotal + employerTotal + provisionsTotal } };
}
module.exports = { calculatePayroll, commercialDays, calendarDays, overlapDays, round };
