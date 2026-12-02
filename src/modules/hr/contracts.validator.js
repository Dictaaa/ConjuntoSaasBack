'use strict';
const { z } = require('zod');
const { EmploymentContract, EmployeeHistoryEvent } = require('../../models');

const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const C = EmploymentContract.rawAttributes;
const base = z.object({
  employeeId: uuid, positionId: uuid.nullable(), documentId: uuid.nullable(), contractType: z.enum(C.contractType.type.values), salaryType: z.enum(C.salaryType.type.values),
  startDate: date, endDate: date.nullable(), baseSalary: z.coerce.number().min(0).max(1e11), receivesTransportAllowance: z.boolean(), weeklyHours: z.coerce.number().min(1).max(60),
  arlRiskClass: z.coerce.number().int().min(1).max(5).nullable(), trialPeriodEnd: date.nullable(), signedAt: date.nullable(),
}).strict();

module.exports = {
  create: base.partial().required({ employeeId: true, contractType: true, startDate: true, baseSalary: true }).extend({ status: z.enum(['draft', 'active']).optional() }).strict(),
  update: base.partial().omit({ employeeId: true }),
  renew: z.object({ newEndDate: date.nullable().optional(), newSalary: z.coerce.number().min(0).max(1e11).optional(), contractType: z.enum(C.contractType.type.values).optional() }).strict().default({}),
  salaryChange: z.object({ newSalary: z.coerce.number().gt(0).max(1e11), effectiveDate: date, reason: z.string().trim().min(3).max(500) }).strict(),
  terminate: z.object({ terminationDate: date, reason: z.string().trim().min(3).max(1000), withJustCause: z.boolean().default(false) }).strict(),
  event: z.object({ eventType: z.enum(EmployeeHistoryEvent.rawAttributes.eventType.type.values), eventDate: date, description: z.string().trim().min(3).max(1000) }).strict(),
  query: z.object({ employeeId: uuid.optional(), status: z.enum(C.status.type.values).optional(), contractType: z.enum(C.contractType.type.values).optional() }),
  expiring: z.object({ days: z.coerce.number().int().min(1).max(365).default(60) }),
};
