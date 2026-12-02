'use strict';
const { Op } = require('sequelize');
const { Holiday, Country } = require('../models');
/** Festivos cargados en la tabla holidays (Colombia). Si está vacía, solo cuentan los domingos/fines de semana. */
async function holidaySet(from, to) {
  const rows = await Holiday.findAll({ where: { holidayDate: { [Op.between]: [from, to] } }, include: [{ model: Country, as: 'country', where: { iso2: 'CO' }, attributes: [] }] });
  return new Set(rows.map((h) => h.holidayDate));
}
module.exports = { holidaySet };
