'use strict';
const { z } = require('zod');
const { Payment } = require('../../models');

const enumOf = (a) => z.enum(Payment.rawAttributes[a].type.values);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const allocation = z.object({ invoiceId: z.string().uuid(), amount: z.coerce.number().positive() }).strict();

module.exports = {
  create: z.object({
    unitId: z.string().uuid(),
    personId: z.string().uuid().nullable().optional(),
    bankAccountId: z.string().uuid().nullable().optional(),
    paymentDate: date.optional(),
    amount: z.coerce.number().positive().max(1e12),
    paymentMethod: enumOf('paymentMethod').default('bank_transfer'),
    reference: z.string().trim().max(100).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    autoConfirm: z.boolean().default(false),   // recibo de caja: se confirma e imputa de una vez
  }).strict(),
  confirm: z.object({ allocations: z.array(allocation).max(100).optional() }).strict().default({}), // sin allocations = automático (más antiguas primero)
  reason: z.object({ reason: z.string().trim().min(5).max(500) }).strict(),
  query: z.object({ unitId: z.string().uuid().optional(), status: enumOf('status').optional(), paymentMethod: enumOf('paymentMethod').optional() }),
};
