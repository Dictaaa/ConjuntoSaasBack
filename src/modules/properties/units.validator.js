'use strict';
const { z } = require('zod');
const { Unit } = require('../../models');

const enumOf = (attr) => z.enum(Unit.rawAttributes[attr].type.values);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const pct = z.coerce.number().min(0).max(100);
const area = z.coerce.number().min(0).max(100000);

const base = z.object({
  code: z.string().trim().min(1).max(40),
  number: z.string().trim().max(20).nullable(),
  buildingId: z.string().uuid().nullable(),
  floorId: z.string().uuid().nullable(),
  kind: enumOf('kind'),
  occupancyStatus: enumOf('occupancyStatus'),
  realEstateRegistration: z.string().trim().max(50).nullable(),
  cadastralNumber: z.string().trim().max(50).nullable(),
  builtAreaM2: area.nullable(),
  privateAreaM2: area.nullable(),
  terraceAreaM2: area.nullable(),
  bedrooms: z.coerce.number().int().min(0).max(50).nullable(),
  bathrooms: z.coerce.number().int().min(0).max(50).nullable(),
  stratum: z.coerce.number().int().min(1).max(6).nullable(),
  coefficient: pct,                       // coeficiente de copropiedad (%)
  expenseCoefficient: pct.nullable(),     // módulo de contribución (%)
  deliveryDate: date.nullable(),
  isActive: z.boolean(),
  notes: z.string().max(2000).nullable(),
}).strict();

module.exports = {
  create: base.partial().required({ code: true }),
  update: base.partial(),
  query: z.object({
    buildingId: z.string().uuid().optional(), floorId: z.string().uuid().optional(),
    kind: enumOf('kind').optional(), occupancyStatus: enumOf('occupancyStatus').optional(),
    isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  }),
  transferOwnership: z.object({
    personId: z.string().uuid(),
    ownershipPercentage: z.coerce.number().gt(0).max(100).default(100),
    replaceCurrent: z.boolean().default(true), // true = traspaso (cierra propietarios actuales); false = agrega copropietario
    startDate: date.optional(),
    acquisitionType: z.string().max(40).optional(),
    deedNumber: z.string().max(60).optional(),
    deedDate: date.optional(),
    notary: z.string().max(100).optional(),
    notes: z.string().max(2000).optional(),
  }).strict(),
};
