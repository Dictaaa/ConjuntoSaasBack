'use strict';
/** Cartera y estado de cuenta (usan las vistas v_unit_receivables y v_unit_credit_balance; respetan RLS). */
const express = require('express');
const { z } = require('zod');
const { QueryTypes } = require('sequelize');
const { sequelize, Invoice, Payment } = require('../../models');
const { idParams } = require('../../core/crudRouter');
const { ownUnitIds } = require('../../core/ownScope');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { Forbidden } = require('../../core/errors');

const r = express.Router();
const sel = (sql, replacements) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

// Cartera del conjunto (solo personal): vivienda con mayor mora primero
r.get('/receivables', authorize('invoices.create'), validate({ query: z.object({ minOverdue: z.coerce.number().min(0).default(0) }) }),
  route(async (req) => ok(await sel(
    `SELECT * FROM v_unit_receivables WHERE complex_id = :c AND overdue_balance >= :min ORDER BY overdue_balance DESC, unit_code`,
    { c: req.ctx.complexId, min: req.query.minOverdue }))));

// Estado de cuenta de una vivienda: personal o dueño/ocupante de la vivienda
r.get('/units/:id/statement', authorize('invoices.view'), validate({ params: idParams }), route(async (req) => {
  const unitId = req.params.id;
  const own = await ownUnitIds(req.ctx, 'invoices.create');
  if (own && !own.includes(unitId)) throw Forbidden('Esa vivienda no está asociada a tu cuenta', 'NOT_YOUR_UNIT');
  const [[receivable], [credit], openInvoices, recentPayments] = await Promise.all([
    sel(`SELECT * FROM v_unit_receivables WHERE unit_id = :u`, { u: unitId }),
    sel(`SELECT credit_balance FROM v_unit_credit_balance WHERE unit_id = :u`, { u: unitId }),
    Invoice.findAll({ where: { unitId, status: ['issued', 'partially_paid', 'overdue'] }, order: [['dueDate', 'ASC']] }),
    Payment.findAll({ where: { unitId, status: 'confirmed' }, order: [['paymentDate', 'DESC']], limit: 10 }),
  ]);
  return ok({ unitId, receivable: receivable || null, creditBalance: credit ? credit.credit_balance : '0.00', openInvoices, recentPayments });
}));
module.exports = r;
