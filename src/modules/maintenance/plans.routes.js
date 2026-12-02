'use strict';
const express = require('express');
const svc = require('./plans.service');
const v = require('./plans.validator');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const r = express.Router();
r.get('/due', authorize('maintenance.view'), validate({ query: v.due }), route(async (req) => ok(await svc.due(req.ctx, req.query.days))));
r.post('/:id/generate', authorize('work_orders.create'), validate({ params: idParams }), route(async (req) => created(await svc.generate(req.ctx, req.params.id))));
r.use('/', crudRouter({ service: svc, permission: 'maintenance', schemas: { create: v.create, update: v.update, query: v.query } }));
module.exports = r;
