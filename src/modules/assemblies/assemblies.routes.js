'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./assemblies.service');
const att = require('./attendance.service');
const prx = require('./proxies.service');
const vot = require('./votings.service');
const dec = require('./decisions.service');
const v = require('./assemblies.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);
const staff = authorize('assemblies.update');
const view = authorize('assemblies.view');
const owner = authorize('assemblies.vote', 'assemblies.update');                  // el propietario otorga poderes; la administración también
const p = (schema) => validate({ params: idParams, body: schema });

const r = express.Router();
r.get('/', view, validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.post('/', authorize('assemblies.create'), validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.get('/:id', view, validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.patch('/:id', staff, p(v.update), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.delete('/:id', authorize('assemblies.delete'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
r.put('/:id/agenda', staff, p(v.agenda), route(async (req) => ok(await svc.replaceAgenda(req.ctx, req.params.id, req.body.items))));

// Ciclo de vida
r.post('/:id/convene', staff, p(v.convene), route(async (req) => ok(await svc.convene(req.ctx, req.params.id, req.body))));
r.post('/:id/start', staff, validate({ params: idParams }), route(async (req) => ok(await svc.start(req.ctx, req.params.id))));
r.post('/:id/end', staff, validate({ params: idParams }), route(async (req) => ok(await svc.end(req.ctx, req.params.id))));
r.post('/:id/cancel', staff, p(v.reason), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id, req.body.reason, 'cancelled'))));
r.post('/:id/postpone', staff, p(v.reason), route(async (req) => ok(await svc.cancel(req.ctx, req.params.id, req.body.reason, 'postponed'))));
r.get('/:id/quorum', staff, validate({ params: idParams }), route(async (req) => ok(await svc.quorumReport(req.ctx, req.params.id))));
r.get('/:id/minutes', view, validate({ params: idParams }), route(async (req) => ok(await svc.minutes(req.ctx, req.params.id))));

// Asistencia
r.get('/:id/attendances', staff, validate({ params: idParams }), route(async (req) => ok(await att.list(req.ctx, req.params.id))));
r.post('/:id/attendances', authorize('assemblies.vote', 'assemblies.update'), p(v.attendance), route(async (req) => created(await att.checkIn(req.ctx, req.params.id, req.body))));
r.post('/:id/attendances/:attId/check-out', staff, validate({ params: v.attendanceParams }), route(async (req) => ok(await att.checkOut(req.ctx, req.params.id, req.params.attId))));
r.post('/:id/attendances/:attId/recheck', staff, validate({ params: v.attendanceParams }), route(async (req) => ok(await att.recheck(req.ctx, req.params.id, req.params.attId))));
r.post('/:id/attendances/:attId/voting-right', staff, validate({ params: v.attendanceParams, body: v.votingRight }), route(async (req) => ok(await att.override(req.ctx, req.params.id, req.params.attId, req.body))));

// Poderes
r.get('/:id/proxies', view, validate({ params: idParams }), route(async (req) => ok(await prx.list(req.ctx, req.params.id))));
r.post('/:id/proxies', owner, p(v.proxy), route(async (req) => created(await prx.create(req.ctx, req.params.id, req.body))));
r.post('/:id/proxies/:proxyId/validate', staff, validate({ params: v.proxyParams }), route(async (req) => ok(await prx.validate(req.ctx, req.params.id, req.params.proxyId))));
r.post('/:id/proxies/:proxyId/reject', staff, validate({ params: v.proxyParams, body: v.reason }), route(async (req) => ok(await prx.reject(req.ctx, req.params.id, req.params.proxyId, req.body.reason))));
r.post('/:id/proxies/:proxyId/revoke', owner, validate({ params: v.proxyParams }), route(async (req) => ok(await prx.revoke(req.ctx, req.params.id, req.params.proxyId))));

// Votaciones y decisiones de esta asamblea
r.get('/:id/votings', authorize('votings.view', 'assemblies.view'), validate({ params: idParams }), route(async (req) => ok(await vot.listByAssembly(req.ctx, req.params.id))));
r.post('/:id/votings', authorize('votings.create'), p(v.voting), route(async (req) => created(await vot.create(req.ctx, req.params.id, req.body))));
r.get('/:id/decisions', view, validate({ params: idParams }), route(async (req) => ok((await dec.list(req.ctx, { assemblyId: req.params.id, limit: 100 })).rows)));
r.post('/:id/decisions', staff, p(v.decision), route(async (req) => created(await dec.createFor(req.ctx, req.params.id, req.body))));
module.exports = r;
