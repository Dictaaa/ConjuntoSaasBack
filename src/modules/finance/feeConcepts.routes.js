'use strict';
const { z } = require('zod');
const BaseService = require('../../core/BaseService');
const { crudRouter } = require('../../core/crudRouter');
const { FeeConcept } = require('../../models');

const enumOf = (a) => z.enum(FeeConcept.rawAttributes[a].type.values);
const base = z.object({
  code: z.string().trim().toUpperCase().min(1).max(30), name: z.string().trim().min(1).max(150),
  conceptType: enumOf('conceptType'), description: z.string().max(2000).nullable(), calculationMethod: enumOf('calculationMethod'),
  defaultAmount: z.coerce.number().min(0).nullable(), isRecurring: z.boolean(), isTaxable: z.boolean(),
  taxRate: z.coerce.number().min(0).max(100), accruesInterest: z.boolean(),   // ¿genera interés de mora?
  paymentPriority: z.coerce.number().int().min(1).max(1000),                   // orden de imputación de pagos
  incomeAccountId: z.string().uuid().nullable(), receivableAccountId: z.string().uuid().nullable(),
  sortOrder: z.coerce.number().int(), isActive: z.boolean(),
}).strict();

const service = new BaseService(FeeConcept, { searchFields: ['code', 'name'], filters: ['conceptType', 'isActive', 'calculationMethod'],
  sortFields: ['code', 'name', 'sortOrder'], defaultSort: [['sortOrder', 'ASC'], ['code', 'ASC']] });

// Permiso: módulo "invoices" (el contador administra conceptos y tarifas)
module.exports = crudRouter({ service, permission: 'invoices', schemas: {
  create: base.partial().required({ code: true, name: true, conceptType: true }), update: base.partial(),
  query: z.object({ conceptType: enumOf('conceptType').optional(), calculationMethod: enumOf('calculationMethod').optional(),
    isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }) } });
