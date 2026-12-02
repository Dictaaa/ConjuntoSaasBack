'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { employeeOf, isHr } = require('../../core/selfEmployee');
const { localParts, addDays, dowOf } = require('../../core/tz');
const { AppError, Conflict, Forbidden, NotFound } = require('../../core/errors');
const { getParams } = require('./hrParams');
const { OvertimeRecord, EmploymentContract, Employee, Person } = require('../../models');

const E = (s, c, m) => new AppError(s, c, m);
const NONE = '00000000-0000-0000-0000-000000000000';
// Horas EXTRA (no recargos): máximo 2 al día y 12 a la semana
const EXTRA = ['day_overtime', 'night_overtime', 'sunday_holiday_overtime_day', 'sunday_holiday_overtime_night'];
const MAX_DAY = 2, MAX_WEEK = 12;
const inc = [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] }];
const weekOf = (date) => { const start = addDays(date, 1 - dowOf(date)); return [start, addDays(start, 6)]; };

class OvertimeService extends BaseService {
  constructor() {
    super(OvertimeRecord, { filters: ['employeeId', 'status', 'overtimeType'], sortFields: ['workDate', 'createdAt'], defaultSort: [['workDate', 'DESC']], listInclude: inc, detailInclude: inc });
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
  /** Valor de la hora ordinaria = salario mensual / (horas semanales × 5). Cada hora se paga con el factor de su tipo. */
  async request(ctx, dto) {
    const hr = isHr(ctx);
    let emp;
    if (dto.employeeId && hr) { emp = await Employee.findOne({ where: { id: dto.employeeId, complexId: ctx.complexId } }); if (!emp) throw NotFound('Empleado'); }
    else { emp = await employeeOf(ctx); if (!emp) throw E(403, 'NOT_AN_EMPLOYEE', 'Tu usuario no está ligado a un empleado'); if (dto.employeeId && dto.employeeId !== emp.id) throw Forbidden('Solo puedes registrar tus propias horas', 'NOT_YOURSELF'); }
    const contract = await EmploymentContract.findOne({ where: { employeeId: emp.id, status: 'active' } });
    if (!contract) throw E(422, 'NO_ACTIVE_CONTRACT', 'El empleado no tiene contrato vigente');
    if (contract.salaryType === 'integral') throw E(422, 'INTEGRAL_NO_OVERTIME', 'El salario integral no genera horas extra ni recargos');
    if (EXTRA.includes(dto.overtimeType)) {
      const [ws, we] = weekOf(dto.workDate), sum = async (where) => (await OvertimeRecord.sum('hours', { where: { employeeId: emp.id, overtimeType: { [Op.in]: EXTRA }, status: { [Op.in]: ['pending', 'approved'] }, ...where } })) || 0;
      if ((await sum({ workDate: dto.workDate })) + dto.hours > MAX_DAY) throw E(422, 'OVERTIME_LIMIT', `Máximo ${MAX_DAY} horas extra al día`);
      if ((await sum({ workDate: { [Op.between]: [ws, we] } })) + dto.hours > MAX_WEEK) throw E(422, 'OVERTIME_LIMIT', `Máximo ${MAX_WEEK} horas extra a la semana`);
    }
    const P = await getParams(ctx, dto.workDate.slice(0, 4), { required: false });
    const multiplier = P.overtime[dto.overtimeType], hourly = Number(contract.baseSalary) / (Number(contract.weeklyHours) * 5);
    const row = await OvertimeRecord.create({ complexId: ctx.complexId, employeeId: emp.id, workDate: dto.workDate, overtimeType: dto.overtimeType, hours: dto.hours, multiplier, hourlyRate: hourly.toFixed(2),
      amount: Math.round(dto.hours * hourly * multiplier), status: 'pending', notes: dto.notes || null });
    if (hr && dto.approve) return this.approve(ctx, row.id);
    return this.getById(ctx, row.id);
  }
  async locked(r) { if (r.payrollPeriodId) throw Conflict('Ya fue incluida en una nómina: no se puede modificar', 'IN_PAYROLL'); }
  async approve(ctx, id) {
    const r = await this.findOrFail(ctx, id);
    if (r.status !== 'pending') throw Conflict(`El registro está "${r.status}"`, 'NOT_PENDING');
    await r.update({ status: 'approved', approvedBy: ctx.userId, approvedAt: new Date() });
    return this.getById(ctx, id);
  }
  async reject(ctx, id, reason) {
    const r = await this.findOrFail(ctx, id);
    if (r.status !== 'pending') throw Conflict(`El registro está "${r.status}"`, 'NOT_PENDING');
    await r.update({ status: 'rejected', approvedBy: ctx.userId, approvedAt: new Date(), notes: `${r.notes || ''}\nRechazada: ${reason}`.trim() });
    return this.getById(ctx, id);
  }
  async cancel(ctx, id) {
    const r = await this.findOrFail(ctx, id);
    await this.locked(r);
    if (!['pending', 'approved'].includes(r.status)) throw Conflict(`El registro está "${r.status}"`, 'NOT_CANCELLABLE');
    if (r.status === 'approved' && !isHr(ctx)) throw Forbidden('Solo RR. HH. cancela horas ya aprobadas', 'HR_ONLY');
    await r.update({ status: 'cancelled' });
    return this.getById(ctx, id);
  }
}
module.exports = new OvertimeService();
