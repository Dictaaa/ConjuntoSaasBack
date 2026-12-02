'use strict';
/** Historial de accesos (tabla particionada por mes). Solo lectura; los eventos los generan check-in/out y la portería. */
const express = require('express');
const { z } = require('zod');
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { AccessEvent, AccessPoint, Visitor, Unit } = require('../../models');

class EventsService extends BaseService {
  constructor() {
    super(AccessEvent, { filters: ['direction', 'result', 'subjectType', 'unitId', 'accessPointId', 'visitorId', 'plate'], sortFields: ['occurredAt'], defaultSort: [['occurredAt', 'DESC']],
      listInclude: [{ model: AccessPoint, as: 'accessPoint', attributes: ['id', 'code', 'name'] }, { model: Visitor, as: 'visitor', attributes: ['id', 'fullName', 'documentNumber'] }, { model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
  }
  queryWhere(_c, q) {
    const and = [];
    if (q.from) and.push({ occurredAt: { [Op.gte]: `${q.from}T00:00:00Z` } });
    if (q.to) and.push({ occurredAt: { [Op.lte]: `${q.to}T23:59:59Z` } });
    return and.length ? { [Op.and]: and } : {};
  }
}
const svc = new EventsService();
const AE = AccessEvent.rawAttributes;
const query = z.object({
  page: z.coerce.number().int().min(1).optional(), limit: z.coerce.number().int().min(1).max(100).optional(),
  direction: z.enum(AE.direction.type.values).optional(), result: z.enum(AE.result.type.values).optional(), subjectType: z.enum(AE.subjectType.type.values).optional(),
  unitId: z.string().uuid().optional(), accessPointId: z.string().uuid().optional(), visitorId: z.string().uuid().optional(), plate: z.string().max(15).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const r = express.Router();
r.get('/', authorize('access.view'), validate({ query }), route(async (req) => { const { rows, meta } = await svc.list(req.ctx, req.query); return ok(rows, meta); }));
module.exports = r;
