'use strict';
const { z } = require('zod');
const { MaintenancePlan } = require('../../models');

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const P = MaintenancePlan.rawAttributes;
const checklistItem = z.union([z.string().trim().min(1).max(255), z.object({ description: z.string().trim().min(1).max(255) }).strict()]);

const base = z.object({
  assetId: uuid.nullable(), categoryId: uuid.nullable(), assignedProviderId: uuid.nullable(), assignedEmployeeId: uuid.nullable(),
  title: z.string().trim().min(3).max(200), description: z.string().max(4000).nullable(),
  intervalValue: z.coerce.number().int().min(1).max(1000), intervalUnit: z.enum(P.intervalUnit.type.values),
  startDate: date, lastDoneDate: date.nullable(), nextDueDate: date, advanceNoticeDays: z.coerce.number().int().min(0).max(365),
  estimatedCost: z.coerce.number().min(0).max(1e12).nullable(), estimatedDurationMinutes: z.coerce.number().int().min(1).max(100000).nullable(),
  priority: z.enum(P.priority.type.values), checklist: z.array(checklistItem).max(100), isActive: z.boolean(),
}).strict();

module.exports = {
  create: base.partial().required({ title: true, intervalValue: true }),
  update: base.partial(),
  query: z.object({ assetId: uuid.optional(), categoryId: uuid.optional(), isActive: z.enum(['true', 'false']).transform((x) => x === 'true').optional() }),
  due: z.object({ days: z.coerce.number().int().min(0).max(365).default(30) }),
};
