'use strict';
const { z } = require('zod');
const { Visit, Visitor } = require('../../models');

const enumOf = (a) => z.enum(Visit.rawAttributes[a].type.values);
const uuid = z.string().uuid();
const plate = z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,15}$/, 'Placa inválida');
const when = z.coerce.date();

const visitorRef = z.object({
  documentType: z.enum(Visitor.rawAttributes.documentType.type.values).default('CC'),
  documentNumber: z.string().trim().min(3).max(30), fullName: z.string().trim().min(2).max(200),
  phone: z.string().trim().max(30).nullable().optional(), companyName: z.string().trim().max(150).nullable().optional(),
}).strict();

const common = {
  visitType: enumOf('visitType').default('guest'), purpose: z.string().trim().max(255).nullable().optional(),
  validFrom: when.optional(), validUntil: when.optional(), expectedArrival: when.nullable().optional(), expectedDeparture: when.nullable().optional(),
  companionsCount: z.coerce.number().int().min(0).max(50).default(0),
  companions: z.array(z.object({ fullName: z.string().trim().min(2).max(200), documentNumber: z.string().trim().max(30).nullable().optional() }).strict()).max(50).optional(),
  vehiclePlate: plate.nullable().optional(), vehicleType: enumOf('vehicleType').nullable().optional(), notes: z.string().max(1000).nullable().optional(),
};

module.exports = {
  create: z.object({
    unitId: uuid, visitorId: uuid.optional(), visitor: visitorRef.optional(),
    ...common,
    // Solo personal de portería: ingreso sin preautorización (autorizó por teléfono/citófono) y entrada inmediata
    authorizationMethod: enumOf('authorizationMethod').default('preauthorized'),
    authorizedByPersonId: uuid.nullable().optional(), checkIn: z.boolean().default(false), accessPointId: uuid.nullable().optional(),
  }).strict().refine((v) => v.visitorId || v.visitor, { message: 'Indica visitorId o los datos del visitante', path: ['visitor'] }),
  update: z.object({ ...common }).partial().strict().omit({ visitType: true }),
  checkIn: z.object({ accessPointId: uuid.nullable().optional(), vehiclePlate: plate.nullable().optional(), notes: z.string().max(1000).nullable().optional() }).strict().default({}),
  checkInByQr: z.object({ qrToken: z.string().trim().min(16).max(64), accessPointId: uuid.nullable().optional(), vehiclePlate: plate.nullable().optional() }).strict(),
  checkOut: z.object({ accessPointId: uuid.nullable().optional(), notes: z.string().max(1000).nullable().optional() }).strict().default({}),
  reason: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
  query: z.object({
    unitId: uuid.optional(), status: enumOf('status').optional(), visitType: enumOf('visitType').optional(), visitorId: uuid.optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
};
