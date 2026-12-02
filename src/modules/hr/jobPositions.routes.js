'use strict';
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { JobPosition } = require('../../models');

const cat = z.enum(JobPosition.rawAttributes.category.type.values);
const base = z.object({ code: z.string().trim().toUpperCase().min(1).max(30), name: z.string().trim().min(2).max(120), category: cat, description: z.string().max(2000).nullable(),
  baseSalary: z.coerce.number().min(0).max(1e10).nullable(), isActive: z.boolean() }).strict();
const service = new BaseService(JobPosition, { searchFields: ['code', 'name'], filters: ['category', 'isActive'], sortFields: ['code', 'name'], defaultSort: [['name', 'ASC']] });
module.exports = crudRouter({ service, permission: 'employees', schemas: { create: base.partial().required({ code: true, name: true }), update: base.partial(), query: z.object({ category: cat.optional() }) } });
