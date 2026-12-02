'use strict';
const { Op, QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { ownUnitIds } = require('../../core/ownScope');
const { AppError, Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const { fanOut, notifyUser } = require('../communications/notify');
const { sequelize, PqrsRequest, PqrsCategory, PqrsComment, PqrsResponse, PqrsStatusHistory, Unit, Person, User, ComplexPolicy } = require('../../models');

const STAFF = 'pqrs.assign';
const CLOSED = ['resolved', 'closed', 'rejected'];
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);

/** Máquina de estados: qué cambios son válidos desde cada estado. */
const TRANSITIONS = {
  new: ['in_review', 'in_progress', 'resolved', 'rejected', 'escalated'],
  in_review: ['in_progress', 'waiting_requester', 'resolved', 'rejected', 'escalated'],
  in_progress: ['waiting_requester', 'resolved', 'rejected', 'escalated'],
  waiting_requester: ['in_progress', 'resolved', 'closed'],
  escalated: ['in_progress', 'resolved', 'rejected'],
  resolved: ['closed', 'reopened'], closed: ['reopened'], rejected: ['reopened'],
  reopened: ['in_review', 'in_progress', 'resolved', 'rejected', 'escalated'],
};

/** Estado del SLA: met/breached si ya se resolvió; on_track/at_risk (queda <20% del plazo)/overdue si sigue abierto. */
function sla(j) {
  if (!j.dueAt) return null;
  const due = new Date(j.dueAt), ref = j.resolvedAt || j.closedAt;
  if (ref) return { dueAt: due, state: new Date(ref) <= due ? 'met' : 'breached' };
  if (j.status === 'rejected') return { dueAt: due, state: 'closed' };
  const left = due - Date.now(), total = due - new Date(j.createdAt);
  return { dueAt: due, state: left < 0 ? 'overdue' : left < total * 0.2 ? 'at_risk' : 'on_track', minutesLeft: Math.round(left / 60000) };
}
const userAttrs = ['id', 'firstName', 'lastName'];

class PqrsService extends BaseService {
  constructor() {
    super(PqrsRequest, {
      searchFields: ['ticketNumber', 'subject'], filters: ['status', 'requestType', 'categoryId', 'priority', 'unitId', 'assignedToUserId'],
      sortFields: ['createdAt', 'dueAt', 'priority', 'ticketNumber', 'status'], defaultSort: [['createdAt', 'DESC']],
      listInclude: [{ model: PqrsCategory, as: 'category', attributes: ['id', 'code', 'name'] }, { model: Unit, as: 'unit', attributes: ['id', 'code'] },
        { model: User, as: 'assignedToUser', attributes: userAttrs }],
    });
  }
  /** El solicitante ve sus tickets (por persona o por la cuenta que los creó: así los anónimos siguen siendo suyos). */
  baseWhere(ctx) {
    if (isStaff(ctx)) return {};
    return { [Op.or]: [{ createdBy: ctx.userId }, ...(ctx.personId ? [{ requesterPersonId: ctx.personId }] : [])] };
  }
  queryWhere(ctx, q) {
    const and = [];
    if (q.overdue) and.push({ dueAt: { [Op.lt]: new Date() }, status: { [Op.notIn]: CLOSED } });
    if (q.mine) and.push({ assignedToUserId: ctx.userId });
    if (q.from) and.push({ createdAt: { [Op.gte]: `${q.from}T00:00:00Z` } });
    if (q.to) and.push({ createdAt: { [Op.lte]: `${q.to}T23:59:59Z` } });
    return and.length ? { [Op.and]: and } : {};
  }
  present(ctx, row) {
    const j = row.toJSON();
    j.sla = sla(j);
    if (j.isAnonymous && isStaff(ctx)) { delete j.createdBy; delete j.updatedBy; }   // el personal no ve quién escribió un ticket anónimo
    return j;
  }
  async list(ctx, q) { const r = await super.list(ctx, q); return { rows: r.rows.map((x) => this.present(ctx, x)), meta: r.meta }; }

  async getById(ctx, id) {
    const row = await this.findOrFail(ctx, id, { include: [...this.opts.listInclude, { model: Person, as: 'requesterPerson', attributes: ['id', 'fullName', 'documentNumber', 'mobile'] }] });
    const staff = isStaff(ctx);
    const [comments, responses, history] = await Promise.all([
      PqrsComment.findAll({ where: { requestId: id, ...(staff ? {} : { isInternal: false }) }, order: [['createdAt', 'ASC']] }),
      PqrsResponse.findAll({ where: { requestId: id }, order: [['sentAt', 'ASC']] }),
      PqrsStatusHistory.findAll({ where: { requestId: id }, order: [['changedAt', 'ASC'], ['createdAt', 'ASC']] }),
    ]);
    const j = this.present(ctx, row);
    return { ...j, comments, responses, history: history.map((h) => ({ from: h.fromStatus, to: h.toStatus, at: h.changedAt, notes: h.notes, byUser: h.changedBy })) };
  }

  isRequester(ctx, row) { return row.createdBy === ctx.userId || (ctx.personId && row.requesterPersonId === ctx.personId); }
  async policy(ctx, key, fallback) { const p = await ComplexPolicy.findOne({ where: { complexId: ctx.complexId, policyKey: key } }); return p ? p.value : fallback; }
  async assigneeOk(ctx, userId) {
    const [m] = await sequelize.query(`SELECT 1 FROM memberships WHERE user_id = :u AND status = 'active' AND deleted_at IS NULL AND (complex_id = :c OR (complex_id IS NULL AND company_id = :co))`,
      { replacements: { u: userId, c: ctx.complexId, co: ctx.companyId }, type: QueryTypes.SELECT });
    return !!m;
  }
  /** Avisa al solicitante (si no es anónimo). */
  tell(ctx, row, title, body) {
    if (!row.requesterPersonId) return null;
    return fanOut(ctx, { personIds: [row.requesterPersonId], type: 'pqrs', title, body, data: { ticketNumber: row.ticketNumber }, entityType: 'pqrs_requests', entityId: row.id, channels: ['in_app', 'email'] });
  }

  async create(ctx, dto) {
    const staff = isStaff(ctx);
    let unitId = dto.unitId || null, requester = dto.requesterPersonId || null, channel = dto.channel || 'app', priority = dto.priority || 'medium';
    if (unitId && !(await Unit.count({ where: { id: unitId, complexId: ctx.complexId } }))) throw NotFound('Vivienda');
    if (!staff) {
      if (unitId && !(await ownUnitIds(ctx, STAFF)).includes(unitId)) throw Forbidden('Solo puedes asociar el ticket a tus viviendas', 'NOT_YOUR_UNIT');
      requester = dto.isAnonymous ? null : ctx.personId; channel = 'app'; priority = 'medium';
    } else if (dto.isAnonymous) requester = null;
    const category = dto.categoryId ? await PqrsCategory.findOne({ where: { id: dto.categoryId, complexId: ctx.complexId, isActive: true } }) : null;
    if (dto.categoryId && !category) throw NotFound('Categoría');

    const hours = (category && category.defaultSlaHours) || Number(await this.policy(ctx, 'pqrs.default_sla_hours', 72)) || 72;
    const [[n]] = await sequelize.query(`SELECT app.next_number(:c, 'pqrs') AS n`, { replacements: { c: ctx.complexId } });
    const assignee = category && category.defaultAssigneeUserId;
    const row = await PqrsRequest.create({ complexId: ctx.complexId, ticketNumber: n.n, requestType: dto.requestType, categoryId: category ? category.id : null, unitId, requesterPersonId: requester,
      channel, isAnonymous: dto.isAnonymous, isConfidential: dto.isConfidential, subject: dto.subject, description: dto.description, priority, status: assignee ? 'in_review' : 'new',
      dueAt: new Date(Date.now() + hours * 3600_000), ...(assignee ? { assignedToUserId: assignee, assignedAt: new Date() } : {}) });
    await this.tell(ctx, row, `Recibimos tu solicitud ${row.ticketNumber}`, `Te responderemos antes del ${row.dueAt.toISOString().slice(0, 10)}.`);
    if (assignee) await notifyUser(ctx, assignee, { type: 'pqrs', title: `Nuevo ticket ${row.ticketNumber}`, body: row.subject, entityType: 'pqrs_requests', entityId: row.id });
    return this.getById(ctx, row.id);
  }

  async annotate(requestId, status, notes) {
    if (!notes) return;
    await sequelize.query(`UPDATE pqrs_status_history SET notes = :n WHERE id = (SELECT id FROM pqrs_status_history WHERE request_id = :r AND to_status = :s AND notes IS NULL ORDER BY changed_at DESC, created_at DESC LIMIT 1)`,
      { replacements: { n: notes, r: requestId, s: status } });
  }
  /** Cambia el estado validando la máquina de estados y registra fechas clave (resolución, cierre, reapertura). */
  async setStatus(ctx, row, status, { notes, resolutionSummary } = {}) {
    if (!(TRANSITIONS[row.status] || []).includes(status)) throw Conflict(`No se puede pasar de "${row.status}" a "${status}"`, 'INVALID_TRANSITION');
    const patch = { status };
    if (status === 'resolved') { patch.resolvedAt = new Date(); if (resolutionSummary) patch.resolutionSummary = resolutionSummary; }
    if (status === 'closed') patch.closedAt = new Date();
    if (status === 'reopened') { patch.resolvedAt = null; patch.closedAt = null; }
    await row.update(patch);
    await this.annotate(row.id, status, notes);
  }

  async changeStatus(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    await this.setStatus(ctx, row, dto.status, dto);
    if (['resolved', 'rejected', 'waiting_requester'].includes(dto.status)) await this.tell(ctx, row, `Tu solicitud ${row.ticketNumber} cambió a "${dto.status}"`, dto.notes || dto.resolutionSummary || '');
    return this.getById(ctx, id);
  }
  async assign(ctx, id, userId) {
    const row = await this.findOrFail(ctx, id);
    if (CLOSED.includes(row.status)) throw Conflict('El ticket ya está cerrado o resuelto', 'TICKET_CLOSED');
    if (userId && !(await this.assigneeOk(ctx, userId))) throw Unprocessable('El usuario no pertenece a este conjunto');
    await row.update({ assignedToUserId: userId, assignedAt: userId ? new Date() : null });
    if (userId && row.status === 'new') await this.setStatus(ctx, row, 'in_review', { notes: 'Asignado' });
    if (userId) await notifyUser(ctx, userId, { type: 'pqrs', title: `Se te asignó el ticket ${row.ticketNumber}`, body: row.subject, entityType: 'pqrs_requests', entityId: row.id });
    return this.getById(ctx, id);
  }

  /** Respuesta oficial al solicitante. Si es final, resuelve el ticket. */
  async respond(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    if (['closed', 'rejected'].includes(row.status)) throw Conflict('El ticket está cerrado o rechazado', 'TICKET_CLOSED');
    await PqrsResponse.create({ complexId: ctx.complexId, requestId: id, respondedBy: ctx.userId, responseText: dto.responseText, channel: dto.channel, isFinal: dto.isFinal, sentAt: new Date() });
    if (!row.firstResponseAt) await row.update({ firstResponseAt: new Date() });
    if (dto.isFinal) { if (row.status !== 'resolved') await this.setStatus(ctx, row, 'resolved', { notes: 'Respuesta final', resolutionSummary: dto.responseText.slice(0, 5000) }); }
    else if (['new', 'in_review', 'reopened'].includes(row.status)) await this.setStatus(ctx, row, 'in_progress', { notes: 'Primera respuesta' });
    await this.tell(ctx, row, `Respuesta a tu solicitud ${row.ticketNumber}`, dto.responseText.slice(0, 500));
    return this.getById(ctx, id);
  }

  async comment(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    const staff = isStaff(ctx) || ctx.permissions.has('pqrs.respond');
    if (!staff && !this.isRequester(ctx, row)) throw NotFound('Ticket');
    if (['closed', 'rejected'].includes(row.status)) throw Conflict('El ticket está cerrado: reábralo para comentar', 'TICKET_CLOSED');
    const internal = staff ? dto.isInternal : false;                 // el solicitante nunca escribe notas internas
    await PqrsComment.create({ complexId: ctx.complexId, requestId: id, authorUserId: ctx.userId, authorPersonId: staff ? null : ctx.personId, body: dto.body, isInternal: internal });
    if (!staff && row.status === 'waiting_requester') await this.setStatus(ctx, row, 'in_progress', { notes: 'El solicitante respondió' });
    if (!internal && staff) await this.tell(ctx, row, `Nuevo comentario en ${row.ticketNumber}`, dto.body.slice(0, 500));
    if (!staff && row.assignedToUserId) await notifyUser(ctx, row.assignedToUserId, { type: 'pqrs', title: `Comentario del solicitante en ${row.ticketNumber}`, body: dto.body.slice(0, 300), entityType: 'pqrs_requests', entityId: id });
    return this.getById(ctx, id);
  }

  /** El solicitante acepta la solución (resolved → closed) y puede calificar. */
  async closeByRequester(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    if (!this.isRequester(ctx, row) && !isStaff(ctx)) throw NotFound('Ticket');
    if (row.status !== 'resolved') throw Conflict('Solo se cierra un ticket resuelto', 'NOT_RESOLVED');
    await this.setStatus(ctx, row, 'closed', { notes: 'Aceptado por el solicitante' });
    if (dto.rating) await row.update({ satisfactionRating: dto.rating, satisfactionComment: dto.comment || null });
    return this.getById(ctx, id);
  }
  async rate(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    if (!this.isRequester(ctx, row)) throw NotFound('Ticket');
    if (!['resolved', 'closed'].includes(row.status)) throw Conflict('Solo se califican tickets resueltos o cerrados', 'NOT_RESOLVED');
    await row.update({ satisfactionRating: dto.rating, satisfactionComment: dto.comment || null });
    return this.getById(ctx, id);
  }
  /** Reapertura dentro del plazo (política pqrs.reopen_days, 15 por defecto; el personal no tiene plazo). */
  async reopen(ctx, id, reason) {
    const row = await this.findOrFail(ctx, id);
    const staff = isStaff(ctx);
    if (!staff && !this.isRequester(ctx, row)) throw NotFound('Ticket');
    const ref = row.closedAt || row.resolvedAt, days = Number(await this.policy(ctx, 'pqrs.reopen_days', 15)) || 15;
    if (!staff && ref && Date.now() - new Date(ref) > days * 86400_000) throw new AppError(409, 'REOPEN_WINDOW_EXPIRED', `Solo se puede reabrir dentro de ${days} días; crea un ticket nuevo`);
    await this.setStatus(ctx, row, 'reopened', { notes: reason });
    await row.update({ dueAt: new Date(Date.now() + 48 * 3600_000) });          // nuevo plazo para atender la reapertura
    if (row.assignedToUserId) await notifyUser(ctx, row.assignedToUserId, { type: 'pqrs', title: `Ticket reabierto ${row.ticketNumber}`, body: reason, entityType: 'pqrs_requests', entityId: id });
    return this.getById(ctx, id);
  }

  /** Indicadores de atención: volumen, vencidos, tiempos promedio y satisfacción. */
  async stats(ctx, { from, to } = {}) {
    const rep = { c: ctx.complexId, from: from ? `${from}T00:00:00Z` : '1970-01-01', to: to ? `${to}T23:59:59Z` : '9999-12-31' };
    const w = `complex_id = :c AND deleted_at IS NULL AND created_at BETWEEN :from AND :to`;
    const [[t], byStatus, byCategory] = await Promise.all([
      sequelize.query(`SELECT count(*)::int AS total,
          count(*) FILTER (WHERE status NOT IN ('resolved','closed','rejected'))::int AS open,
          count(*) FILTER (WHERE status NOT IN ('resolved','closed','rejected') AND due_at < now())::int AS overdue,
          count(*) FILTER (WHERE resolved_at IS NOT NULL AND resolved_at <= due_at)::int AS resolved_in_sla,
          count(*) FILTER (WHERE resolved_at IS NOT NULL)::int AS resolved_total,
          round(avg(extract(epoch FROM first_response_at - created_at) / 3600)::numeric, 1) AS avg_first_response_hours,
          round(avg(extract(epoch FROM resolved_at - created_at) / 3600)::numeric, 1) AS avg_resolution_hours,
          round(avg(satisfaction_rating)::numeric, 2) AS avg_rating
        FROM pqrs_requests WHERE ${w}`, { replacements: rep, type: QueryTypes.SELECT }),
      sequelize.query(`SELECT status, count(*)::int AS n FROM pqrs_requests WHERE ${w} GROUP BY status ORDER BY n DESC`, { replacements: rep, type: QueryTypes.SELECT }),
      sequelize.query(`SELECT COALESCE(c.name, 'Sin categoría') AS category, count(*)::int AS n FROM pqrs_requests r LEFT JOIN pqrs_categories c ON c.id = r.category_id
                        WHERE r.complex_id = :c AND r.deleted_at IS NULL AND r.created_at BETWEEN :from AND :to GROUP BY 1 ORDER BY n DESC`, { replacements: rep, type: QueryTypes.SELECT }),
    ]);
    return { total: t.total, open: t.open, overdue: t.overdue, slaCompliancePct: t.resolved_total ? Math.round((t.resolved_in_sla / t.resolved_total) * 1000) / 10 : null,
      avgFirstResponseHours: t.avg_first_response_hours === null ? null : Number(t.avg_first_response_hours), avgResolutionHours: t.avg_resolution_hours === null ? null : Number(t.avg_resolution_hours),
      avgRating: t.avg_rating === null ? null : Number(t.avg_rating), byStatus, byCategory };
  }
}
module.exports = new PqrsService();
