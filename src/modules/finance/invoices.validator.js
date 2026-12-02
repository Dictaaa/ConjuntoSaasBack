'use strict';
const { z } = require('zod');
const { Invoice } = require('../../models');

const enumOf = (a) => z.enum(Invoice.rawAttributes[a].type.values);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const money = z.coerce.number().min(0).max(1e12);

const item = z.object({
  feeConceptId: z.string().uuid().nullable().optional(),
  description: z.string().trim().min(1).max(255),
  quantity: z.coerce.number().positive().max(1e6).default(1),
  unitPrice: z.coerce.number().min(-1e12).max(1e12),
  discountAmount: money.default(0),
  taxRate: z.coerce.number().min(0).max(100).default(0),
}).strict();

module.exports = {
  create: z.object({
    unitId: z.string().uuid(),
    billedPersonId: z.string().uuid().nullable().optional(),
    fiscalPeriodId: z.string().uuid().nullable().optional(),
    invoiceType: enumOf('invoiceType').default('administration'),
    issueDate: date.optional(),
    dueDate: date,
    notes: z.string().max(2000).nullable().optional(),
    items: z.array(item).min(1).max(100),
  }).strict(),
  update: z.object({ billedPersonId: z.string().uuid().nullable(), dueDate: date, notes: z.string().max(2000).nullable() }).partial().strict(),
  item,
  itemParams: z.object({ id: z.string().uuid(), itemId: z.string().uuid() }),
  void: z.object({ reason: z.string().trim().min(5).max(500) }).strict(),
  generateMonthly: z.object({
    year: z.coerce.number().int().min(2000).max(2100),
    month: z.coerce.number().int().min(1).max(12),
    feeConceptId: z.string().uuid(),
    issue: z.boolean().default(false),   // true = emite directamente; false = quedan en borrador para revisar
    dueDate: date.optional(),            // por defecto: día de vencimiento de billing_settings
  }).strict(),
  query: z.object({
    unitId: z.string().uuid().optional(), status: enumOf('status').optional(), invoiceType: enumOf('invoiceType').optional(),
    fiscalPeriodId: z.string().uuid().optional(),
  }),
};
