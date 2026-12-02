'use strict';
const express = require('express');
const svc = require('./commonAreas.service');
const v = require('./commonAreas.validator');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created, noContent } = require('../../core/http');

const r = express.Router();
// Residentes consultan disponibilidad (anónima); el personal ve qué vivienda reservó
r.get('/:id/availability', authorize('common_areas.view'), validate({ params: idParams, query: v.availability }),
  route(async (req) => ok(await svc.availability(req.ctx, req.params.id, req.query.date, req.ctx.isPlatformAdmin || req.ctx.permissions.has('reservations.approve')))));
r.put('/:id/schedules', authorize('common_areas.update'), validate({ params: idParams, body: v.schedules }), route(async (req) => ok(await svc.setSchedules(req.ctx, req.params.id, req.body.schedules))));
r.put('/:id/restrictions', authorize('common_areas.update'), validate({ params: idParams, body: v.restrictions }), route(async (req) => ok(await svc.setRestrictions(req.ctx, req.params.id, req.body.restrictions))));
r.get('/:id/blackouts', authorize('common_areas.view'), validate({ params: idParams }), route(async (req) => ok(await svc.listBlackouts(req.ctx, req.params.id))));
r.post('/:id/blackouts', authorize('common_areas.update'), validate({ params: idParams, body: v.blackout }), route(async (req) => created(await svc.addBlackout(req.ctx, req.params.id, req.body))));
r.delete('/:id/blackouts/:blackoutId', authorize('common_areas.update'), validate({ params: v.blackoutParams }), route(async (req) => { await svc.removeBlackout(req.ctx, req.params.id, req.params.blackoutId); return noContent(); }));

r.use('/', crudRouter({ service: svc, permission: 'common_areas', schemas: { create: v.create, update: v.update, query: v.query } }));
module.exports = r;
