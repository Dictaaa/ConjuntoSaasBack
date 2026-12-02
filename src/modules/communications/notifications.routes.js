'use strict';
/** Bandeja de entrada del usuario, preferencias por canal/tipo y dispositivos push. Cualquier miembro del conjunto la usa. */
const express = require('express');
const { z } = require('zod');
const { Op } = require('sequelize');
const validate = require('../../middlewares/validate');
const { idParams } = require('../../core/crudRouter');
const { route, ok, noContent, created } = require('../../core/http');
const { NotFound } = require('../../core/errors');
const { Notification, NotificationPreference, PushDevice } = require('../../models');

const N = Notification.rawAttributes, P = NotificationPreference.rawAttributes;
const mineWhere = (ctx) => ({ complexId: ctx.complexId, channel: 'in_app', [Op.or]: [{ userId: ctx.userId }, ...(ctx.personId ? [{ personId: ctx.personId }] : [])] });
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const r = express.Router();
r.get('/me', validate({ query: z.object({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(25),
  unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), type: z.enum(N.notificationType.type.values).optional() }) }),
  route(async (req) => {
    const { page, limit, unread, type } = req.query;
    const where = { ...mineWhere(req.ctx), ...(unread ? { readAt: null } : {}), ...(type ? { notificationType: type } : {}) };
    const { rows, count } = await Notification.findAndCountAll({ where, order: [['createdAt', 'DESC']], limit, offset: (page - 1) * limit });
    return ok(rows, { page, limit, total: count, pages: Math.ceil(count / limit) });
  }));
r.get('/me/unread-count', route(async (req) => ok({ unread: await Notification.count({ where: { ...mineWhere(req.ctx), readAt: null } }) })));
r.post('/me/read-all', route(async (req) => { const [n] = await Notification.update({ readAt: new Date(), status: 'read' }, { where: { ...mineWhere(req.ctx), readAt: null } }); return ok({ updated: n }); }));
r.post('/:id/read', validate({ params: idParams }), route(async (req) => {
  const n = await Notification.findOne({ where: { ...mineWhere(req.ctx), id: req.params.id } });
  if (!n) throw NotFound('Notificación');
  if (!n.readAt) await n.update({ readAt: new Date(), status: 'read' });
  return ok(await n.reload());
}));

// Preferencias del usuario en este conjunto. Una notificación de tipo "emergency" ignora estas preferencias.
r.get('/preferences', route(async (req) => ok(await NotificationPreference.findAll({ where: { userId: req.ctx.userId, complexId: { [Op.or]: [null, req.ctx.complexId] } }, order: [['notificationType', 'ASC'], ['channel', 'ASC']] }))));
r.put('/preferences', validate({ body: z.object({ preferences: z.array(z.object({ notificationType: z.enum(P.notificationType.type.values), channel: z.enum(P.channel.type.values),
  isEnabled: z.boolean(), quietHoursStart: time.nullable().optional(), quietHoursEnd: time.nullable().optional() }).strict()).min(1).max(100) }).strict() }),
  route(async (req) => {
    for (const p of req.body.preferences) {
      const where = { userId: req.ctx.userId, complexId: req.ctx.complexId, notificationType: p.notificationType, channel: p.channel };
      const row = await NotificationPreference.findOne({ where });
      if (row) await row.update(p); else await NotificationPreference.create({ ...where, ...p });
    }
    return ok(await NotificationPreference.findAll({ where: { userId: req.ctx.userId, complexId: req.ctx.complexId } }));
  }));

// Dispositivos push (el token es único: si pasa a otro usuario, se reasigna)
r.post('/devices', validate({ body: z.object({ platform: z.enum(['ios', 'android', 'web']), deviceToken: z.string().trim().min(10).max(4096), deviceName: z.string().max(120).nullable().optional(), appVersion: z.string().max(20).nullable().optional() }).strict() }),
  route(async (req) => {
    const row = await PushDevice.findOne({ where: { deviceToken: req.body.deviceToken } });
    const data = { ...req.body, userId: req.ctx.userId, isActive: true, lastSeenAt: new Date() };
    return created(row ? await row.update(data) : await PushDevice.create(data));
  }));
r.delete('/devices/:token', route(async (req) => {
  const row = await PushDevice.findOne({ where: { deviceToken: req.params.token, userId: req.ctx.userId } });
  if (!row) throw NotFound('Dispositivo');
  await row.update({ isActive: false });
  return noContent();
}));
module.exports = r;
