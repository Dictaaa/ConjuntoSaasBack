'use strict';
const express = require('express');
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok, created } = require('../../core/http');
const { Conflict } = require('../../core/errors');
const { raiseAlert } = require('./accessLog');
const { AccessAlert, AccessPoint, Visitor, Unit } = require('../../models');

const A = AccessAlert.rawAttributes;
const svc = new BaseService(AccessAlert, { filters: ['status', 'severity', 'alertType', 'unitId'], sortFields: ['triggeredAt', 'severity'], defaultSort: [['triggeredAt', 'DESC']],
  listInclude: [{ model: AccessPoint, as: 'accessPoint', attributes: ['id', 'code', 'name'] }, { model: Visitor, as: 'visitor', attributes: ['id', 'fullName', 'documentNumber'] }, { model: Unit, as: 'unit', attributes: ['id', 'code'] }] });

const query = z.object({ page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  status: z.enum(A.status.type.values).optional(), severity: z.enum(A.severity.type.values).optional(), alertType: z.enum(A.alertType.type.values).optional(), unitId: z.string().uuid().optional() });
const manual = z.object({ alertType: z.enum(A.alertType.type.values), severity: z.enum(A.severity.type.values).default('medium'), message: z.string().trim().min(3).max(1000),
  accessPointId: z.string().uuid().nullable().optional(), unitId: z.string().uuid().nullable().optional(), plate: z.string().trim().max(15).nullable().optional() }).strict();

const r = express.Router();
r.get('/', authorize('access.view'), validate({ query }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
r.post('/', authorize('access.create'), validate({ body: manual }), route(async (req) => created(await raiseAlert(req.ctx, req.body)))); // botón de pánico / reporte manual
r.post('/:id/acknowledge', authorize('access.update'), validate({ params: idParams }), route(async (req) => {
  const a = await svc.findOrFail(req.ctx, req.params.id);
  if (a.status !== 'open') throw Conflict('La alerta ya fue atendida');
  await a.update({ status: 'acknowledged', acknowledgedBy: req.ctx.userId, acknowledgedAt: new Date() });
  return ok(await a.reload());
}));
r.post('/:id/resolve', authorize('access.update'), validate({ params: idParams, body: z.object({ notes: z.string().trim().min(3).max(1000), dismissed: z.boolean().default(false) }).strict() }), route(async (req) => {
  const a = await svc.findOrFail(req.ctx, req.params.id);
  if (['resolved', 'dismissed'].includes(a.status)) throw Conflict('La alerta ya está cerrada');
  await a.update({ status: req.body.dismissed ? 'dismissed' : 'resolved', resolvedBy: req.ctx.userId, resolvedAt: new Date(), resolutionNotes: req.body.notes,
    ...(a.acknowledgedAt ? {} : { acknowledgedBy: req.ctx.userId, acknowledgedAt: new Date() }) });
  return ok(await a.reload());
}));
module.exports = r;
