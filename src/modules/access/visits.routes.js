'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./visits.service');
const v = require('./visits.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);
/** Un rechazo registrado (refused) se responde tal cual: ya se hizo commit de la alerta y del evento. */
const done = (out, okFn = ok) => (out.refused ? { status: out.status, body: out.body } : okFn(out.visit));

const r = express.Router();
// Portería
r.get('/on-site', authorize('visitors.check_in'), route(async (req) => ok(await svc.onSite(req.ctx))));
r.post('/check-in-by-qr', authorize('visitors.check_in'), validate({ body: v.checkInByQr }), route(async (req) => done(await svc.checkInByQr(req.ctx, req.body))));
r.post('/:id/check-in', authorize('visitors.check_in'), validate({ params: idParams, body: v.checkIn }), route(async (req) => done(await svc.performCheckIn(req.ctx, req.params.id, { ...req.body, method: 'manual' }))));
r.post('/:id/check-out', authorize('visitors.check_out'), validate({ params: idParams, body: v.checkOut }), route(async (req) => ok(await svc.checkOut(req.ctx, req.params.id, req.body))));
r.post('/:id/deny', authorize('visitors.check_in'), validate({ params: idParams, body: v.reason }), route(async (req) => ok(await svc.deny(req.ctx, req.params.id, req.body.reason))));

// Residente (sus viviendas) y portería
r.get('/', authorize('visitors.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('visitors.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('visitors.create'), validate({ body: v.create }), route(async (req) => done(await svc.createVisit(req.ctx, req.body), created)));
r.patch('/:id', authorize('visitors.update'), validate({ params: idParams, body: v.update }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.post('/:id/cancel', authorize('visitors.update'), validate({ params: idParams }), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id))));
module.exports = r;
