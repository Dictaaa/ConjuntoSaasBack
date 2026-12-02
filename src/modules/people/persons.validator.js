'use strict';
const { z } = require('zod');
const { Person } = require('../../models');

const enumOf = (a) => z.enum(Person.rawAttributes[a].type.values);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD');
const opt = (max) => z.string().trim().max(max).nullable();

const base = z.object({
  personKind: enumOf('personKind'),
  documentType: enumOf('documentType'),
  documentNumber: z.string().trim().min(3).max(30),
  firstName: opt(100), lastName: opt(100), legalName: opt(200),
  birthDate: date.nullable(), nationality: opt(60),
  email: z.string().email().max(254).nullable(),
  phone: opt(30), mobile: opt(30), whatsapp: opt(30),
  occupation: opt(120), correspondenceAddress: z.string().max(500).nullable(),
  notes: z.string().max(2000).nullable(), isActive: z.boolean(),
}).strict();

module.exports = {
  create: base.partial().required({ documentNumber: true }).superRefine((v, c) => {
    const legal = v.personKind === 'legal';
    if (legal && !v.legalName) c.addIssue({ code: 'custom', path: ['legalName'], message: 'Requerido para persona jurídica' });
    if (!legal && !v.firstName) c.addIssue({ code: 'custom', path: ['firstName'], message: 'Requerido para persona natural' });
  }),
  update: base.partial(),
  query: z.object({ documentType: enumOf('documentType').optional(), personKind: enumOf('personKind').optional(),
    isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }),
};
