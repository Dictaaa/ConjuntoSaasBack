'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./workOrders.service');
const v = require('./workOrders.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);
const manager = authorize('work_orders.assign');         // administración
const tech = authorize('work_orders.update');            // técnico asignado (o administración): el servicio solo le deja ver sus órdenes
const body = (schema) => validate({ params: idParams, body: schema });

const r = express.Router();
r.get('/', authorize('work_orders.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('work_orders.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('work_orders.create'), validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', manager, body(v.update), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.delete('/:id', authorize('work_orders.delete'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));

// Administración
r.post('/:id/assign', manager, body(v.assign), route(async (req) => ok(await svc.assign(req.ctx, req.params.id, req.body))));
r.post('/:id/schedule', manager, body(v.schedule), route(async (req) => ok(await svc.schedule(req.ctx, req.params.id, req.body))));
r.post('/:id/cancel', manager, body(v.cancel), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id, req.body))));
r.post('/:id/rework', manager, body(v.reason), route(async (req) => ok(await svc.rework(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/verify', authorize('work_orders.verify'), body(v.verify), route(async (req) => ok(await svc.verify(req.ctx, req.params.id, req.body))));
r.post('/:id/tasks', manager, body(v.task), route(async (req) => created(await svc.addTask(req.ctx, req.params.id, req.body))));
r.delete('/:id/tasks/:taskId', manager, validate({ params: v.taskParams }), route(async (req) => ok(await svc.removeTask(req.ctx, req.params.id, req.params.taskId))));
r.post('/:id/costs', manager, body(v.cost), route(async (req) => created(await svc.addCost(req.ctx, req.params.id, req.body))));
r.delete('/:id/costs/:costId', manager, validate({ params: v.costParams }), route(async (req) => ok(await svc.removeCost(req.ctx, req.params.id, req.params.costId))));
r.post('/:id/expense', authorize('expenses.create'), validate({ params: idParams }), route(async (req) => created(await svc.createExpense(req.ctx, req.params.id))));

// Técnico asignado
r.post('/:id/start', tech, validate({ params: idParams }), route(async (req) => ok(await svc.start(req.ctx, req.params.id))));
r.post('/:id/pause', tech, body(v.reason), route(async (req) => ok(await svc.pause(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/resume', tech, validate({ params: idParams }), route(async (req) => ok(await svc.resume(req.ctx, req.params.id))));
r.post('/:id/complete', tech, body(v.complete), route(async (req) => ok(await svc.complete(req.ctx, req.params.id, req.body))));
r.patch('/:id/tasks/:taskId', tech, validate({ params: v.taskParams, body: v.taskToggle }), route(async (req) => ok(await svc.toggleTask(req.ctx, req.params.id, req.params.taskId, req.body))));
module.exports = r;
