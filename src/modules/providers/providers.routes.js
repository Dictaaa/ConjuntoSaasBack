'use strict';
const express = require('express');
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter, idParams } = require('../../core/crudRouter');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { Provider, ProviderRating, WorkOrder } = require('../../models');

const P = Provider.rawAttributes;
const enumOf = (a) => z.enum(P[a].type.values);
const opt = (n) => z.string().trim().max(n).nullable();
const base = z.object({
  providerType: enumOf('providerType'), personKind: enumOf('personKind'), taxIdType: enumOf('taxIdType'), taxId: z.string().trim().min(3).max(30), taxIdDv: z.string().length(1).nullable(),
  legalName: z.string().trim().min(2).max(200), tradeName: opt(200), contactName: opt(150), email: z.string().email().max(254).nullable(), phone: opt(30), mobile: opt(30),
  address: z.string().max(500).nullable(), website: opt(200), taxRegime: opt(60), withholdingRate: z.coerce.number().min(0).max(100).nullable(),
  servicesDescription: z.string().max(4000).nullable(), status: enumOf('status'), isRecommended: z.boolean(), showInDirectory: z.boolean(), notes: z.string().max(2000).nullable(),
}).strict();

const service = new BaseService(Provider, { searchFields: ['legalName', 'tradeName', 'taxId'], filters: ['providerType', 'status', 'isRecommended'], sortFields: ['legalName', 'ratingAvg', 'createdAt'], defaultSort: [['legalName', 'ASC']] });
const r = express.Router();
r.get('/:id/ratings', authorize('providers.view'), validate({ params: idParams }), route(async (req) => {
  await service.findOrFail(req.ctx, req.params.id);
  return ok(await ProviderRating.findAll({ where: { providerId: req.params.id }, include: [{ model: WorkOrder, as: 'workOrder', attributes: ['id', 'orderNumber', 'title'] }], order: [['createdAt', 'DESC']] }));
}));
r.use('/', crudRouter({ service, permission: 'providers', schemas: { create: base.partial().required({ taxId: true, legalName: true }), update: base.partial(),
  query: z.object({ providerType: enumOf('providerType').optional(), status: enumOf('status').optional(), isRecommended: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } }));
module.exports = r;
