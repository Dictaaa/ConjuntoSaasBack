'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./overtime.service');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');
const { OvertimeRecord } = require('../../models');

const O = OvertimeRecord.rawAttributes, uuid = z.string().uuid(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const create = z.object({ employeeId: uuid.optional(), workDate: date, overtimeType: z.enum(O.overtimeType.type.values), hours: z.coerce.number().gt(0).max(12), notes: z.string().max(1000).nullable().optional(), approve: z.boolean().optional() }).strict();
const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), employeeId: uuid.optional(), status: z.enum(O.status.type.values).optional(),
  overtimeType: z.enum(O.overtimeType.type.values).optional(), from: date.optional(), to: date.optional() });
const hr = authorize('employees.update');

const r = express.Router();
r.get('/', authorize('attendance.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('attendance.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));   // el empleado solo ve los suyos (baseWhere)
r.post('/', authorize('attendance.create'), validate({ body: create }), route(async (req) => created(await svc.request(req.ctx, req.body))));
r.post('/:id/approve', hr, validate({ params: idParams }), route(async (req) => ok(await svc.approve(req.ctx, req.params.id))));
r.post('/:id/reject', hr, validate({ params: idParams, body: z.object({ reason: z.string().trim().min(3).max(500) }).strict() }), route(async (req) => ok(await svc.reject(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/cancel', authorize('attendance.create'), validate({ params: idParams }), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id))));
module.exports = r;
