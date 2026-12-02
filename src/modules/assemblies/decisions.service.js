'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { localParts } = require('../../core/tz');
const { Conflict, NotFound } = require('../../core/errors');
const { fanOut, notifyUser } = require('../communications/notify');
const { sequelize, Assembly, AssemblyDecision, AssemblyDecisionFollowup, Voting, Person } = require('../../models');

const T = { pending: ['in_progress', 'completed', 'cancelled'], in_progress: ['completed', 'cancelled', 'pending'], overdue: ['in_progress', 'completed', 'cancelled'], completed: [], cancelled: [] };
const inc = [{ model: Assembly, as: 'assembly', attributes: ['id', 'assemblyNumber', 'title'] }, { model: Person, as: 'responsiblePerson', attributes: ['id', 'fullName'] }];
const OPEN = ['pending', 'in_progress', 'overdue'];

/** Compromisos y decisiones de la asamblea, con responsable, fecha y seguimiento de avance. */
class DecisionsService extends BaseService {
  constructor() {
    super(AssemblyDecision, { searchFields: ['title', 'decisionNumber'], filters: ['assemblyId', 'status'], sortFields: ['dueDate', 'createdAt', 'status'], defaultSort: [['dueDate', 'ASC NULLS LAST'], ['createdAt', 'DESC']], listInclude: inc, detailInclude: inc });
  }
  queryWhere(ctx, q) {
    if (!q.overdue) return {};
    return { status: { [Op.in]: OPEN }, dueDate: { [Op.lt]: localParts(new Date(), ctx.timezone || 'America/Bogota').date } };
  }
  async checkRefs(ctx, d) {
    if (d.votingId && !(await Voting.count({ where: { id: d.votingId, complexId: ctx.complexId } }))) throw NotFound('Votación');
    if (d.responsiblePersonId && !(await Person.count({ where: { id: d.responsiblePersonId, complexId: ctx.complexId } }))) throw NotFound('Responsable');
  }
  async createFor(ctx, assemblyId, dto) {
    const a = await Assembly.findOne({ where: { id: assemblyId, complexId: ctx.complexId } });
    if (!a) throw NotFound('Asamblea');
    await this.checkRefs(ctx, dto);
    const n = (await AssemblyDecision.count({ where: { assemblyId } })) + 1;
    const row = await AssemblyDecision.create({ ...dto, complexId: ctx.complexId, assemblyId, decisionNumber: `${a.assemblyNumber}-D${n}`, status: 'pending' });
    if (row.responsiblePersonId) await fanOut(ctx, { personIds: [row.responsiblePersonId], type: 'assembly', title: `Compromiso de asamblea: ${row.title}`, body: row.dueDate ? `Fecha límite: ${row.dueDate}` : null,
      data: { decisionId: row.id }, entityType: 'assembly_decisions', entityId: row.id, channels: ['in_app', 'email'] });
    if (row.responsibleUserId) await notifyUser(ctx, row.responsibleUserId, { type: 'assembly', title: `Compromiso de asamblea: ${row.title}`, entityType: 'assembly_decisions', entityId: row.id });
    return this.getById(ctx, row.id);
  }
  async update(ctx, id, dto) {
    const d = await this.findOrFail(ctx, id);
    await this.checkRefs(ctx, dto);
    const patch = { ...dto };
    if (dto.status && dto.status !== d.status) {
      if (!T[d.status].includes(dto.status)) throw Conflict(`No se puede pasar de "${d.status}" a "${dto.status}"`, 'INVALID_TRANSITION');
      if (dto.status === 'completed') patch.completedAt = new Date();
    }
    await d.update(patch);
    return this.getById(ctx, id);
  }
  async followUp(ctx, id, dto) {
    const d = await this.findOrFail(ctx, id);
    if (!OPEN.includes(d.status)) throw Conflict('La decisión ya está cerrada', 'NOT_OPEN');
    await AssemblyDecisionFollowup.create({ complexId: ctx.complexId, decisionId: id, note: dto.note, progressPct: dto.progressPct ?? null, reportedBy: ctx.userId });
    if (d.status !== 'in_progress') await d.update({ status: 'in_progress' });
    return this.detail(ctx, id);
  }
  async detail(ctx, id) {
    const d = await this.findOrFail(ctx, id, { include: inc });
    const followups = await AssemblyDecisionFollowup.findAll({ where: { decisionId: id }, order: [['createdAt', 'ASC']] });
    const last = [...followups].reverse().find((f) => f.progressPct !== null);
    return { ...d.toJSON(), followups, progressPct: d.status === 'completed' ? 100 : (last ? last.progressPct : 0) };
  }
  getById(ctx, id) { return this.detail(ctx, id); }
}
module.exports = new DecisionsService();
