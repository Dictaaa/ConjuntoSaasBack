'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./leaves.service');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');
const { LeaveRequest } = require('../../models');

const L = LeaveRequest.rawAttributes, uuid = z.string().uuid(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const create = z.object({ employeeId: uuid.optional(), leaveType: z.enum(L.leaveType.type.values), startDate: date, endDate: date, reason: z.string().trim().max(1000).nullable().optional(),
  isPaid: z.boolean().optional(), certificateDocumentId: uuid.nullable().optional(), approve: z.boolean().optional() }).strict();
const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), employeeId: uuid.optional(), status: z.enum(L.status.type.values).optional(),
  leaveType: z.enum(L.leaveType.type.values).optional(), from: date.optional(), to: date.optional() });
const hr = authorize('employees.update');

const r = express.Router();
r.get('/', authorize('attendance.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('attendance.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('attendance.create'), validate({ body: create }), route(async (req) => created(await svc.request(req.ctx, req.body))));
r.post('/:id/approve', hr, validate({ params: idParams }), route(async (req) => ok(await svc.approve(req.ctx, req.params.id))));
r.post('/:id/reject', hr, validate({ params: idParams, body: z.object({ reason: z.string().trim().min(3).max(500) }).strict() }), route(async (req) => ok(await svc.reject(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/cancel', authorize('attendance.create'), validate({ params: idParams }), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id))));
module.exports = r;
