'use strict';
const { z } = require('zod');
const { Asset } = require('../../models');

const enumOf = (a) => z.enum(Asset.rawAttributes[a].type.values);
const uuid = z.string().uuid();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const opt = (n) => z.string().trim().max(n).nullable();

const base = z.object({
  categoryId: uuid.nullable(), buildingId: uuid.nullable(), commonAreaId: uuid.nullable(), providerId: uuid.nullable(), contractId: uuid.nullable(),
  code: z.string().trim().toUpperCase().min(1).max(40), name: z.string().trim().min(2).max(150), brand: opt(80), model: opt(80), serialNumber: opt(80), locationDescription: opt(255),
  status: enumOf('status'), purchaseDate: date.nullable(), installationDate: date.nullable(), purchaseValue: z.coerce.number().min(0).max(1e13).nullable(),
  warrantyUntil: date.nullable(), usefulLifeYears: z.coerce.number().int().min(1).max(100).nullable(), specifications: z.record(z.any()), notes: z.string().max(4000).nullable(),
}).strict();

module.exports = {
  create: base.partial().required({ code: true, name: true }),
  update: base.partial(),
  query: z.object({ categoryId: uuid.optional(), buildingId: uuid.optional(), commonAreaId: uuid.optional(), providerId: uuid.optional(), status: enumOf('status').optional() }),
  history: z.object({ id: uuid }),
};
