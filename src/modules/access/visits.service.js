'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { ownUnitIds, unitWhere } = require('../../core/ownScope');
const { AppError, Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const { logEvent, raiseAlert } = require('./accessLog');
const { Visit, Visitor, VisitCompanion, Unit, Person, AccessPoint, ComplexPolicy, UnitOwnership, UnitOccupancy, Notification } = require('../../models');

const STAFF = 'visitors.check_in';
const WAITING = ['preauthorized', 'expected'];
const detail = [
  { model: Visitor, as: 'visitor' }, { model: Unit, as: 'unit', attributes: ['id', 'code'] },
  { model: VisitCompanion, as: 'visitCompanions' }, { model: Person, as: 'authorizedByPerson', attributes: ['id', 'fullName'] },
];
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);
const isBlocked = (v) => v.isBlocked && (!v.blockedUntil || v.blockedUntil >= new Date().toISOString().slice(0, 10));

/**
 * Resultado "rechazado pero registrado": se responde con el código HTTP de error SIN lanzar excepción para que la
 * transacción haga COMMIT de la alerta y del evento de acceso denegado (con throw se perdería el rastro).
 */
const refuse = (status, code, message, data) => ({ refused: true, status, body: { error: { code, message }, ...(data ? { data } : {}) } });

class VisitsService extends BaseService {
  constructor() {
    super(Visit, {
      searchFields: ['vehiclePlate', '$visitor.full_name$', '$visitor.document_number$'],
      filters: ['unitId', 'status', 'visitType', 'visitorId'], sortFields: ['createdAt', 'checkedInAt', 'expectedArrival'], defaultSort: [['createdAt', 'DESC']],
      listInclude: [{ model: Visitor, as: 'visitor', attributes: ['id', 'fullName', 'documentType', 'documentNumber', 'isBlocked'] }, { model: Unit, as: 'unit', attributes: ['id', 'code'] }],
      detailInclude: detail,
    });
  }
  baseWhere(ctx) { return unitWhere(ctx, STAFF); }      // el residente solo ve las visitas de sus viviendas
  queryWhere(_ctx, q) {
    const and = [];
    if (q.from) and.push({ createdAt: { [Op.gte]: `${q.from}T00:00:00Z` } });
    if (q.to) and.push({ createdAt: { [Op.lte]: `${q.to}T23:59:59Z` } });
    return and.length ? { [Op.and]: and } : {};
  }

  async policy(ctx, key, fallback) {
    const p = await ComplexPolicy.findOne({ where: { complexId: ctx.complexId, policyKey: key } });
    return p ? p.value : fallback;
  }
  async accessPointOrNull(ctx, id) {
    if (!id) return null;
    const ap = await AccessPoint.findOne({ where: { id, complexId: ctx.complexId } });
    if (!ap) throw NotFound('Punto de acceso');
    return ap.id;
  }
  /** ¿La persona es propietaria u ocupante vigente de la vivienda? (quién puede autorizar visitas) */
  async linked(ctx, personId, unitId) {
    const [own, occ] = await Promise.all([
      UnitOwnership.count({ where: { complexId: ctx.complexId, personId, unitId, endDate: null } }),
      UnitOccupancy.findOne({ where: { complexId: ctx.complexId, personId, unitId, endDate: null } }),
    ]);
    return { owner: own > 0, occupant: occ || null };
  }
  /** Avisa por la app a propietarios y ocupantes de la vivienda. */
  async notifyUnit(ctx, unitId, title, body, visitId) {
    const [owners, occs] = await Promise.all([
      UnitOwnership.findAll({ where: { complexId: ctx.complexId, unitId, endDate: null }, attributes: ['personId'] }),
      UnitOccupancy.findAll({ where: { complexId: ctx.complexId, unitId, endDate: null, receivesNotifications: true }, attributes: ['personId'] }),
    ]);
    const ids = [...new Set([...owners, ...occs].map((x) => x.personId))];
    if (!ids.length) return;
    await Notification.bulkCreate(ids.map((personId) => ({ complexId: ctx.complexId, personId, notificationType: 'visitor', channel: 'in_app', status: 'delivered',
      deliveredAt: new Date(), title, body, data: { visitId }, entityType: 'visits', entityId: visitId })));
  }

  async resolveVisitor(ctx, dto) {
    if (dto.visitorId) {
      const v = await Visitor.findOne({ where: { id: dto.visitorId, complexId: ctx.complexId } });
      if (!v) throw NotFound('Visitante');
      return v;
    }
    const d = dto.visitor;
    const found = await Visitor.findOne({ where: { complexId: ctx.complexId, documentType: d.documentType, documentNumber: d.documentNumber } });
    if (found) return found; // se reutiliza (y conserva su historial y bloqueo)
    return Visitor.create({ complexId: ctx.complexId, ...d });
  }

  /** Crea la visita. Residente: preautoriza para SU vivienda. Portería: preautoriza o registra ingreso sin preautorización. */
  async createVisit(ctx, dto) {
    const unit = await Unit.findOne({ where: { id: dto.unitId, complexId: ctx.complexId } });
    if (!unit) throw NotFound('Vivienda');
    const staff = isStaff(ctx);
    const now = new Date();
    let authorizedBy = dto.authorizedByPersonId || null, method = dto.authorizationMethod, checkInNow = dto.checkIn;

    if (!staff) {
      const own = await ownUnitIds(ctx, STAFF);
      if (!own.includes(dto.unitId)) throw Forbidden('Solo puedes autorizar visitas a tus viviendas', 'NOT_YOUR_UNIT');
      const l = await this.linked(ctx, ctx.personId, dto.unitId);
      if (!l.owner && l.occupant && l.occupant.canAuthorizeVisits === false) throw Forbidden('No tienes permiso para autorizar visitas en esta vivienda', 'CANNOT_AUTHORIZE_VISITS');
      authorizedBy = ctx.personId; method = 'app'; checkInNow = false;
    } else if (!['preauthorized', 'app', 'qr'].includes(method)) {
      // ingreso sin preautorización: debe constar quién lo autorizó
      if (!authorizedBy) throw Unprocessable('Indica authorizedByPersonId: quién autorizó el ingreso', [{ field: 'authorizedByPersonId', message: 'Requerido' }]);
      const l = await this.linked(ctx, authorizedBy, dto.unitId);
      if (!l.owner && !l.occupant) throw Unprocessable('La persona que autoriza no es propietaria ni ocupante de la vivienda');
      if (await this.policy(ctx, 'visitors.require_preauthorization', false)) {
        throw Unprocessable('Este conjunto exige preautorización del residente: no se permiten ingresos directos', [{ field: 'authorizationMethod', message: 'visitors.require_preauthorization' }]);
      }
    }
    const visitor = await this.resolveVisitor(ctx, dto);
    // Preautorizar a un vetado no tiene sentido; si llega a la puerta (checkIn) se deniega y alerta más abajo
    if (isBlocked(visitor) && !checkInNow) throw new AppError(422, 'VISITOR_BLOCKED', 'El visitante está en la lista negra y no puede ser autorizado');
    const apId = await this.accessPointOrNull(ctx, dto.accessPointId);

    const hours = Number(await this.policy(ctx, 'visitors.qr_validity_hours', 24)) || 24;
    const validFrom = dto.validFrom || now;
    const validUntil = dto.validUntil || new Date(validFrom.getTime() + hours * 3600_000);
    if (validUntil <= validFrom) throw Unprocessable('validUntil debe ser posterior a validFrom');
    if (validUntil <= now) throw Unprocessable('La vigencia de la visita ya venció');
    const walkIn = !['preauthorized', 'app', 'qr'].includes(method);

    const visit = await Visit.create({
      complexId: ctx.complexId, unitId: dto.unitId, visitorId: visitor.id, authorizedByPersonId: authorizedBy, visitType: dto.visitType, purpose: dto.purpose,
      status: walkIn ? 'expected' : 'preauthorized', authorizationMethod: method, validFrom, validUntil, qrExpiresAt: validUntil,
      expectedArrival: dto.expectedArrival, expectedDeparture: dto.expectedDeparture, companionsCount: dto.companions?.length ?? dto.companionsCount,
      vehiclePlate: dto.vehiclePlate, vehicleType: dto.vehicleType, notes: dto.notes,
    });
    if (dto.companions?.length) await VisitCompanion.bulkCreate(dto.companions.map((c) => ({ ...c, complexId: ctx.complexId, visitId: visit.id })));

    if (checkInNow) { // portería registra la llegada y la entrada en un solo paso (si el visitante está vetado, queda denegado y alertado)
      const out = await this.performCheckIn(ctx, visit.id, { accessPointId: apId, method: 'manual' });
      if (out.refused) return out;
    } else if (!walkIn) {
      await this.notifyUnit(ctx, dto.unitId, 'Visita preautorizada', `${visitor.fullName} fue preautorizado para ${unit.code}`, visit.id);
    }
    return { visit: await this.findOrFail(ctx, visit.id, { include: detail }) };
  }

  async update(ctx, id, dto) {
    const v = await this.findOrFail(ctx, id);
    if (!WAITING.includes(v.status)) throw Conflict('Solo se puede modificar una visita pendiente', 'VISIT_NOT_PENDING');
    const { companions, ...fields } = dto;
    if (fields.validUntil && fields.validUntil <= new Date()) throw Unprocessable('La vigencia ya venció');
    if (fields.validUntil) fields.qrExpiresAt = fields.validUntil;
    await v.update(fields);
    if (companions) {
      await VisitCompanion.destroy({ where: { visitId: id } });
      await VisitCompanion.bulkCreate(companions.map((c) => ({ ...c, complexId: ctx.complexId, visitId: id })));
      await v.update({ companionsCount: companions.length });
    }
    return v.reload({ include: detail });
  }

  async cancel(ctx, id) {
    const v = await this.findOrFail(ctx, id);
    if (!WAITING.includes(v.status)) throw Conflict('Solo se cancelan visitas pendientes', 'VISIT_NOT_PENDING');
    await v.update({ status: 'cancelled' });
    return v.reload({ include: detail });
  }

  /** Ingreso: valida estado, vigencia y lista negra. Devuelve { visit } o un rechazo registrado. */
  async performCheckIn(ctx, id, { accessPointId, vehiclePlate, notes, method = 'manual' }) {
    const visit = await this.findOrFail(ctx, id, { include: [{ model: Visitor, as: 'visitor' }, { model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
    const apId = await this.accessPointOrNull(ctx, accessPointId);
    if (visit.status === 'checked_in') throw Conflict('El visitante ya está adentro', 'ALREADY_CHECKED_IN');
    if (!WAITING.includes(visit.status)) throw Conflict(`La visita está "${visit.status}" y no admite ingreso`, 'VISIT_NOT_ACTIVE');
    const now = new Date();
    const base = { accessPointId: apId, direction: 'in', method, subjectType: 'visitor', visitId: visit.id, visitorId: visit.visitorId, unitId: visit.unitId, plate: vehiclePlate || visit.vehiclePlate };

    if (isBlocked(visit.visitor)) {
      await visit.update({ status: 'denied', deniedReason: `Visitante vetado: ${visit.visitor.blockedReason || 'sin motivo registrado'}` });
      await logEvent(ctx, { ...base, result: 'denied', denialReason: 'Visitante en lista negra' });
      const alert = await raiseAlert(ctx, { alertType: 'blacklisted_visitor', severity: 'high', accessPointId: apId, visitId: visit.id, visitorId: visit.visitorId, unitId: visit.unitId,
        plate: base.plate, message: `Intento de ingreso de visitante vetado: ${visit.visitor.fullName} (${visit.visitor.documentNumber}) hacia ${visit.unit?.code}` });
      return refuse(403, 'VISITOR_BLOCKED', 'Visitante en lista negra: ingreso denegado', { visitId: visit.id, alertId: alert.id });
    }
    if (visit.validFrom && now < visit.validFrom) throw Conflict(`La visita es válida desde ${visit.validFrom.toISOString()}`, 'VISIT_NOT_YET_VALID');
    if ((visit.validUntil && now > visit.validUntil) || (visit.qrExpiresAt && now > visit.qrExpiresAt)) {
      await visit.update({ status: 'expired' });
      await logEvent(ctx, { ...base, result: 'denied', denialReason: 'Autorización vencida' });
      const alert = await raiseAlert(ctx, { alertType: 'expired_authorization', severity: 'low', accessPointId: apId, visitId: visit.id, visitorId: visit.visitorId, unitId: visit.unitId,
        plate: base.plate, message: `Autorización vencida: ${visit.visitor.fullName} hacia ${visit.unit?.code}` });
      return refuse(409, 'VISIT_EXPIRED', 'La autorización de la visita está vencida', { visitId: visit.id, alertId: alert.id });
    }

    await visit.update({ status: 'checked_in', checkedInAt: now, checkInAccessPointId: apId, checkedInBy: ctx.userId, vehiclePlate: vehiclePlate || visit.vehiclePlate, ...(notes ? { notes } : {}) });
    await visit.visitor.update({ visitCount: visit.visitor.visitCount + 1, lastVisitAt: now });
    await logEvent(ctx, base);
    await this.notifyUnit(ctx, visit.unitId, 'Tu visitante llegó', `${visit.visitor.fullName} ingresó a la unidad`, visit.id);
    return { visit: await this.findOrFail(ctx, id, { include: detail }) };
  }

  async checkInByQr(ctx, { qrToken, accessPointId, vehiclePlate }) {
    const v = await Visit.findOne({ where: { complexId: ctx.complexId, qrToken } });
    if (!v) throw NotFound('Código QR');
    return this.performCheckIn(ctx, v.id, { accessPointId, vehiclePlate, method: 'qr' });
  }

  async checkOut(ctx, id, { accessPointId, notes } = {}) {
    const v = await this.findOrFail(ctx, id);
    if (v.status !== 'checked_in') throw Conflict('Solo se registra salida de visitantes que están adentro', 'NOT_CHECKED_IN');
    const apId = await this.accessPointOrNull(ctx, accessPointId);
    await v.update({ status: 'checked_out', checkedOutAt: new Date(), checkOutAccessPointId: apId, checkedOutBy: ctx.userId, ...(notes ? { notes } : {}) });
    await logEvent(ctx, { accessPointId: apId, direction: 'out', subjectType: 'visitor', visitId: v.id, visitorId: v.visitorId, unitId: v.unitId, plate: v.vehiclePlate });
    return v.reload({ include: detail });
  }

  /** El residente no autoriza (o portería rechaza): queda denegada y consta en el historial. */
  async deny(ctx, id, reason) {
    const v = await this.findOrFail(ctx, id);
    if (!WAITING.includes(v.status)) throw Conflict('Solo se rechazan visitas pendientes', 'VISIT_NOT_PENDING');
    await v.update({ status: 'denied', deniedReason: reason });
    await logEvent(ctx, { direction: 'in', result: 'denied', subjectType: 'visitor', visitId: v.id, visitorId: v.visitorId, unitId: v.unitId, plate: v.vehiclePlate, denialReason: reason });
    return v.reload({ include: detail });
  }

  /** Visitantes que están adentro ahora. */
  onSite(ctx) {
    return Visit.findAll({ where: { complexId: ctx.complexId, status: 'checked_in' }, include: this.opts.listInclude, order: [['checkedInAt', 'ASC']] });
  }
}
module.exports = new VisitsService();
