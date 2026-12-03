'use strict';
const { Op, QueryTypes } = require('sequelize');
const { getPolicy } = require('../../core/policies');
const { localParts } = require('../../core/tz');
const { AppError, Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const { toMicro, fromMicro } = require('./coeff');
const assemblies = require('./assemblies.service');
const { sequelize, Assembly, AssemblyAttendance, AssemblyProxy, Unit, Person, UnitOwnership, Vote } = require('../../models');

const STAFF = 'assemblies.update';
const E = (s, c, m, d) => new AppError(s, c, m, d);
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);
const unitInc = { model: Unit, as: 'unit', attributes: ['id', 'code'] };
const personInc = (as) => ({ model: Person, as, attributes: ['id', 'fullName', 'documentNumber'] });

class AttendanceService {
  async assembly(ctx, id) {
    const a = await Assembly.findOne({ where: { id, complexId: ctx.complexId } });
    if (!a) throw NotFound('Asamblea');
    return a;
  }
  /** Coeficiente con el que vota la unidad: el suyo + el de los parqueaderos de propiedad privada que le pertenecen. */
  async votingCoefficient(unitId) {
    const [r] = await sequelize.query(`SELECT u.coefficient + COALESCE((SELECT sum(p.coefficient) FROM parking_spaces p WHERE p.owner_unit_id = u.id AND p.deleted_at IS NULL AND p.is_active), 0) AS c FROM units u WHERE u.id = :u`,
      { replacements: { u: unitId }, type: QueryTypes.SELECT });
    return r.c;
  }
  /** Mora vigente de la vivienda → sin derecho a voto (Ley 675, art. 37). Política assemblies.block_vote_if_overdue. */
  async arrears(ctx, unitId) {
    if ((await getPolicy(ctx, 'assemblies.block_vote_if_overdue', true)) === false) return null;
    const [r] = await sequelize.query(`SELECT overdue_balance FROM v_unit_receivables WHERE unit_id = :u`, { replacements: { u: unitId }, type: QueryTypes.SELECT });
    return r && Number(r.overdue_balance) > 0 ? r.overdue_balance : null;
  }
  rightFor(owed) { return owed ? { hasVotingRight: false, votingRestrictionReason: `Cartera vencida: $${Number(owed).toLocaleString('es-CO')} (voz sin voto, Ley 675 art. 37)` } : { hasVotingRight: true, votingRestrictionReason: null }; }

  async checkIn(ctx, id, dto) {
    const a = await this.assembly(ctx, id);
    if (!['convened', 'in_progress'].includes(a.status)) throw Conflict(`La asamblea está "${a.status}": no admite registro de asistencia`, 'NOT_OPEN');
    const staff = isStaff(ctx);
    if (!dto.attendeePersonId && !staff) dto = { ...dto, attendeePersonId: ctx.personId };   // auto-registro: a su nombre
    if (!dto.attendeePersonId) throw E(422, 'ATTENDEE_REQUIRED', 'Indica attendeePersonId: quién asiste');
    const unit = await Unit.findOne({ where: { id: dto.unitId, complexId: ctx.complexId, isActive: true } });
    if (!unit) throw NotFound('Vivienda');
    if (!(await Person.count({ where: { id: dto.attendeePersonId, complexId: ctx.complexId } }))) throw NotFound('Persona');
    if (await AssemblyAttendance.count({ where: { assemblyId: id, unitId: dto.unitId } })) throw E(409, 'ALREADY_PRESENT', 'Esa unidad ya está registrada en la asamblea');

    let isVirtual = dto.isVirtual;
    if (!staff) {                                                           // auto-registro del propietario: solo asambleas virtuales/híbridas y a su nombre
      if (!['virtual', 'hybrid'].includes(a.modality)) throw Forbidden('El registro en una asamblea presencial lo hace la administración', 'STAFF_ONLY');
      if (dto.attendeePersonId !== ctx.personId) throw Forbidden('Solo puedes registrarte tú mismo', 'NOT_YOURSELF');
      isVirtual = true;
    }
    let proxyId = null;
    if (dto.attendanceType === 'owner') {
      if (!(await UnitOwnership.count({ where: { complexId: ctx.complexId, unitId: dto.unitId, personId: dto.attendeePersonId, endDate: null } }))) throw E(422, 'NOT_OWNER', 'La persona no es propietaria vigente de la unidad');
    } else if (dto.attendanceType === 'proxy') {
      const p = await AssemblyProxy.findOne({ where: { assemblyId: id, unitId: dto.unitId, proxyPersonId: dto.attendeePersonId, status: 'validated' } });
      if (!p) throw E(422, 'NO_VALID_PROXY', 'No hay un poder validado a nombre de esta persona para la unidad');
      if (p.validUntil && p.validUntil < localParts(new Date(), ctx.timezone || 'America/Bogota').date) throw E(422, 'PROXY_EXPIRED', 'El poder está vencido');
      proxyId = p.id;
    } else if (!staff) throw Forbidden('El representante legal lo registra la administración', 'STAFF_ONLY');

    const right = this.rightFor(await this.arrears(ctx, dto.unitId));
    const row = await AssemblyAttendance.create({ complexId: ctx.complexId, assemblyId: id, unitId: dto.unitId, attendeePersonId: dto.attendeePersonId, attendanceType: dto.attendanceType, proxyId,
      coefficient: await this.votingCoefficient(dto.unitId), isVirtual, checkedInAt: new Date(), ...right });
    const quorum = await assemblies.snapshot(ctx, a);
    return { attendance: await this.get(ctx, id, row.id), quorum };
  }
  async get(ctx, id, attId) {
    const r = await AssemblyAttendance.findOne({ where: { id: attId, assemblyId: id, complexId: ctx.complexId }, include: [unitInc, personInc('attendeePerson')] });
    if (!r) throw NotFound('Asistencia');
    return r;
  }
  async checkOut(ctx, id, attId) {
    const a = await this.assembly(ctx, id), r = await this.get(ctx, id, attId);
    if (r.checkedOutAt) throw Conflict('Ya registró su salida', 'ALREADY_OUT');
    if (a.status !== 'in_progress' && a.status !== 'convened') throw Conflict('La asamblea ya terminó', 'NOT_OPEN');
    await r.update({ checkedOutAt: new Date() });
    return { attendance: await this.get(ctx, id, attId), quorum: await assemblies.snapshot(ctx, a) };
  }
  /** Recalcula el derecho a voto con la cartera de hoy (p. ej. el propietario pagó en la puerta). */
  async recheck(ctx, id, attId) {
    const a = await this.assembly(ctx, id), r = await this.get(ctx, id, attId);
    await r.update(this.rightFor(await this.arrears(ctx, r.unitId)));
    return { attendance: await this.get(ctx, id, attId), quorum: await assemblies.snapshot(ctx, a) };
  }
  /** Decisión de la administración (queda la razón registrada). No se puede quitar el voto a quien ya votó. */
  async override(ctx, id, attId, { hasVotingRight, reason }) {
    const a = await this.assembly(ctx, id), r = await this.get(ctx, id, attId);
    if (!hasVotingRight && (await Vote.count({ where: { attendanceId: attId } }))) throw Conflict('Ya emitió votos: no se le puede retirar el derecho', 'HAS_VOTES');
    await r.update({ hasVotingRight, votingRestrictionReason: hasVotingRight ? null : reason });
    return { attendance: await this.get(ctx, id, attId), quorum: await assemblies.snapshot(ctx, a) };
  }
  async list(ctx, id) {
    await this.assembly(ctx, id);
    const rows = await AssemblyAttendance.findAll({ where: { assemblyId: id }, include: [unitInc, personInc('attendeePerson')], order: [['checkedInAt', 'ASC']] });
    return { summary: { total: rows.length, present: rows.filter((r) => !r.checkedOutAt).length, withVote: rows.filter((r) => r.hasVotingRight).length, withoutVote: rows.filter((r) => !r.hasVotingRight).length,
      proxies: rows.filter((r) => r.attendanceType === 'proxy').length, coefficient: fromMicro(rows.reduce((s, r) => s + toMicro(r.coefficient), 0)) }, attendances: rows };
  }
}
module.exports = new AttendanceService();
