'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./contracts.service');
const v = require('./contracts.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional() }).merge(v.query);
const hr = authorize('employees.update');
const r = express.Router();
// Los contratos contienen salarios: solo quien tiene permiso de nómina o de administración de personal
r.get('/expiring', authorize('payroll.view', 'employees.update'), validate({ query: v.expiring }), route(async (req) => ok(await svc.expiring(req.ctx, req.query.days))));
r.get('/', authorize('payroll.view', 'employees.update'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('payroll.view', 'employees.update'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('employees.create'), validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', hr, validate({ params: idParams, body: v.update }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.post('/:id/activate', hr, validate({ params: idParams }), route(async (req) => ok(await svc.activate(req.ctx, req.params.id))));
r.post('/:id/renew', hr, validate({ params: idParams, body: v.renew }), route(async (req) => created(await svc.renew(req.ctx, req.params.id, req.body))));
r.post('/:id/salary-change', hr, validate({ params: idParams, body: v.salaryChange }), route(async (req) => ok(await svc.salaryChange(req.ctx, req.params.id, req.body))));
module.exports = r;
