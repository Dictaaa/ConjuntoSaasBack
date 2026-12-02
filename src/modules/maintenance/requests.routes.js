'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./requests.service');
const v = require('./requests.validator');
const wv = require('./workOrders.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);
const manager = authorize('work_orders.assign');

const r = express.Router();
r.get('/', authorize('maintenance.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('maintenance.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('maintenance.create'), validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', authorize('maintenance.update'), validate({ params: idParams, body: v.update }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.post('/:id/approve', manager, validate({ params: idParams, body: v.approve }), route(async (req) => ok(await svc.approve(req.ctx, req.params.id, req.body))));
r.post('/:id/reject', manager, validate({ params: idParams, body: v.reason }), route(async (req) => ok(await svc.reject(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/cancel', manager, validate({ params: idParams }), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id))));
r.post('/:id/convert', manager, validate({ params: idParams, body: wv.fromRequest }), route(async (req) => created(await svc.convert(req.ctx, req.params.id, req.body))));
r.delete('/:id', authorize('maintenance.delete'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
module.exports = r;
