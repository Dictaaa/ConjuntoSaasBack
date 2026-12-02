'use strict';
const { Op, QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { employeeOf, isHr } = require('../../core/selfEmployee');
const { getPolicy } = require('../../core/policies');
const { localParts, addDays } = require('../../core/tz');
const { AppError, Conflict, Forbidden, NotFound, Unprocessable } = require('../../core/errors');
const { window } = require('./shifts.service');
const { sequelize, AttendanceRecord, EmployeeShift, WorkShift, Employee, Person } = require('../../models');

const E = (s, c, m) => new AppError(s, c, m);
const NONE = '00000000-0000-0000-0000-000000000000';
const inc = [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] },
  { model: EmployeeShift, as: 'employeeShift', attributes: ['id', 'workDate'], include: [{ model: WorkShift, as: 'shift', attributes: ['id', 'code', 'startTime', 'endTime'] }] }];

/** Marcación de entrada/salida contra el turno programado. El empleado marca por sí mismo; RR. HH. corrige. */
class AttendanceService extends BaseService {
  constructor() {
    super(AttendanceRecord, { filters: ['employeeId', 'status'], sortFields: ['workDate', 'checkInAt'], defaultSort: [['workDate', 'DESC'], ['checkInAt', 'DESC']], listInclude: inc, detailInclude: inc });
  }
  async baseWhere(ctx) {
    if (isHr(ctx)) return {};
    const me = await employeeOf(ctx);
    return { employeeId: me ? me.id : NONE };
  }
  queryWhere(_c, q) {
    const and = [];
    if (q.from) and.push({ workDate: { [Op.gte]: q.from } });
    if (q.to) and.push({ workDate: { [Op.lte]: q.to } });
    return and.length ? { [Op.and]: and } : {};
  }
  /** Quién marca: el propio empleado, o RR. HH. a nombre de otro. */
  async actor(ctx, employeeId) {
    if (employeeId && isHr(ctx)) { const e = await Employee.findOne({ where: { id: employeeId, complexId: ctx.complexId } }); if (!e) throw NotFound('Empleado'); return e; }
    const me = await employeeOf(ctx);
    if (!me) throw E(403, 'NOT_AN_EMPLOYEE', 'Tu usuario no está ligado a un empleado');
    if (employeeId && employeeId !== me.id) throw Forbidden('Solo puedes marcar tu propia asistencia', 'NOT_YOURSELF');
    return me;
  }
  /** El turno que corresponde a "ahora": desde 2 h antes de empezar hasta 2 h después de terminar (incluye turnos nocturnos del día anterior). */
  async currentShift(ctx, employeeId, now) {
    const tz = ctx.timezone || 'America/Bogota', today = localParts(now, tz).date;
    const rows = await EmployeeShift.findAll({ where: { employeeId, status: { [Op.in]: ['scheduled', 'worked'] }, workDate: { [Op.in]: [addDays(today, -1), today, addDays(today, 1)] } }, include: [{ model: WorkShift, as: 'shift' }] });
    const slack = 2 * 3600_000;
    return rows.map((s) => ({ s, w: window(s.shift, s.workDate, tz) })).filter(({ w }) => now >= new Date(+w.start - slack) && now <= new Date(+w.end + slack))
      .sort((a, b) => Math.abs(a.w.start - now) - Math.abs(b.w.start - now))[0] || null;
  }
  async checkIn(ctx, dto) {
    const emp = await this.actor(ctx, dto.employeeId);
    if (emp.employmentStatus !== 'active') throw E(422, 'EMPLOYEE_NOT_ACTIVE', 'El empleado no está activo');
    if (await AttendanceRecord.count({ where: { employeeId: emp.id, checkOutAt: null, checkInAt: { [Op.ne]: null } } })) throw E(409, 'ALREADY_CHECKED_IN', 'Ya hay una entrada abierta: registra primero la salida');
    const now = new Date(), tz = ctx.timezone || 'America/Bogota', cur = await this.currentShift(ctx, emp.id, now);
    const tolerance = Number(await getPolicy(ctx, 'hr.late_tolerance_minutes', 10)) || 0;
    const late = cur && now > new Date(+cur.w.start + tolerance * 60000);
    const row = await AttendanceRecord.create({ complexId: ctx.complexId, employeeId: emp.id, employeeShiftId: cur ? cur.s.id : null, workDate: cur ? cur.s.workDate : localParts(now, tz).date, checkInAt: now,
      checkInSource: dto.source || 'app', status: late ? 'late' : 'present', latitude: dto.latitude ?? null, longitude: dto.longitude ?? null,
      notes: cur ? null : 'Sin turno programado' });
    if (cur) await cur.s.update({ status: 'worked' });
    return { ...(await this.getById(ctx, row.id)).toJSON(), lateMinutes: late ? Math.round((now - cur.w.start) / 60000) : 0 };
  }
  async checkOut(ctx, dto) {
    const emp = await this.actor(ctx, dto.employeeId);
    const open = await AttendanceRecord.findOne({ where: { employeeId: emp.id, checkOutAt: null, checkInAt: { [Op.ne]: null } }, order: [['checkInAt', 'DESC']] });
    if (!open) throw E(409, 'NO_OPEN_CHECK_IN', 'No hay una entrada abierta');
    await open.update({ checkOutAt: new Date(), checkOutSource: dto.source || 'app' });      // worked_minutes lo calcula un trigger de la BD
    return this.getById(ctx, open.id);
  }
  /** Corrección por RR. HH. (queda quién la aprobó). */
  async adjust(ctx, id, dto) {
    const r = await this.findOrFail(ctx, id);
    const next = { ...r.toJSON(), ...dto };
    if (next.checkInAt && next.checkOutAt && new Date(next.checkOutAt) < new Date(next.checkInAt)) throw Unprocessable('La salida no puede ser anterior a la entrada');
    await r.update({ ...dto, approvedBy: ctx.userId });
    return this.getById(ctx, id);
  }
  /** Resumen por empleado en un rango: turnos, presencias, tardanzas, ausencias y horas. */
  async summary(ctx, { from, to, employeeId }) {
    return sequelize.query(`SELECT e.id AS employee_id, e.employee_code, p.full_name,
        (SELECT count(*)::int FROM employee_shifts s WHERE s.employee_id = e.id AND s.deleted_at IS NULL AND s.status <> 'cancelled' AND s.work_date BETWEEN :from AND :to) AS shifts_scheduled,
        count(*) FILTER (WHERE a.status IN ('present','late'))::int AS days_present, count(*) FILTER (WHERE a.status = 'late')::int AS late_count,
        count(*) FILTER (WHERE a.status = 'absent')::int AS absences, count(*) FILTER (WHERE a.status = 'justified_absence')::int AS justified_absences,
        round(COALESCE(sum(a.worked_minutes), 0) / 60.0, 1) AS worked_hours
      FROM employees e JOIN persons p ON p.id = e.person_id
      LEFT JOIN attendance_records a ON a.employee_id = e.id AND a.deleted_at IS NULL AND a.work_date BETWEEN :from AND :to
      WHERE e.complex_id = :c AND e.deleted_at IS NULL AND e.employment_status <> 'terminated' AND (:emp::uuid IS NULL OR e.id = :emp::uuid)
      GROUP BY e.id, e.employee_code, p.full_name ORDER BY p.full_name`, { replacements: { c: ctx.complexId, from, to, emp: employeeId || null }, type: QueryTypes.SELECT });
  }
}
module.exports = new AttendanceService();
