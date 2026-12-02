'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./payroll.service');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');
const { PayrollPeriod } = require('../../models');

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/), uuid = z.string().uuid();
const P = PayrollPeriod.rawAttributes;
const create = z.object({ periodType: z.enum(P.periodType.type.values).default('monthly'), periodStart: date, periodEnd: date, paymentDate: date.nullable().optional(), notes: z.string().max(1000).nullable().optional() }).strict();
const manual = z.object({ itemType: z.enum(['earning', 'deduction']), name: z.string().trim().min(3).max(150), amount: z.coerce.number().gt(0).max(1e11) }).strict();
const pay = z.object({ paymentMethod: z.enum(['cash', 'bank_transfer', 'bank_deposit', 'check', 'other']).default('bank_transfer'), paymentDate: date.optional() }).strict().default({});
const entryParams = z.object({ id: uuid, entryId: uuid }), itemParams = z.object({ id: uuid, entryId: uuid, itemId: uuid });
const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), status: z.enum(P.status.type.values).optional(), periodType: z.enum(P.periodType.type.values).optional() });

const periods = express.Router();
periods.get('/', authorize('payroll.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
periods.post('/', authorize('payroll.create'), validate({ body: create }), route(async (req) => created(await svc.create(req.ctx, req.body))));
periods.get('/:id', authorize('payroll.view'), validate({ params: idParams }), route(async (req) => ok(await svc.summary(req.ctx, req.params.id))));
periods.delete('/:id', authorize('payroll.update'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
periods.post('/:id/calculate', authorize('payroll.update'), validate({ params: idParams }), route(async (req) => ok(await svc.calculate(req.ctx, req.params.id))));
periods.get('/:id/entries/:entryId', authorize('payroll.view'), validate({ params: entryParams }), route(async (req) => ok(await svc.entry(req.ctx, req.params.id, req.params.entryId))));
periods.post('/:id/entries/:entryId/items', authorize('payroll.update'), validate({ params: entryParams, body: manual }), route(async (req) => created(await svc.addManual(req.ctx, req.params.id, req.params.entryId, req.body))));
periods.delete('/:id/entries/:entryId/items/:itemId', authorize('payroll.update'), validate({ params: itemParams }), route(async (req) => ok(await svc.removeManual(req.ctx, req.params.id, req.params.entryId, req.params.itemId))));
periods.post('/:id/approve', authorize('payroll.approve'), validate({ params: idParams }), route(async (req) => ok(await svc.approve(req.ctx, req.params.id))));
periods.post('/:id/reopen', authorize('payroll.approve'), validate({ params: idParams }), route(async (req) => ok(await svc.reopen(req.ctx, req.params.id))));
periods.post('/:id/pay', authorize('payroll.approve'), validate({ params: idParams, body: pay }), route(async (req) => ok(await svc.pay(req.ctx, req.params.id, req.body))));
periods.post('/:id/expense', authorize('payroll.approve', 'expenses.create'), validate({ params: idParams }), route(async (req) => created(await svc.expense(req.ctx, req.params.id))));

// Desprendibles: cada empleado ve solo los suyos; nómina/RR. HH. ven todos
const slips = express.Router();
slips.get('/mine', route(async (req) => ok(await svc.myPayslips(req.ctx))));
slips.get('/:id', validate({ params: idParams }), route(async (req) => ok(await svc.payslip(req.ctx, req.params.id, req.ctx.isPlatformAdmin || req.ctx.permissions.has('payroll.view')))));
module.exports = { periods, slips };
