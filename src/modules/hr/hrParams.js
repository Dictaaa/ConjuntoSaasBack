'use strict';
/**
 * Parámetros laborales del conjunto (política `payroll.params`, y opcionalmente `payroll.params.<año>` que la complementa).
 * OBLIGATORIOS (cambian cada año y NO se asumen): smmlv, transportAllowance.
 * El resto trae valores por defecto de la normativa colombiana que el contador DEBE confirmar y puede sobrescribir.
 */
const { getPolicy } = require('../../core/policies');
const { AppError } = require('../../core/errors');

const DEFAULTS = {
  healthEePct: 4, pensionEePct: 4, healthErPct: 8.5, pensionErPct: 12, cajaPct: 4, senaPct: 2, icbfPct: 3,
  exonerated: false,                                   // exoneración de salud/SENA/ICBF (art. 114-1 E.T.): depende de si la copropiedad es contribuyente de renta
  arlPct: { 1: 0.522, 2: 1.044, 3: 2.436, 4: 4.35, 5: 6.96 },
  cesantiasPct: 8.33, interesCesantiasPct: 12, primaPct: 8.33, vacacionesPct: 4.17,
  transportCapSmmlv: 2, integralFactor: 0.7, integralMinSmmlv: 13, ibcMinSmmlv: 1, ibcMaxSmmlv: 25, trialMaxMonths: 2,
  solidarity: [{ fromSmmlv: 4, pct: 1 }, { fromSmmlv: 16, pct: 1.2 }, { fromSmmlv: 17, pct: 1.4 }, { fromSmmlv: 18, pct: 1.6 }, { fromSmmlv: 19, pct: 1.8 }, { fromSmmlv: 20, pct: 2 }],
  // Factor sobre el valor de la hora por cada hora trabajada (recargos: solo el adicional; extras: valor total de la hora).
  // Las tasas de recargo dominical/festivo y nocturno cambiaron con la reforma laboral de 2025: VERIFICA estos valores.
  overtime: { day_overtime: 1.25, night_overtime: 1.75, night_surcharge: 0.35, sunday_holiday_day: 0.75, sunday_holiday_night: 1.1, sunday_holiday_overtime_day: 2.0, sunday_holiday_overtime_night: 2.5 },
};
const merge = (a, b) => ({ ...a, ...b, arlPct: { ...a.arlPct, ...(b && b.arlPct) }, overtime: { ...a.overtime, ...(b && b.overtime) } });

/** Con required=false (p. ej. horas extra) no exige smmlv/transporte. */
async function getParams(ctx, year, { required = true } = {}) {
  const base = (await getPolicy(ctx, 'payroll.params', null)) || {};
  const yearly = year ? (await getPolicy(ctx, `payroll.params.${year}`, null)) || {} : {};
  const p = merge(merge(DEFAULTS, base), yearly);
  if (required && !(Number(p.smmlv) > 0 && Number(p.transportAllowance) >= 0 && p.transportAllowance !== undefined)) {
    throw new AppError(422, 'PAYROLL_PARAMS_MISSING', `Faltan los parámetros laborales ${year || ''}: configura la política "payroll.params" (o "payroll.params.${year || 'AAAA'}") con smmlv y transportAllowance, p. ej. {"smmlv": 1750905, "transportAllowance": 249095} con los valores decretados.`);
  }
  return p;
}
module.exports = { DEFAULTS, getParams };
