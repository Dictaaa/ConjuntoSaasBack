'use strict';
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { AccessPoint } = require('../../models');

const type = z.enum(AccessPoint.rawAttributes.accessPointType.type.values);
const base = z.object({
  buildingId: z.string().uuid().nullable(), code: z.string().trim().toUpperCase().min(1).max(30), name: z.string().trim().min(1).max(120),
  accessPointType: type, locationDescription: z.string().max(255).nullable(), deviceInfo: z.record(z.any()), isActive: z.boolean(),
}).strict();

const service = new BaseService(AccessPoint, { searchFields: ['code', 'name'], filters: ['accessPointType', 'isActive'], sortFields: ['code', 'name'], defaultSort: [['code', 'ASC']] });
module.exports = crudRouter({ service, permission: 'access', schemas: {
  create: base.partial().required({ code: true, name: true }), update: base.partial(),
  query: z.object({ accessPointType: type.optional(), isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } });
