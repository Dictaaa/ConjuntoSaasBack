'use strict';
/** Notificaciones: crea filas por persona y canal respetando preferencias y datos de contacto. La entrega real la hace el despachador. */
const { Op } = require('sequelize');
const { Person, Notification, NotificationPreference, NotificationTemplate, PushDevice } = require('../../models');
const { hasFeature } = require('../../middlewares/requireFeature');

/** Canales que dependen del plan contratado (feature_key). Si el plan no los incluye, no se generan. */
const PLAN_CHANNELS = { whatsapp: 'whatsapp' };

const render = (tpl, vars = {}) => String(tpl ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] ?? ''));

/** Plantilla del conjunto (pisa a la global de la plataforma). */
async function getTemplate(ctx, code, channel = 'in_app', language = 'es') {
  const rows = await NotificationTemplate.findAll({ where: { code, channel, language, isActive: true, complexId: { [Op.or]: [null, ctx.complexId] } } });
  return rows.find((r) => r.complexId) || rows[0] || null;
}

/**
 * o: { personIds, type, title, body, data, entityType, entityId, channels = ['in_app'], dedupeKey, scheduledAt }
 * - in_app: siempre (salvo preferencia desactivada). email/whatsapp/sms: requieren dato de contacto. push: requiere dispositivo activo.
 * - type 'emergency' ignora las preferencias del usuario.
 * - Con dedupeKey no se repite la notificación (persona + canal).
 * - WhatsApp solo si el plan de la empresa lo incluye (si no, se omite y se cuenta en skipped).
 * Devuelve { persons, created:{canal:n}, skipped:{canal:n} }.
 */
async function fanOut(ctx, o) {
  const out = { persons: 0, created: {}, skipped: {} };
  const ids = [...new Set((o.personIds || []).filter(Boolean))];
  if (!ids.length) return out;
  const requested = o.channels || ['in_app'];
  const channels = [];
  for (const ch of requested) {
    // Manda el plan de la empresa, no quién envía (los trabajos programados actúan como superadministrador)
    if (PLAN_CHANNELS[ch] && !(await hasFeature({ ...ctx, isPlatformAdmin: false }, PLAN_CHANNELS[ch]))) out.skipped[ch] = ids.length;
    else channels.push(ch);
  }
  const persons = await Person.findAll({ where: { id: ids, complexId: ctx.complexId, isActive: true }, attributes: ['id', 'userId', 'email', 'mobile', 'whatsapp'] });
  out.persons = persons.length;
  const userIds = persons.map((p) => p.userId).filter(Boolean);

  const disabled = new Set();
  if (userIds.length && o.type !== 'emergency') {
    const prefs = await NotificationPreference.findAll({ where: { userId: userIds, notificationType: o.type, isEnabled: false, complexId: { [Op.or]: [null, ctx.complexId] } } });
    prefs.forEach((p) => disabled.add(`${p.userId}|${p.channel}`));
  }
  const hasDevice = new Set();
  if (channels.includes('push') && userIds.length) (await PushDevice.findAll({ where: { userId: userIds, isActive: true }, attributes: ['userId'] })).forEach((d) => hasDevice.add(d.userId));
  const already = new Set();
  if (o.dedupeKey) (await Notification.findAll({ where: { dedupeKey: o.dedupeKey, personId: ids }, attributes: ['personId', 'channel'] })).forEach((n) => already.add(`${n.personId}|${n.channel}`));

  const bump = (m, k) => { m[k] = (m[k] || 0) + 1; };
  const now = new Date(), rows = [];
  for (const p of persons) for (const ch of channels) {
    if (already.has(`${p.id}|${ch}`) || disabled.has(`${p.userId}|${ch}`)) { bump(out.skipped, ch); continue; }
    const can = ch === 'in_app' || (ch === 'email' && p.email) || (ch === 'whatsapp' && (p.whatsapp || p.mobile)) || (ch === 'sms' && p.mobile) || (ch === 'push' && p.userId && hasDevice.has(p.userId));
    if (!can) { bump(out.skipped, ch); continue; }
    rows.push({ complexId: ctx.complexId, personId: p.id, userId: p.userId || null, notificationType: o.type, channel: ch, title: String(o.title).slice(0, 255), body: o.body || null,
      data: o.data || {}, entityType: o.entityType || null, entityId: o.entityId || null, dedupeKey: o.dedupeKey || null,
      status: ch === 'in_app' ? 'delivered' : 'pending', deliveredAt: ch === 'in_app' ? now : null, scheduledAt: o.scheduledAt || now });
    bump(out.created, ch);
  }
  if (rows.length) await Notification.bulkCreate(rows);
  return out;
}

/** Notificación directa a una cuenta de usuario (p. ej. el responsable asignado a un ticket). */
async function notifyUser(ctx, userId, o) {
  if (!userId) return;
  await Notification.create({ complexId: ctx.complexId, userId, notificationType: o.type, channel: 'in_app', status: 'delivered', deliveredAt: new Date(), title: String(o.title).slice(0, 255),
    body: o.body || null, data: o.data || {}, entityType: o.entityType || null, entityId: o.entityId || null });
}
module.exports = { render, getTemplate, fanOut, notifyUser };
