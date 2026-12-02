'use strict';
const express = require('express');
const svc = require('./payments.service');
const v = require('./payments.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');
const { z } = require('zod');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);

const r = express.Router();
r.get('/', authorize('payments.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('payments.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('payments.create'), validate({ body: v.create }), route(async (req) => {
  if (req.body.autoConfirm && !req.ctx.isPlatformAdmin && !req.ctx.permissions.has('payments.confirm')) {
    const { Forbidden } = require('../../core/errors'); throw Forbidden('Permiso requerido: payments.confirm', 'PERMISSION_DENIED');
  }
  return created(await svc.create(req.ctx, req.body));
}));
r.post('/:id/confirm', authorize('payments.confirm'), validate({ params: idParams, body: v.confirm }), route(async (req) => ok(await svc.confirm(req.ctx, req.params.id, req.body))));
r.post('/:id/reject', authorize('payments.confirm'), validate({ params: idParams, body: v.reason }), route(async (req) => ok(await svc.reject(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/reverse', authorize('payments.reverse'), validate({ params: idParams, body: v.reason }), route(async (req) => ok(await svc.reverse(req.ctx, req.params.id, req.body.reason))));
r.delete('/:id', authorize('payments.delete'), validate({ params: idParams }), route(async (req) => svc.remove(req.ctx, req.params.id))); // responde 409: no se eliminan pagos
module.exports = r;
