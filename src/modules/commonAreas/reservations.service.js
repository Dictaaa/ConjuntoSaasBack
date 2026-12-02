'use strict';
const { Op, QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { toCents, fromCents } = require('../../core/money');
const { unitWhere, ownUnitIds } = require('../../core/ownScope');
const { zonedToUtc, addDays, localParts, toMin } = require('../../core/tz');
const { AppError, Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const invoices = require('../finance/invoices.service');
const areas = require('./commonAreas.service');
const { sequelize, Reservation, ReservationGuest, ReservationDamage, CommonArea, CommonAreaBlackout, CommonAreaRestriction, Unit, Person, Invoice, FeeConcept,
  ComplexPolicy, UnitOccupancy, UnitOwnership, Notification } = require('../../models');

const STAFF = 'reservations.approve';
const ACTIVE = areas.ACTIVE;
const E = (status, code, msg) => new AppError(status, code, msg);
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);

const detail = [
  { model: CommonArea, as: 'commonArea', attributes: ['id', 'code', 'name', 'areaType'] }, { model: Unit, as: 'unit', attributes: ['id', 'code'] },
  { model: ReservationGuest, as: 'reservationGuests' }, { model: ReservationDamage, as: 'reservationDamages' },
];

class ReservationsService extends BaseService {
  constructor() {
    super(Reservation, { searchFields: ['reservationNumber', 'purpose'], filters: ['commonAreaId', 'unitId', 'status'], sortFields: ['startsAt', 'createdAt', 'reservationNumber'],
      defaultSort: [['startsAt', 'DESC']], detailInclude: detail,
      listInclude: [{ model: CommonArea, as: 'commonArea', attributes: ['id', 'code', 'name'] }, { model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
  }
  baseWhere(ctx) { return unitWhere(ctx, STAFF); }       // el residente solo ve reservas de sus viviendas
  queryWhere(ctx, q) {
    const tz = ctx.timezone || 'America/Bogota', and = [];
    if (q.from) and.push({ startsAt: { [Op.gte]: zonedToUtc(q.from, '00:00', tz) } });
    if (q.to) and.push({ startsAt: { [Op.lt]: zonedToUtc(addDays(q.to, 1), '00:00', tz) } });
    return and.length ? { [Op.and]: and } : {};
  }

  async policy(ctx, key, fallback) { const p = await ComplexPolicy.findOne({ where: { complexId: ctx.complexId, policyKey: key } }); return p ? p.value : fallback; }
  async notifyPerson(ctx, personId, title, body, id) {
    if (!personId) return;
    await Notification.create({ complexId: ctx.complexId, personId, notificationType: 'reservation', channel: 'in_app', status: 'delivered', deliveredAt: new Date(), title, body, data: { reservationId: id }, entityType: 'reservations', entityId: id });
  }

  /** Factura de servicio a la vivienda (cuota de reserva o cobro de daños). */
  async charge(ctx, { unitId, personId, description, amount, conceptId, conceptCode, dueDate }) {
    const tz = ctx.timezone || 'America/Bogota', today = localParts(new Date(), tz).date;
    const concept = conceptId ? { id: conceptId } : await FeeConcept.findOne({ where: { complexId: ctx.complexId, code: conceptCode } });
    const inv = await Invoice.create({ complexId: ctx.complexId, unitId, billedPersonId: personId || null, invoiceType: 'service', status: 'draft', issueDate: today,
      dueDate: dueDate && dueDate > today ? dueDate : today, invoiceNumber: await invoices.nextNumber(ctx) });
    await invoices.addItems(ctx, inv.id, [{ feeConceptId: concept?.id || null, description, quantity: 1, unitPrice: amount, discountAmount: 0, taxRate: 0 }]);
    await inv.update({ status: 'issued' });
    return inv.reload();
  }

  /** Reglas de negocio, en orden: pasado → antelación → duración → alineación → bloqueos → horario → aforo/restricciones → tope mensual → mora → cruces. */
  async create(ctx, dto) {
    const tz = ctx.timezone || 'America/Bogota', now = new Date(), staff = isStaff(ctx);
    // Se bloquea la fila de la zona: las reservas de una misma zona se procesan una a una (evita carreras en zonas con aforo)
    const area = await CommonArea.findOne({ where: { id: dto.commonAreaId, complexId: ctx.complexId }, lock: true });
    if (!area) throw NotFound('Zona común');
    const unit = await Unit.findOne({ where: { id: dto.unitId, complexId: ctx.complexId } });
    if (!unit) throw NotFound('Vivienda');
    if (!area.isActive || area.status !== 'available') throw E(409, 'AREA_UNAVAILABLE', `La zona está "${area.status}" y no admite reservas`);
    if (!area.requiresReservation) throw E(422, 'NO_RESERVATION_NEEDED', 'Esta zona es de uso libre: no requiere reserva');

    let requestedBy = dto.requestedByPersonId || null;
    if (!staff) {
      const own = await ownUnitIds(ctx, STAFF);
      if (!own.includes(dto.unitId)) throw Forbidden('Solo puedes reservar para tus viviendas', 'NOT_YOUR_UNIT');
      const occ = await UnitOccupancy.findOne({ where: { complexId: ctx.complexId, unitId: dto.unitId, personId: ctx.personId, endDate: null } });
      const owner = await UnitOwnership.count({ where: { complexId: ctx.complexId, unitId: dto.unitId, personId: ctx.personId, endDate: null } });
      if (!owner && occ && occ.canMakeReservations === false) throw Forbidden('No tienes permiso para reservar en esta vivienda', 'CANNOT_RESERVE');
      requestedBy = ctx.personId;
    }

    const { startsAt: s, endsAt: e } = dto, minutes = Math.round((e - s) / 60000);
    if (s <= now) throw E(422, 'IN_THE_PAST', 'La reserva debe empezar en el futuro');
    if (s < new Date(+now + area.minAdvanceHours * 3600_000)) throw E(422, 'TOO_SOON', `Debes reservar con al menos ${area.minAdvanceHours} horas de antelación`);
    if (s > new Date(+now + area.maxAdvanceDays * 86400_000)) throw E(422, 'TOO_FAR', `Solo se reserva hasta ${area.maxAdvanceDays} días hacia adelante`);
    if (area.minBookingMinutes && minutes < area.minBookingMinutes) throw E(422, 'TOO_SHORT', `La duración mínima es de ${area.minBookingMinutes} minutos`);
    if (area.maxBookingMinutes && minutes > area.maxBookingMinutes) throw E(422, 'TOO_LONG', `La duración máxima es de ${area.maxBookingMinutes} minutos`);
    const ls = localParts(s, tz), le = localParts(e, tz);
    if (area.slotMinutes && (minutes % area.slotMinutes !== 0 || ls.minutes % area.slotMinutes !== 0)) throw E(422, 'BAD_SLOT', `La reserva debe alinearse a bloques de ${area.slotMinutes} minutos`);

    const clash = await CommonAreaBlackout.findOne({ where: { commonAreaId: area.id, startsAt: { [Op.lt]: e }, endsAt: { [Op.gt]: s } } });
    if (clash) throw E(409, 'AREA_BLACKOUT', `La zona está cerrada en ese horario${clash.reason ? `: ${clash.reason}` : ''}`);

    if (ls.date !== le.date && !(le.minutes === 0 && le.date === addDays(ls.date, 1))) throw E(422, 'SPANS_DAYS', 'La reserva debe empezar y terminar el mismo día');
    const win = await areas.windowFor(area, ls.date, tz);
    if (!win) throw E(422, 'OUTSIDE_SCHEDULE', 'La zona permanece cerrada ese día de la semana');
    if (s < win.from || e > win.to) throw E(422, 'OUTSIDE_SCHEDULE', `Horario de la zona ese día: ${win.open}–${win.close}`);

    const attendees = dto.attendeesCount;
    if (area.capacityMax && attendees > area.capacityMax) throw E(422, 'OVER_CAPACITY', `El aforo máximo es ${area.capacityMax} personas`);
    for (const r of await CommonAreaRestriction.findAll({ where: { commonAreaId: area.id } })) {
      if (r.restrictionKey === 'max_attendees' && attendees > Number(r.value)) throw E(422, 'RESTRICTION', `Esta zona admite máximo ${r.value} asistentes por reserva`);
      if (r.restrictionKey === 'allowed_unit_kinds' && Array.isArray(r.value) && !r.value.includes(unit.kind)) throw E(422, 'RESTRICTION', 'Este tipo de unidad no puede reservar esta zona');
    }

    if (area.maxReservationsPerUnitMonth) {
      const m0 = ls.month + '-01', next = addDays(m0, 32).slice(0, 7) + '-01';
      const used = await Reservation.count({ where: { commonAreaId: area.id, unitId: unit.id, status: { [Op.in]: [...ACTIVE, 'completed'] },
        startsAt: { [Op.gte]: zonedToUtc(m0, '00:00', tz), [Op.lt]: zonedToUtc(next, '00:00', tz) } } });
      if (used >= area.maxReservationsPerUnitMonth) throw E(422, 'MONTHLY_LIMIT', `La vivienda ya alcanzó ${area.maxReservationsPerUnitMonth} reservas este mes en esta zona`);
    }
    if (area.blockIfOverdue && (await this.policy(ctx, 'reservations.block_if_overdue', true)) !== false) {
      const [r] = await sequelize.query(`SELECT overdue_balance FROM v_unit_receivables WHERE unit_id = :u`, { replacements: { u: unit.id }, type: QueryTypes.SELECT });
      if (r && Number(r.overdue_balance) > 0) throw E(422, 'UNIT_IN_ARREARS', 'La vivienda tiene cartera vencida: ponte al día para reservar');
    }

    const overlapping = await Reservation.findAll({ where: { commonAreaId: area.id, status: { [Op.in]: ACTIVE }, startsAt: { [Op.lt]: e }, endsAt: { [Op.gt]: s } } });
    if (!area.allowsConcurrentBookings && overlapping.length) throw E(409, 'AREA_NOT_AVAILABLE', 'La zona ya está reservada en ese horario');
    if (area.allowsConcurrentBookings && area.capacityMax) {
      // aforo: el máximo de asistentes simultáneos en el rango no puede superar la capacidad
      const points = [+s, ...overlapping.flatMap((o) => [+o.startsAt, +o.endsAt]).filter((t) => t > +s && t < +e)];
      for (const t of points) {
        const load = overlapping.filter((o) => +o.startsAt <= t && +o.endsAt > t).reduce((sum, o) => sum + (o.attendeesCount || 1), 0) + attendees;
        if (load > area.capacityMax) throw E(409, 'CAPACITY_FULL', `Aforo completo: cupo disponible ${Math.max(area.capacityMax - (load - attendees), 0)} de ${area.capacityMax}`);
      }
    }

    const [[n]] = await sequelize.query(`SELECT app.next_number(:c, 'reservation') AS n`, { replacements: { c: ctx.complexId } });
    const fee = toCents(area.reservationFee), deposit = toCents(area.depositAmount), approved = !area.requiresApproval;
    const row = await Reservation.create({ complexId: ctx.complexId, reservationNumber: n.n, commonAreaId: area.id, unitId: unit.id, requestedByPersonId: requestedBy,
      startsAt: s, endsAt: e, attendeesCount: attendees, purpose: dto.purpose, notes: dto.notes, status: approved ? 'approved' : 'pending',
      feeAmount: fromCents(fee), depositAmount: fromCents(deposit), depositStatus: deposit > 0 ? 'pending' : 'not_required', ...(approved ? { approvedAt: now } : {}) });
    if (approved) await this.billFee(ctx, row, area, ls.date);
    return this.getById(ctx, row.id);
  }

  async billFee(ctx, reservation, area, localDate) {
    if (toCents(reservation.feeAmount) <= 0 || reservation.invoiceId) return;
    const inv = await this.charge(ctx, { unitId: reservation.unitId, personId: reservation.requestedByPersonId, amount: reservation.feeAmount, conceptId: area.feeConceptId, conceptCode: 'RESV',
      description: `Reserva ${area.name} ${reservation.reservationNumber} (${localDate})`, dueDate: localDate });
    await reservation.update({ invoiceId: inv.id });
  }

  async approve(ctx, id) {
    const r = await this.findOrFail(ctx, id);
    if (r.status !== 'pending') throw Conflict(`La reserva está "${r.status}"; solo se aprueban reservas pendientes`, 'NOT_PENDING');
    const area = await CommonArea.findByPk(r.commonAreaId);
    if (r.startsAt <= new Date()) throw E(422, 'IN_THE_PAST', 'La reserva ya empezó: rechácela o cancélela');
    await r.update({ status: 'approved', approvedBy: ctx.userId, approvedAt: new Date() });
    await this.billFee(ctx, r, area, localParts(r.startsAt, ctx.timezone || 'America/Bogota').date);
    await this.notifyPerson(ctx, r.requestedByPersonId, 'Reserva aprobada', `Tu reserva ${r.reservationNumber} de ${area.name} fue aprobada`, r.id);
    return this.getById(ctx, id);
  }
  async reject(ctx, id, reason) {
    const r = await this.findOrFail(ctx, id);
    if (r.status !== 'pending') throw Conflict('Solo se rechazan reservas pendientes', 'NOT_PENDING');
    await r.update({ status: 'rejected', rejectionReason: reason, approvedBy: ctx.userId, approvedAt: new Date() });
    await this.notifyPerson(ctx, r.requestedByPersonId, 'Reserva rechazada', `Tu reserva ${r.reservationNumber} fue rechazada: ${reason}`, r.id);
    return this.getById(ctx, id);
  }

  /** Cancelar: el residente respeta el plazo de la zona; el personal puede cancelar siempre. Anula la factura si no tiene pagos. */
  async cancel(ctx, id, reason) {
    const r = await this.findOrFail(ctx, id, { include: [{ model: CommonArea, as: 'commonArea' }] });
    if (!['pending', 'approved'].includes(r.status)) throw Conflict(`No se puede cancelar una reserva "${r.status}"`, 'NOT_CANCELLABLE');
    if (!isStaff(ctx)) {
      const limit = new Date(+r.startsAt - r.commonArea.cancellationDeadlineHours * 3600_000);
      if (new Date() > limit) throw E(409, 'CANCELLATION_DEADLINE', `Solo puedes cancelar hasta ${r.commonArea.cancellationDeadlineHours} horas antes; contacta a la administración`);
    }
    await r.update({ status: 'cancelled', cancelledBy: ctx.userId, cancelledAt: new Date(), cancellationReason: reason });
    let invoiceRefundPending = false;
    if (r.invoiceId) {
      const inv = await Invoice.findByPk(r.invoiceId);
      if (inv && inv.status !== 'void') {
        if (toCents(inv.amountPaid) === 0) await inv.update({ status: 'void', voidedAt: new Date(), voidedBy: ctx.userId, voidReason: `Reserva ${r.reservationNumber} cancelada` });
        else invoiceRefundPending = true; // ya pagó: la administración decide la devolución
      }
    }
    if (isStaff(ctx)) await this.notifyPerson(ctx, r.requestedByPersonId, 'Reserva cancelada', `Tu reserva ${r.reservationNumber} fue cancelada: ${reason}`, r.id);
    return { ...(await this.getById(ctx, id)).toJSON(), invoiceRefundPending };
  }

  async checkIn(ctx, id) {
    const r = await this.findOrFail(ctx, id);
    if (r.status !== 'approved') throw Conflict('Solo una reserva aprobada puede iniciar', 'NOT_APPROVED');
    await r.update({ status: 'in_use', checkedInAt: new Date() });
    return this.getById(ctx, id);
  }
  async checkOut(ctx, id) {
    const r = await this.findOrFail(ctx, id);
    if (r.status !== 'in_use') throw Conflict('La reserva no está en uso', 'NOT_IN_USE');
    await r.update({ status: 'completed', checkedOutAt: new Date() });
    return this.getById(ctx, id);
  }

  /** Depósito de garantía: pending → paid → refunded | partially_refunded | retained. */
  async setDeposit(ctx, id, { status, paymentId }) {
    const r = await this.findOrFail(ctx, id);
    if (r.depositStatus === 'not_required') throw Conflict('Esta reserva no tiene depósito', 'NO_DEPOSIT');
    const ok = (status === 'paid' && r.depositStatus === 'pending') || (status !== 'paid' && r.depositStatus === 'paid');
    if (!ok) throw Conflict(`Transición inválida de depósito: ${r.depositStatus} → ${status}`, 'BAD_DEPOSIT_TRANSITION');
    await r.update({ depositStatus: status, ...(paymentId ? { depositPaymentId: paymentId } : {}) });
    return this.getById(ctx, id);
  }

  async setGuests(ctx, id, guests) {
    const r = await this.findOrFail(ctx, id);
    if (!['pending', 'approved'].includes(r.status)) throw Conflict('La lista de invitados solo se edita antes del evento');
    await ReservationGuest.destroy({ where: { reservationId: id }, force: true });
    if (guests.length) await ReservationGuest.bulkCreate(guests.map((g) => ({ ...g, complexId: ctx.complexId, reservationId: id })));
    return this.getById(ctx, id);
  }
  async rate(ctx, id, rating) {
    const r = await this.findOrFail(ctx, id);
    if (r.status !== 'completed') throw Conflict('Solo se califican reservas completadas', 'NOT_COMPLETED');
    await r.update({ rating });
    return this.getById(ctx, id);
  }

  async reportDamage(ctx, id, dto) {
    const r = await this.findOrFail(ctx, id);
    if (!['in_use', 'completed'].includes(r.status)) throw Conflict('Los daños se reportan durante o después del uso', 'NOT_USED');
    await ReservationDamage.create({ complexId: ctx.complexId, reservationId: id, description: dto.description, estimatedCost: dto.estimatedCost, status: 'reported', reportedBy: ctx.userId });
    return this.getById(ctx, id);
  }

  /** Resolver un daño: cobrarlo en factura, descontarlo del depósito o condonarlo. */
  async resolveDamage(ctx, id, damageId, dto) {
    const r = await this.findOrFail(ctx, id);
    const d = await ReservationDamage.findOne({ where: { id: damageId, reservationId: id, complexId: ctx.complexId } });
    if (!d) throw NotFound('Daño');
    if (['charged', 'waived', 'resolved'].includes(d.status)) throw Conflict('El daño ya fue resuelto', 'DAMAGE_RESOLVED');

    if (dto.action === 'waive') await d.update({ status: 'waived', finalCost: dto.finalCost ?? d.finalCost });
    else if (dto.action === 'charge') {
      if (!dto.chargedAmount) throw Unprocessable('chargedAmount es obligatorio para cobrar', [{ field: 'chargedAmount', message: 'Requerido' }]);
      const inv = await this.charge(ctx, { unitId: r.unitId, personId: r.requestedByPersonId, amount: dto.chargedAmount, conceptCode: 'DANO',
        description: `Daños en reserva ${r.reservationNumber}: ${d.description}`.slice(0, 255) });
      await d.update({ status: 'charged', finalCost: dto.finalCost ?? dto.chargedAmount, chargedAmount: dto.chargedAmount, invoiceId: inv.id });
    } else { // retain_deposit
      if (r.depositStatus !== 'paid') throw Conflict('El depósito no está pagado: no se puede descontar', 'DEPOSIT_NOT_PAID');
      if (!(dto.finalCost > 0)) throw Unprocessable('finalCost es obligatorio para descontar del depósito', [{ field: 'finalCost', message: 'Requerido' }]);
      const kept = Math.min(toCents(dto.finalCost), toCents(r.depositAmount));
      await d.update({ status: 'charged', finalCost: dto.finalCost, chargedAmount: fromCents(kept) });
      await r.update({ depositStatus: kept >= toCents(r.depositAmount) ? 'retained' : 'partially_refunded' });
    }
    return this.getById(ctx, id);
  }
}
module.exports = new ReservationsService();
