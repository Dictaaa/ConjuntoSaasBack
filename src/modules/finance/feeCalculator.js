'use strict';
const { toCents } = require('../../core/money');
const { Unprocessable } = require('../../core/errors');

/**
 * Valor (en centavos) que una tarifa asigna a una vivienda según el método de cálculo del concepto:
 *   fixed          -> amount
 *   by_coefficient -> totalAmount × coeficiente(%) / 100
 *   by_area        -> amountPerM2 × área privada (o construida)
 */
function amountCents(concept, schedule, unit) {
  switch (concept.calculationMethod) {
    case 'fixed': return toCents(schedule.amount || 0);
    case 'by_coefficient': return Math.round(toCents(schedule.totalAmount || 0) * Number(unit.coefficient) / 100);
    case 'by_area': return Math.round(toCents(schedule.amountPerM2 || 0) * Number(unit.privateAreaM2 || unit.builtAreaM2 || 0));
    default: throw Unprocessable(`El método de cálculo "${concept.calculationMethod}" no admite facturación masiva`);
  }
}
/** Campo de la tarifa que exige cada método. */
const REQUIRED_FIELD = { fixed: 'amount', by_coefficient: 'totalAmount', by_area: 'amountPerM2' };
module.exports = { amountCents, REQUIRED_FIELD };
