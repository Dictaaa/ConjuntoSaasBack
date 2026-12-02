'use strict';
const { Op, QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { employeeOf, isHr } = require('../../core/selfEmployee');
const { localParts, zonedToUtc, addDays } = require('../../core/tz');
const { AppError, Conflict, NotFound } = require('../../core/errors');
const { sequelize, EmployeeShift, WorkShift, Employee, Person, AccessPoint, LeaveRequest } = require('../../models');

const E = (s, c, m) => new AppError(s, c, m);
const NONE = '00000000-0000-0000-0000-000000000000';
const inc = [{ model: WorkShift, as: 'shift', attributes: ['id', 'code', 'name', 'startTime', 'endTime', 'isNight'] }, { model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] },
  { model: AccessPoint, as: 'postAccessPoint', attributes: ['id', 'code', 'name'] }];

/** Instantes UTC de inicio y fin de un turno en una fecha (si termina antes de empezar, cruza la medianoche). */
function window(shift, workDate, tz) {
  const hm = (t) => String(t).slice(0, 5), start = zonedToUtc(workDate, hm(shift.startTime), tz);
  const end = zonedToUtc(hm(shift.endTime) <= hm(shift.startTime) ? addDays(workDate, 1) : workDate, hm(shift.endTime), tz);
  return { start, end };
}

/** Programación de turnos de vigilancia, aseo y demás personal. El empleado ve solo los suyos. */
class ShiftsService extends BaseService {
  constructor() {
    super(EmployeeShift, { filters: ['employeeId', 'shiftId', 'status', 'postAccessPointId'], sortFields: ['workDate', 'createdAt'], defaultSort: [['workDate', 'ASC'], ['createdAt', 'ASC']], listInclude: inc, detailInclude: inc });
  }
  async baseWhere(ctx) {
    if (isHr(ctx) || ctx.permissions.has('shifts.create')) return {};
    const me = await employeeOf(ctx);
    return { employeeId: me ? me.id : NONE };
  }
  queryWhere(_c, q) {
    const and = [];
    if (q.from) and.push({ workDate: { [Op.gte]: q.from } });
    if (q.to) and.push({ workDate: { [Op.lte]: q.to } });
    return and.length ? { [Op.and]: and } : {};
  }

  /** ¿Se puede programar? Empleado activo, sin cruce con otros turnos ni licencias aprobadas. */
  async conflicts(ctx, employeeId, shift, workDate, ignoreId = null) {
    const tz = ctx.timezone || 'America/Bogota', w = window(shift, workDate, tz);
    const near = await EmployeeShift.findAll({ where: { employeeId, status: { [Op.in]: ['scheduled', 'worked', 'swapped'] }, workDate: { [Op.between]: [addDays(workDate, -1), addDays(workDate, 1)] }, ...(ignoreId ? { id: { [Op.ne]: ignoreId } } : {}) }, include: [{ model: WorkShift, as: 'shift' }] });
    for (const o of near) { if (o.status === 'swapped') continue; const ow = window(o.shift, o.workDate, tz); if (w.start < ow.end && ow.start < w.end) return { code: 'SHIFT_OVERLAP', message: `Se cruza con el turno ${o.shift.code} del ${o.workDate}` }; }
    const leave = await LeaveRequest.findOne({ where: { employeeId, status: 'approved', startDate: { [Op.lte]: workDate }, endDate: { [Op.gte]: workDate } } });
    if (leave) return { code: 'ON_LEAVE', message: `El empleado tiene ${leave.leaveType} aprobada ese día` };
    return null;
  }
  async refs(ctx, employeeId, shiftId, accessPointId) {
    const emp = await Employee.findOne({ where: { id: employeeId, complexId: ctx.complexId } });
    if (!emp) throw NotFound('Empleado');
    if (emp.employmentStatus !== 'active') throw E(422, 'EMPLOYEE_NOT_ACTIVE', `El empleado ${emp.employeeCode} no está activo`);
    const shift = await WorkShift.findOne({ where: { id: shiftId, complexId: ctx.complexId } });
    if (!shift) throw NotFound('Turno');
    if (!shift.isActive) throw E(422, 'SHIFT_INACTIVE', 'El turno está inactivo');
    if (accessPointId && !(await AccessPoint.count({ where: { id: accessPointId, complexId: ctx.complexId } }))) throw NotFound('Puesto');
    return { emp, shift };
  }
  async schedule(ctx, dto) {
    const { shift } = await this.refs(ctx, dto.employeeId, dto.shiftId, dto.postAccessPointId);
    if (await EmployeeShift.count({ where: { employeeId: dto.employeeId, shiftId: dto.shiftId, workDate: dto.workDate, status: { [Op.ne]: 'cancelled' } } })) throw E(409, 'DUPLICATE', 'Ese turno ya está programado');
    const c = await this.conflicts(ctx, dto.employeeId, shift, dto.workDate);
    if (c) throw E(409, c.code, c.message);
    const row = await EmployeeShift.create({ ...dto, complexId: ctx.complexId, status: 'scheduled' });
    return this.getById(ctx, row.id);
  }
  /** Programación masiva: varios empleados × varias fechas. Lo que choca se omite y se informa el motivo. */
  async bulk(ctx, { employeeIds, shiftId, dates, postAccessPointId, postDescription }) {
    const created = [], skipped = [];
    for (const employeeId of employeeIds) for (const workDate of dates) {
      try { const r = await this.schedule(ctx, { employeeId, shiftId, workDate, postAccessPointId, postDescription }); created.push(r.id); }
      catch (e) { if (e.status === 404 || e.code === 'EMPLOYEE_NOT_ACTIVE' || e.code === 'SHIFT_INACTIVE') throw e; skipped.push({ employeeId, workDate, reason: e.code || e.message }); }
    }
    return { created: created.length, skipped };
  }
  async update(ctx, id, dto) {
    const s = await this.findOrFail(ctx, id);
    if (['worked', 'swapped'].includes(s.status) && dto.status === 'scheduled') throw Conflict('Un turno trabajado o cambiado no vuelve a programado', 'INVALID_TRANSITION');
    await s.update(dto);
    return this.getById(ctx, id);
  }
  /** Cambio de turno: el titular queda "swapped" y el reemplazo recibe el mismo turno. */
  async swap(ctx, id, replacedByEmployeeId) {
    const s = await this.findOrFail(ctx, id, { include: [{ model: WorkShift, as: 'shift' }] });
    if (s.status !== 'scheduled') throw Conflict('Solo se cambia un turno programado', 'NOT_SCHEDULED');
    if (replacedByEmployeeId === s.employeeId) throw E(422, 'SAME_EMPLOYEE', 'El reemplazo debe ser otro empleado');
    await this.refs(ctx, replacedByEmployeeId, s.shiftId, null);
    const c = await this.conflicts(ctx, replacedByEmployeeId, s.shift, s.workDate);
    if (c) throw E(409, c.code, c.message);
    await s.update({ status: 'swapped', replacedByEmployeeId });
    const row = await EmployeeShift.create({ complexId: ctx.complexId, employeeId: replacedByEmployeeId, shiftId: s.shiftId, workDate: s.workDate, postAccessPointId: s.postAccessPointId, postDescription: s.postDescription, status: 'scheduled', notes: `Reemplaza a ${s.employeeId}` });
    return this.getById(ctx, row.id);
  }
  /** Cobertura: cuántas personas hay por puesto, turno y día. */
  coverage(ctx, { from, to }) {
    return sequelize.query(`SELECT es.work_date::text AS date, COALESCE(ap.name, es.post_description, 'Sin puesto') AS post, ws.code AS shift, count(*)::int AS people,
        array_agg(p.full_name ORDER BY p.full_name) AS employees
      FROM employee_shifts es JOIN work_shifts ws ON ws.id = es.shift_id JOIN employees e ON e.id = es.employee_id JOIN persons p ON p.id = e.person_id
      LEFT JOIN access_points ap ON ap.id = es.post_access_point_id
      WHERE es.complex_id = :c AND es.deleted_at IS NULL AND es.status IN ('scheduled','worked') AND es.work_date BETWEEN :from AND :to
      GROUP BY 1, 2, 3 ORDER BY 1, 2, 3`, { replacements: { c: ctx.complexId, from, to }, type: QueryTypes.SELECT });
  }
}
module.exports = new ShiftsService();
module.exports.window = window;
