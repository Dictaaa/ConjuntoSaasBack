'use strict';
const express = require('express');
const svc = require('./invoices.service');
const v = require('./invoices.validator');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const r = express.Router();
r.post('/generate-monthly', authorize('invoices.create'), validate({ body: v.generateMonthly }), route(async (req) => created(await svc.generateMonthly(req.ctx, req.body))));
r.post('/:id/issue', authorize('invoices.update'), validate({ params: idParams }), route(async (req) => ok(await svc.issue(req.ctx, req.params.id))));
r.post('/:id/void', authorize('invoices.void'), validate({ params: idParams, body: v.void }), route(async (req) => ok(await svc.void(req.ctx, req.params.id, req.body.reason))));
r.post('/:id/items', authorize('invoices.update'), validate({ params: idParams, body: v.item }), route(async (req) => created(await svc.addItem(req.ctx, req.params.id, req.body))));
r.delete('/:id/items/:itemId', authorize('invoices.update'), validate({ params: v.itemParams }), route(async (req) => ok(await svc.removeItem(req.ctx, req.params.id, req.params.itemId))));

r.use('/', crudRouter({ service: svc, permission: 'invoices', schemas: { create: v.create, update: v.update, query: v.query } }));
module.exports = r;
