'use strict';
const { z } = require('zod');
const { Announcement } = require('../../models');

const enumOf = (a) => z.enum(Announcement.rawAttributes[a].type.values);
const uuid = z.string().uuid();
const target = z.object({ targetType: z.enum(['building', 'floor', 'unit', 'role', 'custom']), buildingId: uuid.optional(), floorId: uuid.optional(), unitId: uuid.optional(), roleId: uuid.optional(), personId: uuid.optional() }).strict()
  .refine((t) => ({ building: t.buildingId, floor: t.floorId, unit: t.unitId, role: t.roleId, custom: t.personId })[t.targetType], { message: 'Falta el identificador que corresponde al tipo de destino' });

const base = z.object({
  title: z.string().trim().min(3).max(255), body: z.string().trim().min(1).max(20000),
  announcementType: enumOf('announcementType'), priority: enumOf('priority'), audienceType: enumOf('audienceType'),
  targets: z.array(target).max(500), isPinned: z.boolean(), requiresReadConfirmation: z.boolean(),
  sendInApp: z.boolean(), sendEmail: z.boolean(), sendWhatsapp: z.boolean(), sendPush: z.boolean(),
  scheduledFor: z.coerce.date().nullable(), expiresAt: z.coerce.date().nullable(),
}).strict();

const audienceCheck = (v, ctx) => {
  if (v.audienceType && v.audienceType !== 'all' && !(v.targets && v.targets.length)) ctx.addIssue({ code: 'custom', path: ['targets'], message: 'Indica los destinatarios (targets) para esta audiencia' });
  if (v.audienceType && v.audienceType !== 'all' && v.targets && v.targets.some((t) => t.targetType !== v.audienceType)) ctx.addIssue({ code: 'custom', path: ['targets'], message: 'Los destinos deben ser del mismo tipo que audienceType' });
};
module.exports = {
  create: base.partial().required({ title: true, body: true }).superRefine(audienceCheck),
  update: base.partial().superRefine(audienceCheck),
  query: z.object({ announcementType: enumOf('announcementType').optional(), priority: enumOf('priority').optional(), status: enumOf('status').optional(),
    unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional() }),
};
