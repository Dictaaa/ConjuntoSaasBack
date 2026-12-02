'use strict';
const { z } = require('zod');
const { CommonArea } = require('../../models');

const enumOf = (a) => z.enum(CommonArea.rawAttributes[a].type.values);
const money = z.coerce.number().min(0).max(1e12);
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Formato HH:MM');
const int = (min, max) => z.coerce.number().int().min(min).max(max);

const area = z.object({
  buildingId: z.string().uuid().nullable(), feeConceptId: z.string().uuid().nullable(),
  code: z.string().trim().toUpperCase().min(1).max(30), name: z.string().trim().min(1).max(150), areaType: enumOf('areaType'),
  description: z.string().max(4000).nullable(), locationDescription: z.string().max(255).nullable(), capacityMax: int(1, 100000).nullable(),
  rules: z.string().max(10000).nullable(), status: enumOf('status'),
  requiresReservation: z.boolean(), requiresApproval: z.boolean(),
  allowsConcurrentBookings: z.boolean(),           // gimnasio: varios a la vez (controla aforo) · salón: exclusivo
  blockIfOverdue: z.boolean(),                     // no reservar si la vivienda tiene mora
  reservationFee: money, depositAmount: money,
  slotMinutes: int(5, 1440).nullable(), minBookingMinutes: int(5, 1440).nullable(), maxBookingMinutes: int(5, 10080).nullable(),
  minAdvanceHours: int(0, 8760), maxAdvanceDays: int(1, 730), maxReservationsPerUnitMonth: int(1, 100).nullable(),
  cancellationDeadlineHours: int(0, 720), isActive: z.boolean(),
}).strict();

const schedule = z.object({ dayOfWeek: int(1, 7), openTime: time, closeTime: z.union([time, z.literal('24:00')]) }).strict()
  .refine((s) => s.closeTime === '24:00' || s.closeTime > s.openTime, { message: 'closeTime debe ser posterior a openTime', path: ['closeTime'] });

module.exports = {
  create: area.partial().required({ code: true, name: true, areaType: true }),
  update: area.partial(),
  query: z.object({ areaType: enumOf('areaType').optional(), status: enumOf('status').optional(), isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }),
  schedules: z.object({ schedules: z.array(schedule).max(7) }).strict().refine((b) => new Set(b.schedules.map((s) => s.dayOfWeek)).size === b.schedules.length, { message: 'Día de la semana repetido' }),
  // Restricciones aplicadas por el sistema: max_attendees (número) y allowed_unit_kinds (arreglo). Otras claves son informativas.
  restrictions: z.object({ restrictions: z.array(z.object({ restrictionKey: z.string().trim().min(1).max(80), value: z.any().optional(), description: z.string().max(255).nullable().optional() }).strict()).max(30) }).strict(),
  blackout: z.object({ startsAt: z.coerce.date(), endsAt: z.coerce.date(), reason: z.string().trim().max(255).nullable().optional() }).strict().refine((b) => b.endsAt > b.startsAt, { message: 'endsAt debe ser posterior a startsAt', path: ['endsAt'] }),
  availability: z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato YYYY-MM-DD') }),
  blackoutParams: z.object({ id: z.string().uuid(), blackoutId: z.string().uuid() }),
};
