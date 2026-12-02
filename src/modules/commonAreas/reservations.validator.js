'use strict';
const { z } = require('zod');
const { Reservation, ReservationGuest } = require('../../models');

const enumOf = (a) => z.enum(Reservation.rawAttributes[a].type.values);
const uuid = z.string().uuid();
const reason = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

module.exports = {
  create: z.object({
    commonAreaId: uuid, unitId: uuid, startsAt: z.coerce.date(), endsAt: z.coerce.date(),
    attendeesCount: z.coerce.number().int().min(1).max(100000).default(1),
    purpose: z.string().trim().max(255).nullable().optional(), notes: z.string().max(1000).nullable().optional(),
    requestedByPersonId: uuid.nullable().optional(),   // solo personal: reserva en nombre de un residente
  }).strict().refine((b) => b.endsAt > b.startsAt, { message: 'endsAt debe ser posterior a startsAt', path: ['endsAt'] }),
  reject: reason, cancel: z.object({ reason: z.string().trim().min(3).max(500) }).strict(),
  deposit: z.object({ status: z.enum(['paid', 'refunded', 'partially_refunded', 'retained']), paymentId: uuid.nullable().optional() }).strict(),
  guests: z.object({ guests: z.array(z.object({
    fullName: z.string().trim().min(2).max(200), documentType: z.enum(ReservationGuest.rawAttributes.documentType.type.values).nullable().optional(),
    documentNumber: z.string().trim().max(30).nullable().optional() }).strict()).max(500) }).strict(),
  rate: z.object({ rating: z.coerce.number().int().min(1).max(5) }).strict(),
  damage: z.object({ description: z.string().trim().min(5).max(2000), estimatedCost: z.coerce.number().min(0).max(1e12).nullable().optional() }).strict(),
  resolveDamage: z.object({
    action: z.enum(['charge', 'retain_deposit', 'waive']),
    finalCost: z.coerce.number().min(0).max(1e12).optional(), chargedAmount: z.coerce.number().positive().max(1e12).optional(),
  }).strict(),
  damageParams: z.object({ id: uuid, damageId: uuid }),
  query: z.object({
    commonAreaId: uuid.optional(), unitId: uuid.optional(), status: enumOf('status').optional(),
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
};
