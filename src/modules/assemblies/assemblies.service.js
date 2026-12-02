'use strict';
const { Op, QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { nextNumber } = require('../../core/numbering');
const { getPolicy } = require('../../core/policies');
const { localParts, addDays, dowOf } = require('../../core/tz');
const { AppError, Conflict, NotFound, Unprocessable } = require('../../core/errors');
const { fanOut } = require('../communications/notify');
const { resolvePersonIds } = require('../communications/audience');
const { toMicro, fromMicro, pct } = require('./coeff');
const { sequelize, Assembly, AssemblyAgendaItem, AssemblyAttendance, AssemblyProxy, AssemblyQuorumSnapshot, AssemblyDecision, Voting, VotingOption, Vote,
  Person, Unit, Holiday, Country } = require('../../models');

const STAFF = 'assemblies.update';
const E = (s, c, m, d) => new AppError(s, c, m, d);
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);
const TYPE_LABEL = { ordinary: 'ordinaria', extraordinary: 'extraordinaria', non_face_to_face: 'no presencial', second_call: 'de segunda convocatoria' };
const personInc = (as, key) => ({ model: Person, as, attributes: ['id', 'fullName'] });

/** Días hábiles ENTRE dos fechas (ambas excluidas), sin fines de semana ni festivos cargados en la tabla holidays. */
function businessDaysBetween(from, to, holidays) {
  let n = 0;
  for (let d = addDays(from, 1); d < to; d = addDays(d, 1)) if (dowOf(d) <= 5 && !holidays.has(d)) n++;
  return n;
}
const calendarDaysBetween = (from, to) => Math.max(Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) - 1, 0);

class AssembliesService extends BaseService {
  constructor() {
    super(Assembly, { searchFields: ['assemblyNumber', 'title'], filters: ['status', 'assemblyType', 'fiscalYear'], sortFields: ['firstCallAt', 'createdAt', 'assemblyNumber'], defaultSort: [['firstCallAt', 'DESC']] });
  }
  /** Los propietarios solo ven asambleas ya convocadas (no los borradores). */
  baseWhere(ctx) { return isStaff(ctx) ? {} : { status: { [Op.ne]: 'draft' } }; }

  async checkPersons(ctx, d) {
    for (const k of ['presidentPersonId', 'secretaryPersonId']) if (d[k] && !(await Person.count({ where: { id: d[k], complexId: ctx.complexId } }))) throw NotFound('Persona');
  }
  async create(ctx, dto) {
    const { agenda = [], ...data } = dto;
    await this.checkPersons(ctx, data);
    const row = await Assembly.create({ ...data, assemblyType: data.assemblyType || 'ordinary', modality: data.modality || 'in_person', complexId: ctx.complexId, assemblyNumber: await nextNumber(ctx, 'assembly'), status: 'draft',
      ...(data.assemblyType === 'second_call' ? { quorumRequiredPct: 0 } : {}) });
    if (agenda.length) await AssemblyAgendaItem.bulkCreate(agenda.map((a, i) => ({ ...a, complexId: ctx.complexId, assemblyId: row.id, itemOrder: i + 1 })));
    return this.getById(ctx, row.id);
  }
  async update(ctx, id, dto) {
    const a = await this.findOrFail(ctx, id);
    if (a.status === 'completed' || a.status === 'cancelled') {
      if (Object.keys(dto).some((k) => k !== 'minutesDocumentId' && k !== 'notes')) throw Conflict('La asamblea ya terminó: solo se puede ajustar el acta y las notas', 'NOT_EDITABLE');
    } else if (a.status === 'in_progress' && Object.keys(dto).some((k) => !['presidentPersonId', 'secretaryPersonId', 'minutesDocumentId', 'notes', 'meetingUrl'].includes(k))) {
      throw Conflict('Con la asamblea en curso solo se cambian presidente, secretario, enlace y notas', 'NOT_EDITABLE');
    }
    await this.checkPersons(ctx, dto);
    const next = { ...a.toJSON(), ...dto };
    if ((dto.firstCallAt || dto.secondCallAt) && next.secondCallAt && new Date(next.secondCallAt) <= new Date(next.firstCallAt)) throw Unprocessable('La segunda convocatoria debe ser posterior a la primera');   // solo si el cambio toca las fechas
    await a.update(dto);
    return this.getById(ctx, id);
  }
  async remove(ctx, id) {
    const a = await this.findOrFail(ctx, id);
    if (a.status !== 'draft') throw Conflict('Solo se elimina una asamblea en borrador; use cancelar', 'NOT_DRAFT');
    return super.remove(ctx, id);
  }

  async replaceAgenda(ctx, id, items) {
    const a = await this.findOrFail(ctx, id);
    if (!['draft', 'convened', 'postponed'].includes(a.status)) throw Conflict('El orden del día solo se cambia antes de iniciar', 'NOT_EDITABLE');
    if (await Voting.count({ where: { assemblyId: id } })) throw Conflict('Ya hay votaciones creadas: no se reemplaza el orden del día', 'HAS_VOTINGS');
    await AssemblyAgendaItem.destroy({ where: { assemblyId: id }, force: true });       // UNIQUE(asamblea, orden): reemplazo físico
    await AssemblyAgendaItem.bulkCreate(items.map((x, i) => ({ ...x, complexId: ctx.complexId, assemblyId: id, itemOrder: i + 1 })));
    return this.getById(ctx, id);
  }

  // ---------- quórum ----------
  /**
   * Quórum VIGENTE. Primera convocatoria: coeficientes presentes ≥ quorumRequiredPct (por defecto "más del 50 %").
   * Segunda convocatoria (a partir de second_call_at, o asamblea de ese tipo): número plural de propietarios (≥ 2), sin importar el coeficiente (Ley 675, art. 41).
   * Los propietarios con derecho a voz pero sin voto (mora) cuentan como presentes para el quórum salvo que la política assemblies.arrears_count_for_quorum sea false.
   */
  async quorum(ctx, a) {
    const countArrears = (await getPolicy(ctx, 'assemblies.arrears_count_for_quorum', true)) !== false;
    const rows = await AssemblyAttendance.findAll({ where: { assemblyId: a.id, checkedOutAt: null } });
    const counted = rows.filter((r) => countArrears || r.hasVotingRight);
    const presentMicro = counted.reduce((s, r) => s + toMicro(r.coefficient), 0), totalMicro = toMicro(a.totalCoefficientSnapshot || 0);
    const second = a.assemblyType === 'second_call' || (a.secondCallAt && new Date() >= new Date(a.secondCallAt));
    const presentPct = pct(presentMicro, totalMicro), required = second ? null : Number(a.quorumRequiredPct);
    const met = second ? counted.length >= 2 : presentPct >= required && counted.length > 0;
    return { call: second ? 'second' : 'first', rule: second ? 'Número plural de propietarios (mínimo 2), sin importar el coeficiente' : `Coeficientes presentes ≥ ${required}%`,
      presentUnits: counted.length, presentCoefficient: fromMicro(presentMicro), presentPct, requiredPct: required, met,
      votingUnits: rows.filter((r) => r.hasVotingRight).length, withoutVote: rows.filter((r) => !r.hasVotingRight).length };
  }
  async snapshot(ctx, a) {
    const q = await this.quorum(ctx, a);
    await AssemblyQuorumSnapshot.create({ complexId: ctx.complexId, assemblyId: a.id, presentUnits: q.presentUnits, presentCoefficient: q.presentCoefficient, quorumPct: q.presentPct, quorumMet: q.met });
    const patch = { quorumReachedPct: q.presentPct };
    if (q.met && !a.quorumReachedAt) patch.quorumReachedAt = new Date();
    await a.update(patch);
    return q;
  }
  async quorumReport(ctx, id) {
    const a = await this.findOrFail(ctx, id);
    const history = await AssemblyQuorumSnapshot.findAll({ where: { assemblyId: id }, order: [['takenAt', 'ASC'], ['createdAt', 'ASC']] });
    return { assemblyId: id, status: a.status, totalCoefficient: a.totalCoefficientSnapshot, totalUnits: a.totalUnitsSnapshot, ...(await this.quorum(ctx, a)), quorumReachedAt: a.quorumReachedAt, history };
  }

  // ---------- ciclo de vida ----------
  async holidays(from, to) {
    const rows = await Holiday.findAll({ where: { holidayDate: { [Op.between]: [from, to] } }, include: [{ model: Country, as: 'country', where: { iso2: 'CO' }, attributes: [] }] });
    return new Set(rows.map((h) => h.holidayDate));
  }
  /** Convocatoria: valida antelación legal, coeficientes al 100 % y orden del día; congela el censo y avisa a los propietarios. */
  async convene(ctx, id, { notify = true } = {}) {
    const a = await this.findOrFail(ctx, id);
    if (!['draft', 'postponed'].includes(a.status)) throw Conflict(`La asamblea está "${a.status}"`, 'NOT_CONVENABLE');
    const agenda = await AssemblyAgendaItem.findAll({ where: { assemblyId: id }, order: [['itemOrder', 'ASC']] });
    if (!agenda.length) throw Unprocessable('Falta el orden del día');
    if (!a.location && !a.meetingUrl) throw Unprocessable('Indica el lugar (location) o el enlace de la reunión (meetingUrl)');
    if (['virtual', 'hybrid'].includes(a.modality) && !a.meetingUrl) throw Unprocessable('Una asamblea virtual o híbrida requiere meetingUrl');
    if (new Date(a.firstCallAt) <= new Date()) throw E(422, 'IN_THE_PAST', 'La primera convocatoria debe ser futura');

    const tz = ctx.timezone || 'America/Bogota', today = localParts(new Date(), tz).date, first = localParts(new Date(a.firstCallAt), tz).date;
    if (a.assemblyType === 'ordinary') {
      const need = Number(await getPolicy(ctx, 'assemblies.notice_business_days_ordinary', 15)), have = businessDaysBetween(today, first, await this.holidays(today, first));
      if (have < need) throw E(422, 'NOTICE_TOO_SHORT', `La asamblea ordinaria exige ${need} días hábiles de antelación (hay ${have}). Fecha mínima de la primera convocatoria: ver política assemblies.notice_business_days_ordinary.`);
    } else if (a.assemblyType !== 'second_call') {
      const need = Number(await getPolicy(ctx, 'assemblies.notice_days_extraordinary', 5)), have = calendarDaysBetween(today, first);
      if (have < need) throw E(422, 'NOTICE_TOO_SHORT', `La asamblea extraordinaria exige ${need} días de antelación (hay ${have}).`);
    }
    const [tot] = await sequelize.query(`SELECT units_count, total_coefficient FROM v_complex_coefficient_totals WHERE complex_id = :c`, { replacements: { c: ctx.complexId }, type: QueryTypes.SELECT });
    if (!tot || Math.abs(Number(tot.total_coefficient) - 100) > 0.0001) throw E(422, 'COEFFICIENTS_INCOMPLETE', `Los coeficientes suman ${tot ? tot.total_coefficient : 0}% y deben sumar 100% para calcular quórum y mayorías`);

    await a.update({ status: 'convened', convenedAt: new Date(), convenedBy: ctx.userId, totalUnitsSnapshot: Number(tot.units_count), totalCoefficientSnapshot: tot.total_coefficient });
    let notified = null;
    if (notify) {
      const ids = await resolvePersonIds(ctx, 'all');
      const when = new Intl.DateTimeFormat('es-CO', { dateStyle: 'full', timeStyle: 'short', timeZone: tz }).format(new Date(a.firstCallAt));
      notified = await fanOut(ctx, { personIds: ids, type: 'assembly', title: `Convocatoria a asamblea ${TYPE_LABEL[a.assemblyType]}`, body: `${a.title}. ${when}. ${a.location || a.meetingUrl}. Orden del día: ${agenda.map((x) => `${x.itemOrder}. ${x.title}`).join(' · ')}`.slice(0, 1000),
        data: { assemblyId: id }, entityType: 'assemblies', entityId: id, channels: ['in_app', 'email', 'push'], dedupeKey: `assembly:${id}:convened:${new Date().toISOString().slice(0, 10)}` });
    }
    return { assembly: await this.getById(ctx, id), notified };
  }
  async start(ctx, id) {
    const a = await this.findOrFail(ctx, id);
    if (a.status !== 'convened') throw Conflict('Solo se inicia una asamblea convocada', 'NOT_CONVENED');
    await a.update({ status: 'in_progress', startedAt: new Date() });
    await this.snapshot(ctx, a);
    return this.getById(ctx, id);
  }
  async end(ctx, id) {
    const a = await this.findOrFail(ctx, id);
    if (a.status !== 'in_progress') throw Conflict('La asamblea no está en curso', 'NOT_IN_PROGRESS');
    if (await Voting.count({ where: { assemblyId: id, status: 'open' } })) throw Conflict('Hay votaciones abiertas: ciérrelas antes de terminar', 'OPEN_VOTINGS');
    await this.snapshot(ctx, a);
    await a.update({ status: 'completed', endedAt: new Date() });
    return this.getById(ctx, id);
  }
  async cancel(ctx, id, reason, status = 'cancelled') {
    const a = await this.findOrFail(ctx, id);
    if (!['draft', 'convened', 'postponed'].includes(a.status)) throw Conflict(`No se puede ${status === 'cancelled' ? 'cancelar' : 'aplazar'} una asamblea "${a.status}"`, 'INVALID_TRANSITION');
    if (status === 'postponed' && a.status === 'draft') throw Conflict('Un borrador no se aplaza', 'INVALID_TRANSITION');
    await a.update({ status, notes: `${a.notes || ''}\n[${status === 'cancelled' ? 'Cancelada' : 'Aplazada'}] ${reason}`.trim() });
    return this.getById(ctx, id);
  }

  // ---------- lectura ----------
  async getById(ctx, id) {
    const a = await this.findOrFail(ctx, id, { include: [personInc('presidentPerson'), personInc('secretaryPerson'), { model: AssemblyAgendaItem, as: 'assemblyAgendaItems', required: false }] });
    const j = a.toJSON();
    if (j.assemblyAgendaItems) j.assemblyAgendaItems.sort((x, y) => x.itemOrder - y.itemOrder);
    if (isStaff(ctx)) {
      j.quorum = ['convened', 'in_progress', 'completed'].includes(a.status) ? await this.quorum(ctx, a) : null;
      j.counts = { attendances: await AssemblyAttendance.count({ where: { assemblyId: id } }), proxies: await AssemblyProxy.count({ where: { assemblyId: id } }), votings: await Voting.count({ where: { assemblyId: id } }) };
    } else {
      const mine = ctx.personId ? await AssemblyAttendance.findAll({ where: { assemblyId: id, attendeePersonId: ctx.personId }, include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }] }) : [];
      j.myAttendances = mine;
    }
    return j;
  }

  /** Acta: resumen estructurado e imprimible de la asamblea (el front lo renderiza a PDF). Los propietarios la ven al terminar. */
  async minutes(ctx, id) {
    const a = await this.findOrFail(ctx, id);
    if (!isStaff(ctx) && a.status !== 'completed') throw Conflict('El acta está disponible cuando la asamblea termina', 'NOT_COMPLETED');
    const votingsSvc = require('./votings.service');
    const [agenda, attendances, proxies, snaps, votings, decisions] = await Promise.all([
      AssemblyAgendaItem.findAll({ where: { assemblyId: id }, order: [['itemOrder', 'ASC']] }),
      AssemblyAttendance.findAll({ where: { assemblyId: id }, include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }, personInc('attendeePerson')], order: [['checkedInAt', 'ASC']] }),
      AssemblyProxy.findAll({ where: { assemblyId: id }, include: [{ model: Unit, as: 'unit', attributes: ['code'] }, personInc('grantorPerson'), personInc('proxyPerson')] }),
      AssemblyQuorumSnapshot.findAll({ where: { assemblyId: id }, order: [['takenAt', 'ASC'], ['createdAt', 'ASC']] }),
      Voting.findAll({ where: { assemblyId: id, status: { [Op.ne]: 'draft' } }, order: [['createdAt', 'ASC']] }),
      AssemblyDecision.findAll({ where: { assemblyId: id }, order: [['createdAt', 'ASC']] }),
    ]);
    const results = [];
    for (const v of votings) results.push({ voting: { id: v.id, title: v.title, type: v.votingType, isSecret: v.isSecret, status: v.status, legalBasis: v.legalBasis }, ...(await votingsSvc.results(ctx, v.id, { internal: true })) });
    const j = a.toJSON();
    return { assembly: { number: j.assemblyNumber, type: j.assemblyType, title: j.title, modality: j.modality, location: j.location, firstCallAt: j.firstCallAt, secondCallAt: j.secondCallAt, convenedAt: j.convenedAt,
      startedAt: j.startedAt, endedAt: j.endedAt, status: j.status, totalUnits: j.totalUnitsSnapshot, totalCoefficient: j.totalCoefficientSnapshot }, president: j.presidentPersonId, secretary: j.secretaryPersonId,
      quorum: { reachedAt: j.quorumReachedAt, finalPct: j.quorumReachedPct, timeline: snaps }, agenda,
      attendance: attendances.map((x) => ({ unit: x.unit.code, attendee: x.attendeePerson.fullName, type: x.attendanceType, coefficient: x.coefficient, hasVotingRight: x.hasVotingRight, reason: x.votingRestrictionReason,
        isVirtual: x.isVirtual, checkedInAt: x.checkedInAt, checkedOutAt: x.checkedOutAt })), proxies: proxies.map((p) => ({ unit: p.unit.code, grantor: p.grantorPerson.fullName, proxy: p.proxyPerson.fullName, status: p.status })),
      votings: results, decisions };
  }
}
module.exports = new AssembliesService();
module.exports.businessDaysBetween = businessDaysBetween;
