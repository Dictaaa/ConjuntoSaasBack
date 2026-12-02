'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { employeeOf, isHr } = require('../../core/selfEmployee');
const { holidaySet } = require('../../core/holidays');
const { addInterval } = require('../../core/dates');
const { localParts, addDays, dowOf } = require('../../core/tz');
const { AppError, Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const { fanOut } = require('../communications/notify');
const { LeaveRequest, VacationBalance, Employee, Person, EmployeeShift } = require('../../models');

const E = (s, c, m) => new AppError(s, c, m);
const NONE = '00000000-0000-0000-0000-000000000000';
const todayOf = (ctx) => localParts(new Date(), ctx.timezone || 'America/Bogota').date;
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
// Tipos que se cuentan en días hábiles (lunes a sábado, sin festivos). Los demás, en días calendario.
const WORKING = ['vacation', 'bereavement', 'paid_permission'];
// Tope legal por tipo: maternidad 18 semanas, paternidad 2 semanas, luto 5 días hábiles (verifica la norma vigente)
const MAX_DAYS = { maternity: 126, paternity: 14, bereavement: 5 };
const VACATION_DAYS_PER_YEAR = 15, MAX_COMPENSABLE = 7.5;
const inc = [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] }];
const r2 = (n) => Math.round(n * 100) / 100;

class LeavesService extends BaseService {
  constructor() {
    super(LeaveRequest, { filters: ['employeeId', 'status', 'leaveType'], sortFields: ['startDate', 'createdAt'], defaultSort: [['startDate', 'DESC']], listInclude: inc, detailInclude: inc });
  }
  async baseWhere(ctx) {
    if (isHr(ctx)) return {};
    const me = await employeeOf(ctx);
    return { employeeId: me ? me.id : NONE };
  }
  queryWhere(_c, q) {
    const and = [];
    if (q.from) and.push({ endDate: { [Op.gte]: q.from } });
    if (q.to) and.push({ startDate: { [Op.lte]: q.to } });
    return and.length ? { [Op.and]: and } : {};
  }

  async countDays(type, start, end) {
    if (!WORKING.includes(type)) return daysBetween(start, end) + 1;
    const hol = await holidaySet(start, end); let n = 0;
    for (let d = start; d <= end; d = addDays(d, 1)) if (dowOf(d) <= 6 && !hol.has(d)) n++;
    return n;
  }

  // ---------- vacaciones ----------
  /** Un periodo por año de servicio (aniversario de ingreso); se crean cuando se necesitan. */
  async periods(ctx, emp) {
    if (!emp.hireDate) throw E(422, 'NO_HIRE_DATE', 'El empleado no tiene fecha de ingreso: registra su contrato primero');
    const today = todayOf(ctx);
    for (let i = 0; addInterval(emp.hireDate, i, 'year') <= today; i++) {
      const start = addInterval(emp.hireDate, i, 'year');
      await VacationBalance.findOrCreate({ where: { employeeId: emp.id, periodStart: start }, defaults: { complexId: ctx.complexId, employeeId: emp.id, periodStart: start, periodEnd: addDays(addInterval(emp.hireDate, i + 1, 'year'), -1), daysEarned: VACATION_DAYS_PER_YEAR } });
    }
    return VacationBalance.findAll({ where: { employeeId: emp.id }, order: [['periodStart', 'ASC']] });
  }
  /** Días causados a hoy: 15 por año, proporcional al tiempo transcurrido del periodo. */
  accrued(p, today) { return r2(VACATION_DAYS_PER_YEAR * Math.min(1, Math.max(0, (daysBetween(p.periodStart, today) + 1) / 365))); }
  async vacationSummary(ctx, emp) {
    const today = todayOf(ctx), rows = await this.periods(ctx, emp);
    const periods = rows.map((p) => { const acc = this.accrued(p, today); return { periodStart: p.periodStart, periodEnd: p.periodEnd, accrued: acc, taken: Number(p.daysTaken), compensated: Number(p.daysCompensated), available: Math.max(0, r2(acc - p.daysTaken - p.daysCompensated)) }; });
    return { employeeId: emp.id, hireDate: emp.hireDate, periods, totalAvailable: r2(periods.reduce((s, p) => s + p.available, 0)), totalTaken: r2(periods.reduce((s, p) => s + p.taken, 0)) };
  }
  async take(ctx, emp, days) {
    const today = todayOf(ctx), rows = await this.periods(ctx, emp); let left = days;
    for (const p of rows) { const avail = this.accrued(p, today) - p.daysTaken - p.daysCompensated; const t = Math.min(left, Math.max(0, avail)); if (t > 0) { await p.update({ daysTaken: r2(Number(p.daysTaken) + t) }); left = r2(left - t); } if (left <= 0) break; }
  }
  async giveBack(ctx, emp, days) {
    const rows = (await this.periods(ctx, emp)).reverse(); let left = days;
    for (const p of rows) { const t = Math.min(left, Number(p.daysTaken)); if (t > 0) { await p.update({ daysTaken: r2(Number(p.daysTaken) - t) }); left = r2(left - t); } if (left <= 0) break; }
  }
  /** Compensación en dinero de vacaciones: hasta la mitad de las de cada periodo. */
  async compensate(ctx, employeeId, days) {
    const emp = await Employee.findOne({ where: { id: employeeId, complexId: ctx.complexId } });
    if (!emp) throw NotFound('Empleado');
    const today = todayOf(ctx), rows = await this.periods(ctx, emp); let left = days;
    for (const p of rows) {
      const room = Math.min(MAX_COMPENSABLE - Number(p.daysCompensated), this.accrued(p, today) - p.daysTaken - p.daysCompensated), t = Math.min(left, Math.max(0, room));
      if (t > 0) { await p.update({ daysCompensated: r2(Number(p.daysCompensated) + t) }); left = r2(left - t); }
      if (left <= 0) break;
    }
    if (left > 0) throw E(422, 'COMPENSATION_LIMIT', `Solo se puede compensar en dinero hasta la mitad de las vacaciones de cada periodo (${MAX_COMPENSABLE} días) y sobre días causados; faltaron ${left}`);
    return this.vacationSummary(ctx, emp);
  }

  // ---------- solicitudes ----------
  async request(ctx, dto) {
    const hr = isHr(ctx);
    let emp;
    if (dto.employeeId && hr) { emp = await Employee.findOne({ where: { id: dto.employeeId, complexId: ctx.complexId } }); if (!emp) throw NotFound('Empleado'); }
    else { emp = await employeeOf(ctx); if (!emp) throw E(403, 'NOT_AN_EMPLOYEE', 'Tu usuario no está ligado a un empleado'); if (dto.employeeId && dto.employeeId !== emp.id) throw Forbidden('Solo puedes solicitar para ti', 'NOT_YOURSELF'); }
    if (emp.employmentStatus === 'terminated') throw Conflict('El empleado está retirado', 'EMPLOYEE_TERMINATED');
    if (dto.endDate < dto.startDate) throw Unprocessable('endDate no puede ser anterior a startDate');
    if (!hr && dto.leaveType === 'vacation' && dto.startDate < todayOf(ctx)) throw E(422, 'IN_THE_PAST', 'Las vacaciones se solicitan con fecha futura');
    if (await LeaveRequest.count({ where: { employeeId: emp.id, status: { [Op.in]: ['pending', 'approved'] }, startDate: { [Op.lte]: dto.endDate }, endDate: { [Op.gte]: dto.startDate } } })) throw E(409, 'LEAVE_OVERLAP', 'Se cruza con otra solicitud o licencia del empleado');
    const days = await this.countDays(dto.leaveType, dto.startDate, dto.endDate);
    if (days <= 0) throw Unprocessable('El rango no contiene días hábiles');
    if (MAX_DAYS[dto.leaveType] && days > MAX_DAYS[dto.leaveType]) throw E(422, 'LEAVE_TOO_LONG', `El máximo para ${dto.leaveType} es ${MAX_DAYS[dto.leaveType]} días`);
    if (dto.leaveType === 'vacation') { const s = await this.vacationSummary(ctx, emp); if (days > s.totalAvailable) throw E(422, 'INSUFFICIENT_VACATION_DAYS', `Solicita ${days} días hábiles y solo hay ${s.totalAvailable} causados disponibles`); }
    const row = await LeaveRequest.create({ complexId: ctx.complexId, employeeId: emp.id, leaveType: dto.leaveType, startDate: dto.startDate, endDate: dto.endDate, daysCount: days,
      isPaid: hr && dto.isPaid !== undefined ? dto.isPaid : dto.leaveType !== 'unpaid_leave', status: 'pending', reason: dto.reason, requestedAt: new Date(), certificateDocumentId: dto.certificateDocumentId || null });
    if (hr && dto.approve) return this.approve(ctx, row.id);
    return this.getById(ctx, row.id);
  }
  async approve(ctx, id) {
    const l = await this.findOrFail(ctx, id), emp = await Employee.findByPk(l.employeeId);
    if (l.status !== 'pending') throw Conflict(`La solicitud está "${l.status}"`, 'NOT_PENDING');
    if (l.leaveType === 'vacation') { const s = await this.vacationSummary(ctx, emp); if (Number(l.daysCount) > s.totalAvailable) throw E(422, 'INSUFFICIENT_VACATION_DAYS', `Solo hay ${s.totalAvailable} días causados disponibles`); await this.take(ctx, emp, Number(l.daysCount)); }
    await l.update({ status: 'approved', approvedBy: ctx.userId, approvedAt: new Date() });
    await EmployeeShift.update({ status: 'cancelled', notes: `Licencia aprobada (${l.leaveType})` }, { where: { employeeId: l.employeeId, status: 'scheduled', workDate: { [Op.between]: [l.startDate, l.endDate] } } });
    await fanOut(ctx, { personIds: [emp.personId], type: 'system', title: 'Tu solicitud fue aprobada', body: `${l.leaveType}: ${l.startDate} → ${l.endDate}`, entityType: 'leave_requests', entityId: l.id, channels: ['in_app'] });
    return this.getById(ctx, id);
  }
  async reject(ctx, id, reason) {
    const l = await this.findOrFail(ctx, id);
    if (l.status !== 'pending') throw Conflict(`La solicitud está "${l.status}"`, 'NOT_PENDING');
    await l.update({ status: 'rejected', rejectionReason: reason, approvedBy: ctx.userId, approvedAt: new Date() });
    const emp = await Employee.findByPk(l.employeeId);
    await fanOut(ctx, { personIds: [emp.personId], type: 'system', title: 'Tu solicitud fue rechazada', body: reason, entityType: 'leave_requests', entityId: l.id, channels: ['in_app'] });
    return this.getById(ctx, id);
  }
  async cancel(ctx, id) {
    const l = await this.findOrFail(ctx, id);
    if (!['pending', 'approved'].includes(l.status)) throw Conflict(`La solicitud está "${l.status}"`, 'NOT_CANCELLABLE');
    if (l.status === 'approved' && !isHr(ctx) && l.startDate <= todayOf(ctx)) throw E(409, 'ALREADY_STARTED', 'La licencia ya empezó: pide a RR. HH. que la cancele');
    if (l.status === 'approved' && l.leaveType === 'vacation') await this.giveBack(ctx, await Employee.findByPk(l.employeeId), Number(l.daysCount));
    await l.update({ status: 'cancelled' });
    return this.getById(ctx, id);
  }
}
module.exports = new LeavesService();
