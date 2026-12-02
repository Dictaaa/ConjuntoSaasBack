'use strict';
const express = require('express');
const svc = require('./units.service');
const v = require('./units.validator');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');

const r = express.Router();

// Rutas específicas ANTES del CRUD genérico (/:id)
r.get('/:id/ownerships', authorize('units.view'), validate({ params: idParams }),
  route(async (req) => ok(await svc.ownershipHistory(req.ctx, req.params.id))));
r.post('/:id/ownerships/transfer', authorize('units.update'), validate({ params: idParams, body: v.transferOwnership }),
  route(async (req) => created(await svc.transferOwnership(req.ctx, req.params.id, req.body))));

r.use('/', crudRouter({ service: svc, permission: 'units', schemas: { create: v.create, update: v.update, query: v.query } }));
module.exports = r;
