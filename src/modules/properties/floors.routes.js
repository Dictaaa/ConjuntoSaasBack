'use strict';
/** Pisos de cada torre: los usa el formulario de inmuebles y la audiencia de los comunicados. */
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { NotFound } = require('../../core/errors');
const { Floor, Building } = require('../../models');

const uuid = z.string().uuid();
const base = z.object({ buildingId: uuid, levelNumber: z.coerce.number().int().min(-20).max(200), name: z.string().trim().max(60).nullable(), sortOrder: z.coerce.number().int().min(0).max(1000) }).strict();
const inc = [{ model: Building, as: 'building', attributes: ['id', 'code', 'name'] }];

class FloorsService extends BaseService {
  constructor() {
    super(Floor, { searchFields: ['name'], filters: ['buildingId'], sortFields: ['levelNumber', 'sortOrder', 'createdAt'], defaultSort: [['levelNumber', 'ASC']], listInclude: inc, detailInclude: inc });
  }
  async create(ctx, dto) {
    if (!(await Building.count({ where: { id: dto.buildingId, complexId: ctx.complexId } }))) throw NotFound('Torre');
    return super.create(ctx, { sortOrder: dto.levelNumber < 0 ? 0 : dto.levelNumber, ...dto });
  }
}

module.exports = crudRouter({ service: new FloorsService(), permission: 'buildings', schemas: {
  create: base.partial().required({ buildingId: true, levelNumber: true }), update: base.partial().omit({ buildingId: true }), query: z.object({ buildingId: uuid.optional() }) } });
