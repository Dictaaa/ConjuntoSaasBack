'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./attendance.service');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');
const { AttendanceRecord } = require('../../models');

const A = AttendanceRecord.rawAttributes, uuid = z.string().uuid(), date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const mark = z.object({ employeeId: uuid.optional(), source: z.enum(A.checkInSource.type.values).optional(), latitude: z.coerce.number().min(-90).max(90).optional(), longitude: z.coerce.number().min(-180).max(180).optional() }).strict().default({});
const adjust = z.object({ checkInAt: z.coerce.date().nullable(), checkOutAt: z.coerce.date().nullable(), status: z.enum(A.status.type.values), notes: z.string().trim().min(3).max(1000) }).partial({ checkInAt: true, checkOutAt: true, status: true }).strict();
const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(200).optional(), employeeId: uuid.optional(), status: z.enum(A.status.type.values).optional(), from: date.optional(), to: date.optional() });

const r = express.Router();
r.get('/summary', authorize('employees.update'), validate({ query: z.object({ from: date, to: date, employeeId: uuid.optional() }) }), route(async (req) => ok(await svc.summary(req.ctx, req.query))));
r.get('/', authorize('attendance.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, { limit: 100, ...req.query }); return ok(rows, meta); }));
r.get('/:id', authorize('attendance.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));   // el empleado solo ve los suyos (baseWhere)
r.post('/check-in', authorize('attendance.create'), validate({ body: mark }), route(async (req) => created(await svc.checkIn(req.ctx, req.body))));
r.post('/check-out', authorize('attendance.create'), validate({ body: mark }), route(async (req) => ok(await svc.checkOut(req.ctx, req.body))));
r.patch('/:id', authorize('employees.update'), validate({ params: idParams, body: adjust }), route(async (req) => ok(await svc.adjust(req.ctx, req.params.id, req.body))));
module.exports = r;
