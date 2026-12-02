'use strict';
const express = require('express');
const svc = require('./assets.service');
const v = require('./assets.validator');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');

const r = express.Router();
// El QR pegado en el equipo abre su ficha (lo escanea el técnico)
r.get('/by-qr/:code', authorize('assets.view'), route(async (req) => ok(await svc.byQr(req.ctx, req.params.code))));
r.get('/:id/history', authorize('assets.view'), validate({ params: v.history }), route(async (req) => ok(await svc.history(req.ctx, req.params.id))));
r.use('/', crudRouter({ service: svc, permission: 'assets', schemas: { create: v.create, update: v.update, query: v.query } }));
module.exports = r;
