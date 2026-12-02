'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./shifts.service');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');
const { EmployeeShift } = require('../../models');

const uuid = z.string().uuid(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const one = z.object({ employeeId: uuid, shiftId: uuid, workDate: date, postAccessPointId: uuid.nullable().optional(), postDescription: z.string().max(150).nullable().optional(), notes: z.string().max(1000).nullable().optional() }).strict();
const bulk = z.object({ employeeIds: z.array(uuid).min(1).max(100), shiftId: uuid, dates: z.array(date).min(1).max(62), postAccessPointId: uuid.nullable().optional(), postDescription: z.string().max(150).nullable().optional() }).strict();
const patch = z.object({ status: z.enum(EmployeeShift.rawAttributes.status.type.values), notes: z.string().max(1000).nullable().optional(), postAccessPointId: uuid.nullable().optional(), postDescription: z.string().max(150).nullable().optional() }).partial().strict();
const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(200).optional(), employeeId: uuid.optional(), shiftId: uuid.optional(),
  postAccessPointId: uuid.optional(), status: z.enum(EmployeeShift.rawAttributes.status.type.values).optional(), from: date.optional(), to: date.optional() });

const r = express.Router();
r.get('/coverage', authorize('shifts.create'), validate({ query: z.object({ from: date, to: date }) }), route(async (req) => ok(await svc.coverage(req.ctx, req.query))));
r.get('/', authorize('shifts.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, { limit: 100, ...req.query }); return ok(rows, meta); }));
r.get('/:id', authorize('shifts.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('shifts.create'), validate({ body: one }), route(async (req) => created(await svc.schedule(req.ctx, req.body))));
r.post('/bulk', authorize('shifts.create'), validate({ body: bulk }), route(async (req) => created(await svc.bulk(req.ctx, req.body))));
r.patch('/:id', authorize('shifts.update'), validate({ params: idParams, body: patch }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.post('/:id/swap', authorize('shifts.update'), validate({ params: idParams, body: z.object({ replacedByEmployeeId: uuid }).strict() }), route(async (req) => created(await svc.swap(req.ctx, req.params.id, req.body.replacedByEmployeeId))));
r.delete('/:id', authorize('shifts.delete'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
module.exports = r;
