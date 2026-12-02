'use strict';
const { z } = require('zod');
const { PqrsRequest } = require('../../models');

const enumOf = (a) => z.enum(PqrsRequest.rawAttributes[a].type.values);
const uuid = z.string().uuid();
const rating = z.coerce.number().int().min(1).max(5);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

module.exports = {
  create: z.object({
    requestType: enumOf('requestType'), categoryId: uuid.nullable().optional(), unitId: uuid.nullable().optional(),
    subject: z.string().trim().min(3).max(255), description: z.string().trim().min(3).max(10000),
    priority: enumOf('priority').optional(), channel: enumOf('channel').optional(),
    isAnonymous: z.boolean().default(false), isConfidential: z.boolean().default(false),
    requesterPersonId: uuid.nullable().optional(),     // solo personal: registrar a nombre de un residente
  }).strict(),
  status: z.object({ status: enumOf('status'), notes: z.string().trim().max(1000).optional(), resolutionSummary: z.string().trim().max(5000).optional() }).strict(),
  assign: z.object({ userId: uuid.nullable() }).strict(),
  response: z.object({ responseText: z.string().trim().min(3).max(10000), isFinal: z.boolean().default(false), channel: enumOf('channel').default('app') }).strict(),
  comment: z.object({ body: z.string().trim().min(1).max(5000), isInternal: z.boolean().default(false) }).strict(),
  close: z.object({ rating: rating.optional(), comment: z.string().trim().max(2000).optional() }).strict().default({}),
  reopen: z.object({ reason: z.string().trim().min(5).max(1000) }).strict(),
  rate: z.object({ rating, comment: z.string().trim().max(2000).optional() }).strict(),
  stats: z.object({ from: date.optional(), to: date.optional() }),
  query: z.object({
    status: enumOf('status').optional(), requestType: enumOf('requestType').optional(), categoryId: uuid.optional(), priority: enumOf('priority').optional(),
    unitId: uuid.optional(), assignedToUserId: uuid.optional(), overdue: bool.optional(), mine: bool.optional(), from: date.optional(), to: date.optional(),
  }),
};
