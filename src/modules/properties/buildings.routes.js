'use strict';
/** Ejemplo del patrón mínimo: un CRUD completo con BaseService + crudRouter, sin código repetido. */
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { Building } = require('../../models');

const type = z.enum(Building.rawAttributes.buildingType.type.values);
const base = z.object({
  parentId: z.string().uuid().nullable(), buildingType: type, code: z.string().trim().min(1).max(30), name: z.string().trim().min(1).max(150),
  floorsCount: z.coerce.number().int().min(0).max(200).nullable(), basementsCount: z.coerce.number().int().min(0).max(20),
  hasElevator: z.boolean(), elevatorsCount: z.coerce.number().int().min(0).max(50), description: z.string().max(2000).nullable(),
  sortOrder: z.coerce.number().int(), isActive: z.boolean(),
}).strict();

const service = new BaseService(Building, { searchFields: ['code', 'name'], filters: ['buildingType', 'parentId', 'isActive'],
  sortFields: ['code', 'name', 'sortOrder'], defaultSort: [['sortOrder', 'ASC'], ['code', 'ASC']] });

module.exports = crudRouter({ service, permission: 'buildings',
  schemas: { create: base.partial().required({ code: true, name: true }), update: base.partial(),
    query: z.object({ buildingType: type.optional(), parentId: z.string().uuid().optional() }) } });
