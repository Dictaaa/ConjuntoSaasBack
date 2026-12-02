'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./surveys.service');
const v = require('./surveys.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);
const staff = authorize('surveys.update');   // administración (el residente solo tiene view y create = responder)

const r = express.Router();
r.get('/', authorize('surveys.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('surveys.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', staff, validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', staff, validate({ params: idParams, body: v.update }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.put('/:id/questions', staff, validate({ params: idParams, body: v.questions }), route(async (req) => ok(await svc.replaceQuestions(req.ctx, req.params.id, req.body.questions))));
r.post('/:id/publish', staff, validate({ params: idParams }), route(async (req) => ok(await svc.publish(req.ctx, req.params.id))));
r.post('/:id/close', staff, validate({ params: idParams }), route(async (req) => ok(await svc.close(req.ctx, req.params.id))));
r.delete('/:id', staff, validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));
r.get('/:id/results', staff, validate({ params: idParams }), route(async (req) => ok(await svc.results(req.ctx, req.params.id))));
r.post('/:id/respond', authorize('surveys.create'), validate({ params: idParams, body: v.respond }), route(async (req) => created(await svc.respond(req.ctx, req.params.id, req.body))));
module.exports = r;
