'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./pqrs.service');
const v = require('./pqrs.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);

const r = express.Router();
r.get('/stats', authorize('pqrs.assign'), validate({ query: v.stats }), route(async (req) => ok(await svc.stats(req.ctx, req.query))));
r.get('/', authorize('pqrs.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('pqrs.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('pqrs.create'), validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));

// Gestión (personal)
r.post('/:id/assign', authorize('pqrs.assign'), validate({ params: idParams, body: v.assign }), route(async (req) => ok(await svc.assign(req.ctx, req.params.id, req.body.userId))));
r.post('/:id/status', authorize('pqrs.assign'), validate({ params: idParams, body: v.status }), route(async (req) => ok(await svc.changeStatus(req.ctx, req.params.id, req.body))));
r.post('/:id/responses', authorize('pqrs.respond'), validate({ params: idParams, body: v.response }), route(async (req) => created(await svc.respond(req.ctx, req.params.id, req.body))));
// Solicitante o personal
r.post('/:id/comments', authorize('pqrs.create', 'pqrs.respond'), validate({ params: idParams, body: v.comment }), route(async (req) => created(await svc.comment(req.ctx, req.params.id, req.body))));
r.post('/:id/close', authorize('pqrs.create'), validate({ params: idParams, body: v.close }), route(async (req) => ok(await svc.closeByRequester(req.ctx, req.params.id, req.body))));
r.post('/:id/reopen', authorize('pqrs.create'), validate({ params: idParams, body: v.reopen }), route(async (req) => ok(await svc.reopen(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/rate', authorize('pqrs.create'), validate({ params: idParams, body: v.rate }), route(async (req) => ok(await svc.rate(req.ctx, req.params.id, req.body))));
// Convertir el ticket en una solicitud de mantenimiento ya aprobada (queda enlazada en ambos sentidos)
const toMaintenance = require('../maintenance/requests.validator').fromPqrs;
r.post('/:id/maintenance-request', authorize('pqrs.assign'), validate({ params: idParams, body: toMaintenance }), route(async (req) => created(await require('../maintenance/requests.service').createFromPqrs(req.ctx, req.params.id, req.body))));
module.exports = r;
