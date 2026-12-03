'use strict';
const { Op, QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const { hasFeature } = require('../../middlewares/requireFeature');

/** Enviar por WhatsApp exige que el plan lo incluya. */
async function assertChannels(ctx, dto) {
  if (dto.sendWhatsapp === true && !(await hasFeature(ctx, 'whatsapp'))) throw Forbidden('Tu plan no incluye notificaciones por WhatsApp', 'FEATURE_NOT_IN_PLAN');
}
const { fanOut } = require('./notify');
const { resolvePersonIds } = require('./audience');
const { sequelize, Announcement, AnnouncementTarget, AnnouncementRecipient, Notification, Person, Building, Floor, Unit, Role } = require('../../models');

const STAFF = 'announcements.publish';
const NONE = '00000000-0000-0000-0000-000000000000';
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);

class AnnouncementsService extends BaseService {
  constructor() {
    super(Announcement, {
      searchFields: ['title'], filters: ['announcementType', 'priority', 'status', 'audienceType'], sortFields: ['publishedAt', 'createdAt', 'priority'],
      defaultSort: [['isPinned', 'DESC'], sequelize.literal('"Announcement"."published_at" DESC NULLS LAST'), ['createdAt', 'DESC']],
      detailInclude: [{ model: AnnouncementTarget, as: 'announcementTargets' }],
    });
  }
  /** El residente solo ve comunicados publicados, vigentes y dirigidos a él. */
  async baseWhere(ctx) {
    if (isStaff(ctx)) return {};
    const pid = sequelize.escape(ctx.personId || NONE);
    return { [Op.and]: [{ status: 'published' }, { [Op.or]: [{ expiresAt: null }, { expiresAt: { [Op.gt]: new Date() } }] },
      sequelize.literal(`"Announcement"."id" IN (SELECT announcement_id FROM announcement_recipients WHERE person_id = ${pid})`)] };
  }
  queryWhere(ctx, q) {
    if (q.unread === undefined || isStaff(ctx)) return {};
    const pid = sequelize.escape(ctx.personId || NONE);
    return { [Op.and]: [sequelize.literal(`"Announcement"."id" ${q.unread ? '' : 'NOT'} IN (SELECT announcement_id FROM announcement_recipients WHERE person_id = ${pid} AND read_at IS NULL)`)] };
  }

  async checkTargets(ctx, targets = []) {
    const idsOf = (k) => targets.map((t) => t[k]).filter(Boolean);
    const checks = [['buildingId', Building], ['floorId', Floor], ['unitId', Unit], ['personId', Person]];
    for (const [k, M] of checks) {
      const ids = idsOf(k); if (!ids.length) continue;
      if ((await M.count({ where: { id: ids, complexId: ctx.complexId } })) !== new Set(ids).size) throw Unprocessable(`Algún ${k} no existe en este conjunto`);
    }
    const roles = idsOf('roleId');
    if (roles.length && (await Role.count({ where: { id: roles } })) !== new Set(roles).size) throw Unprocessable('Algún roleId no existe');
  }
  async setTargets(ctx, id, targets) {
    await AnnouncementTarget.destroy({ where: { announcementId: id }, force: true });
    if (targets.length) await AnnouncementTarget.bulkCreate(targets.map((t) => ({ ...t, complexId: ctx.complexId, announcementId: id })));
  }

  async create(ctx, dto) {
    const { targets = [], ...data } = dto;
    await assertChannels(ctx, data);
    await this.checkTargets(ctx, targets);
    const row = await Announcement.create({ ...data, complexId: ctx.complexId, status: 'draft' });
    await this.setTargets(ctx, row.id, data.audienceType && data.audienceType !== 'all' ? targets : []);
    return this.getById(ctx, row.id);
  }
  async update(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    if (!['draft', 'scheduled'].includes(row.status)) throw Conflict('Solo se editan comunicados en borrador o programados', 'NOT_EDITABLE');
    const { targets, ...data } = dto;
    await assertChannels(ctx, data);
    if (targets) { await this.checkTargets(ctx, targets); await this.setTargets(ctx, id, targets); }
    await row.update(data);
    return this.getById(ctx, id);
  }
  async remove(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    if (row.status === 'published') throw Conflict('Un comunicado publicado no se elimina: archívelo', 'ALREADY_PUBLISHED');
    await row.destroy();
  }

  async getById(ctx, id) {
    const row = await this.findOrFail(ctx, id, { include: this.opts.detailInclude });
    const out = row.toJSON();
    if (!isStaff(ctx)) {
      const mine = await AnnouncementRecipient.findOne({ where: { announcementId: id, personId: ctx.personId } });
      out.myStatus = mine ? { deliveredAt: mine.deliveredAt, readAt: mine.readAt, readConfirmedAt: mine.readConfirmedAt } : null;
      delete out.announcementTargets;
    }
    return out;
  }

  /** Vista previa: ¿a cuántas personas llegará? */
  async audience(ctx, id) {
    const row = await this.findOrFail(ctx, id, { include: this.opts.detailInclude });
    const ids = await resolvePersonIds(ctx, row.audienceType, row.announcementTargets);
    const people = ids.length ? await Person.findAll({ where: { id: ids }, attributes: ['id', 'fullName', 'email', 'mobile', 'whatsapp'], order: [['fullName', 'ASC']], limit: 500 }) : [];
    return { total: ids.length, withEmail: people.filter((p) => p.email).length, withWhatsapp: people.filter((p) => p.whatsapp || p.mobile).length, people };
  }

  /** Publica ahora, o deja "programado" si scheduledFor está en el futuro (lo publica el job). */
  async publish(ctx, id, { force = false } = {}) {
    const row = await this.findOrFail(ctx, id, { include: this.opts.detailInclude });
    if (!['draft', 'scheduled'].includes(row.status)) throw Conflict(`El comunicado está "${row.status}"`, 'NOT_PUBLISHABLE');
    if (row.expiresAt && row.expiresAt <= new Date()) throw Unprocessable('El comunicado ya venció (expiresAt)');
    if (!force && row.scheduledFor && row.scheduledFor > new Date(Date.now() + 60_000)) {
      await row.update({ status: 'scheduled' });
      return { announcement: await this.getById(ctx, id), scheduled: true };
    }
    const ids = await resolvePersonIds(ctx, row.audienceType, row.announcementTargets);
    if (!ids.length) throw Unprocessable('La audiencia no tiene destinatarios');
    await row.update({ status: 'published', publishedAt: new Date(), publishedBy: ctx.userId });
    const now = new Date();
    await AnnouncementRecipient.bulkCreate(ids.map((personId) => ({ complexId: ctx.complexId, announcementId: id, personId, deliveredAt: now })), { ignoreDuplicates: true });
    const channels = [row.sendInApp && 'in_app', row.sendPush && 'push', row.sendEmail && 'email', row.sendWhatsapp && 'whatsapp'].filter(Boolean);
    const delivery = await fanOut(ctx, { personIds: ids, type: row.announcementType === 'emergency' ? 'emergency' : 'announcement', title: row.title, body: row.body.slice(0, 1000),
      data: { announcementId: id, priority: row.priority }, entityType: 'announcements', entityId: id, channels, dedupeKey: `announcement:${id}` });
    return { announcement: await this.getById(ctx, id), recipients: ids.length, delivery };
  }

  async archive(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    if (row.status === 'archived') throw Conflict('Ya está archivado');
    await row.update({ status: 'archived' });
    return this.getById(ctx, id);
  }

  async mine(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    const rec = await AnnouncementRecipient.findOne({ where: { announcementId: id, personId: ctx.personId || NONE } });
    if (!rec) throw NotFound('Comunicado');
    return { row, rec };
  }
  async markRead(ctx, id) {
    const { rec } = await this.mine(ctx, id);
    if (!rec.readAt) {
      await rec.update({ readAt: new Date() });
      await Notification.update({ readAt: new Date(), status: 'read' }, { where: { entityType: 'announcements', entityId: id, personId: ctx.personId, channel: 'in_app', readAt: null } });
    }
    return { readAt: rec.readAt, readConfirmedAt: rec.readConfirmedAt };
  }
  async confirm(ctx, id) {
    const { row, rec } = await this.mine(ctx, id);
    if (!row.requiresReadConfirmation) throw Conflict('Este comunicado no requiere confirmación de lectura', 'NO_CONFIRMATION');
    await rec.update({ readAt: rec.readAt || new Date(), readConfirmedAt: rec.readConfirmedAt || new Date() });
    return { readAt: rec.readAt, readConfirmedAt: rec.readConfirmedAt };
  }

  /** Quién recibió, quién leyó y quién confirmó. */
  async recipients(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    const rows = await AnnouncementRecipient.findAll({ where: { announcementId: id }, include: [{ model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber'] }], order: [['readAt', 'ASC NULLS FIRST']] });
    const pending = (r) => (row.requiresReadConfirmation ? !r.readConfirmedAt : !r.readAt);
    return { stats: { total: rows.length, delivered: rows.filter((r) => r.deliveredAt).length, read: rows.filter((r) => r.readAt).length, confirmed: rows.filter((r) => r.readConfirmedAt).length,
      pending: rows.filter(pending).length, requiresReadConfirmation: row.requiresReadConfirmation }, recipients: rows };
  }

  /** Recordatorio a quienes no han leído (o confirmado). Una vez por día. */
  async remind(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    if (row.status !== 'published') throw Conflict('Solo se recuerdan comunicados publicados', 'NOT_PUBLISHED');
    const rows = await AnnouncementRecipient.findAll({ where: { announcementId: id, ...(row.requiresReadConfirmation ? { readConfirmedAt: null } : { readAt: null }) } });
    const day = new Date().toISOString().slice(0, 10);
    const delivery = await fanOut(ctx, { personIds: rows.map((r) => r.personId), type: row.announcementType === 'emergency' ? 'emergency' : 'announcement', title: `Recordatorio: ${row.title}`,
      body: row.body.slice(0, 1000), data: { announcementId: id, reminder: true }, entityType: 'announcements', entityId: id,
      channels: [row.sendInApp && 'in_app', row.sendPush && 'push', row.sendEmail && 'email', row.sendWhatsapp && 'whatsapp'].filter(Boolean), dedupeKey: `announcement:${id}:remind:${day}` });
    return { pending: rows.length, delivery };
  }
}
module.exports = new AnnouncementsService();
