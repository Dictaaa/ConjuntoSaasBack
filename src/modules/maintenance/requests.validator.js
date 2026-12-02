'use strict';
const { z } = require('zod');
const { MaintenanceRequest } = require('../../models');

const uuid = z.string().uuid();
const R = MaintenanceRequest.rawAttributes;
const base = z.object({
  categoryId: uuid.nullable(), assetId: uuid.nullable(), unitId: uuid.nullable(), buildingId: uuid.nullable(), commonAreaId: uuid.nullable(), requestedByPersonId: uuid.nullable(),
  locationDescription: z.string().max(255).nullable(), title: z.string().trim().min(3).max(200), description: z.string().max(5000).nullable(), priority: z.enum(R.priority.type.values),
}).strict();
module.exports = {
  create: base.partial().required({ title: true }),
  update: base.partial(),
  approve: z.object({ priority: z.enum(R.priority.type.values).optional() }).strict().default({}),
  reason: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
  query: z.object({ status: z.enum(R.status.type.values).optional(), priority: z.enum(R.priority.type.values).optional(), categoryId: uuid.optional(), assetId: uuid.optional(), unitId: uuid.optional() }),
  fromPqrs: z.object({ title: z.string().trim().min(3).max(200).optional(), priority: z.enum(R.priority.type.values).optional(), categoryId: uuid.nullable().optional(),
    assetId: uuid.nullable().optional(), buildingId: uuid.nullable().optional(), commonAreaId: uuid.nullable().optional(), locationDescription: z.string().max(255).nullable().optional() }).strict().default({}),
};
