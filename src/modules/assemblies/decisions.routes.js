'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./decisions.service');
const v = require('./assemblies.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.decisionQuery);
const r = express.Router();
r.get('/', authorize('assemblies.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('assemblies.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.patch('/:id', authorize('assemblies.update'), validate({ params: idParams, body: v.decisionUpdate }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.post('/:id/followups', authorize('assemblies.update'), validate({ params: idParams, body: v.followup }), route(async (req) => created(await svc.followUp(req.ctx, req.params.id, req.body))));
module.exports = r;
