'use strict';
/**
 *   GET  /expenses/summary                       cuentas por pagar (saldo, vencido, por vencer, pagado en el mes)
 *   GET  /expenses/payments · /payments/:id      comprobantes de egreso
 *   CRUD /expenses                               (editar/eliminar según el estado; ver expenses.service.js)
 *   POST /expenses/:id/approve                   borrador → aprobado            (expenses.approve)
 *   POST /expenses/:id/void                      anular { reason }              (expenses.approve)
 *   POST /expenses/:id/payments                  registrar un pago              (expenses.update)
 *   POST /expenses/:id/payments/:paymentId/reverse  { reason }                  (expenses.approve)
 */
const express = require('express');
const { z } = require('zod');
const svc = require('./expenses.service');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { Expense, ExpensePayment } = require('../../models');

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const money = z.coerce.number().min(0).max(1e12);
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const enumOf = (Model, a) => z.enum(Model.rawAttributes[a].type.values);

const base = z.object({
  description: z.string().trim().min(3).max(2000),
  expenseCategoryId: uuid.nullable(),
  providerId: uuid.nullable(),
  contractId: uuid.nullable(),
  documentId: uuid.nullable(),
  providerInvoiceNumber: z.string().trim().max(60).nullable(),
  expenseDate: date,
  dueDate: date.nullable(),
  subtotal: money,
  taxTotal: money,
  withholdingTotal: money,
  withholdingDetail: z.record(z.coerce.number().min(0)).nullable(),
  notes: z.string().max(2000).nullable(),
}).strict();

const query = z.object({
  status: enumOf(Expense, 'status').optional(),
  providerId: uuid.optional(),
  expenseCategoryId: uuid.optional(),
  from: date.optional(),
  to: date.optional(),
  payable: bool.optional(),
  overdue: bool.optional(),
});
const paymentsQuery = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  search: z.string().max(100).optional(),
  status: enumOf(ExpensePayment, 'status').optional(),
  bankAccountId: uuid.optional(),
  from: date.optional(),
  to: date.optional(),
}).passthrough();
const pay = z.object({
  amount: z.coerce.number().positive().max(1e12),
  paymentDate: date.optional(),
  paymentMethod: enumOf(ExpensePayment, 'paymentMethod').default('bank_transfer'),
  bankAccountId: uuid.nullable().optional(),
  reference: z.string().trim().max(100).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
}).strict();
const reason = z.object({ reason: z.string().trim().min(5).max(500) }).strict();
const paymentParams = z.object({ id: uuid, paymentId: uuid });

const r = express.Router();
r.get('/summary', authorize('expenses.view'), route(async (req) => ok(await svc.summary(req.ctx))));
r.get('/payments', authorize('expenses.view'), validate({ query: paymentsQuery }), route(async (req) => {
  const { rows, meta } = await svc.listPayments(req.ctx, req.query);
  return ok(rows, meta);
}));
r.get('/payments/:id', authorize('expenses.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getPayment(req.ctx, req.params.id))));
r.post('/:id/approve', authorize('expenses.approve'), validate({ params: idParams }), route(async (req) => ok(await svc.approve(req.ctx, req.params.id))));
r.post('/:id/void', authorize('expenses.approve'), validate({ params: idParams, body: reason }), route(async (req) => ok(await svc.void(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/payments', authorize('expenses.update'), validate({ params: idParams, body: pay }), route(async (req) => ok(await svc.pay(req.ctx, req.params.id, req.body))));
r.post('/:id/payments/:paymentId/reverse', authorize('expenses.approve'), validate({ params: paymentParams, body: reason }),
  route(async (req) => ok(await svc.reversePayment(req.ctx, req.params.id, req.params.paymentId, req.body.reason))));
r.use('/', crudRouter({ service: svc, permission: 'expenses', schemas: {
  create: base.partial().required({ description: true, subtotal: true }), update: base.partial(), query } }));

module.exports = r;
