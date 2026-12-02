'use strict';
const express = require('express');
const { z } = require('zod');
const svc = require('./announcements.service');
const v = require('./announcements.validator');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');

const list = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(), sort: z.string().max(100).optional(), search: z.string().max(100).optional() }).merge(v.query);
const staff = authorize('announcements.publish');

const r = express.Router();
r.get('/', authorize('announcements.view'), validate({ query: list }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.get('/:id', authorize('announcements.view'), validate({ params: idParams }), route(async (req) => ok(await svc.getById(req.ctx, req.params.id))));
r.post('/', authorize('announcements.create'), validate({ body: v.create }), route(async (req) => created(await svc.create(req.ctx, req.body))));
r.patch('/:id', authorize('announcements.update'), validate({ params: idParams, body: v.update }), route(async (req) => ok(await svc.update(req.ctx, req.params.id, req.body))));
r.delete('/:id', authorize('announcements.delete'), validate({ params: idParams }), route(async (req) => { await svc.remove(req.ctx, req.params.id); return noContent(); }));

r.get('/:id/audience', staff, validate({ params: idParams }), route(async (req) => ok(await svc.audience(req.ctx, req.params.id))));
r.post('/:id/publish', staff, validate({ params: idParams }), route(async (req) => ok(await svc.publish(req.ctx, req.params.id))));
r.post('/:id/archive', staff, validate({ params: idParams }), route(async (req) => ok(await svc.archive(req.ctx, req.params.id))));
r.get('/:id/recipients', staff, validate({ params: idParams }), route(async (req) => ok(await svc.recipients(req.ctx, req.params.id))));
r.post('/:id/remind', staff, validate({ params: idParams }), route(async (req) => ok(await svc.remind(req.ctx, req.params.id))));
// Residente
r.post('/:id/read', authorize('announcements.view'), validate({ params: idParams }), route(async (req) => ok(await svc.markRead(req.ctx, req.params.id))));
r.post('/:id/confirm', authorize('announcements.view'), validate({ params: idParams }), route(async (req) => ok(await svc.confirm(req.ctx, req.params.id))));
module.exports = r;
