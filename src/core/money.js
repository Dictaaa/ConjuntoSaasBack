'use strict';
/** Aritmética de dinero en centavos enteros (los DECIMAL de Sequelize llegan como string). */
const toCents = (v) => Math.round(Number(v) * 100);
const fromCents = (c) => (c / 100).toFixed(2);
module.exports = { toCents, fromCents };
