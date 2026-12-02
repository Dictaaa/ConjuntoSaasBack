'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./reservations.service');
const v = require('./reservations.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);
const staff = authorize('reservations.approve');           // administración
const mine = authorize('reservations.create', 'reservations.update'); // residente (sobre sus viviendas) o personal

const r = express.Router();
r.get('/', authorize('reservations.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('reservations.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('reservations.create'), validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));

r.post('/:id/approve', staff, validate({ params: idParams }), route(async (req) => ok(await svc.approve(req.ctx, req.params.id))));
r.post('/:id/reject', staff, validate({ params: idParams, body: v.reject }), route(async (req) => ok(await svc.reject(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/cancel', mine, validate({ params: idParams, body: v.cancel }), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/check-in', staff, validate({ params: idParams }), route(async (req) => ok(await svc.checkIn(req.ctx, req.params.id))));
r.post('/:id/check-out', staff, validate({ params: idParams }), route(async (req) => ok(await svc.checkOut(req.ctx, req.params.id))));
r.post('/:id/deposit', staff, validate({ params: idParams, body: v.deposit }), route(async (req) => ok(await svc.setDeposit(req.ctx, req.params.id, req.body))));
r.post('/:id/damages', staff, validate({ params: idParams, body: v.damage }), route(async (req) => created(await svc.reportDamage(req.ctx, req.params.id, req.body))));
r.post('/:id/damages/:damageId/resolve', staff, validate({ params: v.damageParams, body: v.resolveDamage }), route(async (req) => ok(await svc.resolveDamage(req.ctx, req.params.id, req.params.damageId, req.body))));
r.put('/:id/guests', mine, validate({ params: idParams, body: v.guests }), route(async (req) => ok(await svc.setGuests(req.ctx, req.params.id, req.body.guests))));
r.post('/:id/rate', mine, validate({ params: idParams, body: v.rate }), route(async (req) => ok(await svc.rate(req.ctx, req.params.id, req.body.rating))));
module.exports = r;
