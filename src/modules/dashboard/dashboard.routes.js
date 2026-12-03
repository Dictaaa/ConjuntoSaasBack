'use strict';
/** GET /dashboard/admin y /dashboard/portal: indicadores de inicio según los permisos del usuario (ver dashboard.service.js). */
const express = require('express');
const svc = require('./dashboard.service');
const { route, ok } = require('../../core/http');

const r = express.Router();
r.get('/admin', route(async (req) => ok(await svc.admin(req.ctx))));
r.get('/portal', route(async (req) => ok(await svc.portal(req.ctx))));
module.exports = r;
