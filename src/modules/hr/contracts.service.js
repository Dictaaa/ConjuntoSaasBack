'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { addInterval } = require('../../core/dates');
const { localParts, addDays } = require('../../core/tz');
const { AppError, Conflict, NotFound, Unprocessable } = require('../../core/errors');
const { getParams } = require('./hrParams');
const { EmploymentContract, Employee, Person, EmployeeHistoryEvent, EmployeeShift, JobPosition } = require('../../models');

const E = (s, c, m) => new AppError(s, c, m);
const todayOf = (ctx) => localParts(new Date(), ctx.timezone || 'America/Bogota').date;
const inc = [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode', 'employmentStatus'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName'] }] }];
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** Contratos de trabajo. Cada contrato es un registro; el vigente (status active) es único por empleado. */
class ContractsService extends BaseService {
  constructor() {
    super(EmploymentContract, { filters: ['employeeId', 'status', 'contractType'], sortFields: ['startDate', 'endDate', 'createdAt'], defaultSort: [['startDate', 'DESC']], listInclude: inc, detailInclude: inc });
  }
  async event(ctx, employeeId, eventType, eventDate, description, from = null, to = null) {
    return EmployeeHistoryEvent.create({ complexId: ctx.complexId, employeeId, eventType, eventDate, description, fromValue: from, toValue: to });
  }
  /** Salario mínimo legal (solo si el conjunto ya configuró los parámetros). */
  async checkSalary(ctx, d) {
    let P; try { P = await getParams(ctx, (d.startDate || '').slice(0, 4)); } catch { return; }
    const s = Number(d.baseSalary), min = Number(P.smmlv);
    if (d.salaryType === 'integral') { if (s < P.integralMinSmmlv * min) throw E(422, 'SALARY_BELOW_MINIMUM', `El salario integral no puede ser menor a ${P.integralMinSmmlv} SMMLV ($${(P.integralMinSmmlv * min).toLocaleString('es-CO')})`); }
    else if (d.weeklyHours === undefined || Number(d.weeklyHours) >= 44) { if (s < min) throw E(422, 'SALARY_BELOW_MINIMUM', `El salario no puede ser menor al mínimo legal ($${min.toLocaleString('es-CO')})`); }
  }
  /** Reglas del contrato: término, periodo de prueba (máx. 2 meses) y combinaciones válidas. */
  async rules(ctx, d) {
    if (d.contractType === 'fixed_term' && !d.endDate) throw Unprocessable('Un contrato a término fijo requiere fecha de terminación (endDate)');
    if (d.contractType === 'indefinite' && d.endDate) throw Unprocessable('Un contrato a término indefinido no lleva fecha de terminación');
    if (d.endDate && d.endDate < d.startDate) throw Unprocessable('endDate no puede ser anterior a startDate');
    if (d.salaryType === 'integral' && d.receivesTransportAllowance) throw Unprocessable('El salario integral no recibe auxilio de transporte');
    if (d.trialPeriodEnd) {
      if (d.trialPeriodEnd < d.startDate) throw Unprocessable('El periodo de prueba no puede terminar antes del inicio');
      const maxMonths = Number((await getParams(ctx, null, { required: false })).trialMaxMonths) || 2;
      if (d.trialPeriodEnd > addInterval(d.startDate, maxMonths, 'month')) throw E(422, 'TRIAL_TOO_LONG', `El periodo de prueba no puede exceder ${maxMonths} meses`);
      if (d.contractType === 'fixed_term' && d.endDate && daysBetween(d.startDate, d.trialPeriodEnd) > daysBetween(d.startDate, d.endDate) / 5) throw E(422, 'TRIAL_TOO_LONG', 'En un contrato a término fijo la prueba no puede exceder la quinta parte del término');
    }
  }
  async employee(ctx, id) {
    const e = await Employee.findOne({ where: { id, complexId: ctx.complexId } });
    if (!e) throw NotFound('Empleado');
    if (e.employmentStatus === 'terminated') throw Conflict('El empleado está retirado', 'EMPLOYEE_TERMINATED');
    return e;
  }
  async create(ctx, dto) {
    const emp = await this.employee(ctx, dto.employeeId);
    const d = { contractType: dto.contractType, salaryType: 'ordinary', receivesTransportAllowance: dto.salaryType === 'integral' ? false : true, weeklyHours: 44, arlRiskClass: 1, ...dto };
    await this.rules(ctx, d); await this.checkSalary(ctx, d);
    if (dto.positionId && !(await JobPosition.count({ where: { id: dto.positionId, complexId: ctx.complexId } }))) throw NotFound('Cargo');
    const status = dto.status || 'active';
    if (status === 'active' && (await EmploymentContract.count({ where: { employeeId: emp.id, status: 'active' } }))) throw E(409, 'ACTIVE_CONTRACT_EXISTS', 'El empleado ya tiene un contrato vigente: renuévelo o termínelo');
    const first = !(await EmploymentContract.count({ where: { employeeId: emp.id } }));
    const row = await super.create(ctx, { ...d, status, positionId: dto.positionId || emp.positionId });
    if (!emp.hireDate) await emp.update({ hireDate: d.startDate });
    if (dto.positionId) await emp.update({ positionId: dto.positionId });
    await this.event(ctx, emp.id, first ? 'hire' : 'contract_change', d.startDate, `${first ? 'Contratación' : 'Nuevo contrato'} ${d.contractType} (salario $${Number(d.baseSalary).toLocaleString('es-CO')})`, null, { contractId: row.id, baseSalary: d.baseSalary });
    return this.getById(ctx, row.id);
  }
  async update(ctx, id, dto) {
    const c = await this.findOrFail(ctx, id);
    if (!['draft', 'active'].includes(c.status)) throw Conflict('Solo se edita un contrato en borrador o vigente', 'NOT_EDITABLE');
    if (dto.baseSalary !== undefined && c.status === 'active' && Number(dto.baseSalary) !== Number(c.baseSalary)) throw E(409, 'USE_SALARY_CHANGE', 'Para cambiar el salario de un contrato vigente use /salary-change (queda en el historial)');
    const next = { ...c.toJSON(), ...dto };
    await this.rules(ctx, next); await this.checkSalary(ctx, next);
    return super.update(ctx, id, dto);
  }
  async activate(ctx, id) {
    const c = await this.findOrFail(ctx, id);
    if (c.status !== 'draft') throw Conflict(`El contrato está "${c.status}"`, 'NOT_DRAFT');
    if (await EmploymentContract.count({ where: { employeeId: c.employeeId, status: 'active' } })) throw E(409, 'ACTIVE_CONTRACT_EXISTS', 'El empleado ya tiene un contrato vigente');
    await c.update({ status: 'active' });
    return this.getById(ctx, id);
  }

  /** Cambio de salario con efecto inmediato (queda historial con valor anterior y nuevo). */
  async salaryChange(ctx, id, { newSalary, effectiveDate, reason }) {
    const c = await this.findOrFail(ctx, id);
    if (c.status !== 'active') throw Conflict('Solo un contrato vigente admite cambio de salario', 'NOT_ACTIVE');
    if (effectiveDate > todayOf(ctx)) throw E(422, 'FUTURE_CHANGE', 'El cambio debe tener fecha de hoy o anterior (los cambios programados no están soportados)');
    if (effectiveDate < c.startDate) throw Unprocessable('La fecha del cambio es anterior al inicio del contrato');
    await this.checkSalary(ctx, { ...c.toJSON(), baseSalary: newSalary });
    const from = c.baseSalary;
    await c.update({ baseSalary: newSalary });
    await this.event(ctx, c.employeeId, 'salary_change', effectiveDate, reason, { baseSalary: from }, { baseSalary: String(newSalary) });
    return this.getById(ctx, id);
  }

  /**
   * Renovación de un contrato a término fijo: el vigente queda "renewed" y nace uno nuevo desde el día siguiente.
   * Art. 46 C.S.T.: tras 3 prórrogas, la siguiente no puede ser inferior a un año.
   */
  async renew(ctx, id, dto) {
    const old = await this.findOrFail(ctx, id);
    if (old.status !== 'active' || old.contractType !== 'fixed_term') throw Conflict('Solo se renueva un contrato a término fijo vigente', 'NOT_RENEWABLE');
    const start = addDays(old.endDate, 1), contractType = dto.contractType || 'fixed_term';
    const newEnd = dto.newEndDate === undefined && contractType === 'fixed_term' ? addDays(start, Math.max(daysBetween(old.startDate, old.endDate) + 1, 30) - 1) : dto.newEndDate || null;
    const renewals = await EmploymentContract.count({ where: { employeeId: old.employeeId, status: 'renewed' } });
    if (contractType === 'fixed_term' && renewals >= 3 && newEnd && daysBetween(start, newEnd) + 1 < 365) throw E(422, 'RENEWAL_MIN_TERM', 'Después de tres prórrogas, la siguiente no puede ser inferior a un año (art. 46 C.S.T.)');
    const salary = dto.newSalary ?? old.baseSalary, o = old.toJSON();
    const data = { employeeId: old.employeeId, positionId: old.positionId, contractType, salaryType: old.salaryType, startDate: start, endDate: newEnd, baseSalary: salary, receivesTransportAllowance: old.receivesTransportAllowance,
      weeklyHours: old.weeklyHours, arlRiskClass: old.arlRiskClass };
    await this.rules(ctx, data); await this.checkSalary(ctx, data);
    await old.update({ status: 'renewed' });
    const row = await EmploymentContract.create({ ...data, complexId: ctx.complexId, status: 'active' });
    await this.event(ctx, old.employeeId, 'contract_change', start, `Renovación (${renewals + 1}.ª prórroga) hasta ${newEnd || 'indefinido'}`, { contractId: o.id, endDate: o.endDate }, { contractId: row.id, endDate: newEnd });
    return this.getById(ctx, row.id);
  }

  /** Retiro: cierra el contrato vigente, marca al empleado como retirado y cancela turnos futuros. */
  async terminateEmployee(ctx, employeeId, { terminationDate, reason, withJustCause }) {
    const emp = await this.employee(ctx, employeeId);
    if (emp.hireDate && terminationDate < emp.hireDate) throw Unprocessable('La fecha de retiro es anterior a la contratación');
    const active = await EmploymentContract.findOne({ where: { employeeId, status: 'active' } });
    if (active) await active.update({ status: 'terminated', terminatedAt: terminationDate, terminationReason: reason });
    await emp.update({ employmentStatus: 'terminated', terminationDate, terminationReason: reason });
    const cancelled = await EmployeeShift.update({ status: 'cancelled', notes: `Retiro del empleado: ${reason}` }, { where: { employeeId, status: 'scheduled', workDate: { [Op.gt]: terminationDate } } });
    await this.event(ctx, employeeId, 'termination', terminationDate, `${withJustCause ? 'Terminación con justa causa' : 'Terminación'}: ${reason}`, { contractId: active ? active.id : null }, null);
    return { employee: emp.toJSON(), contract: active ? await this.getById(ctx, active.id) : null, cancelledShifts: cancelled[0],
      note: 'El cálculo de la liquidación definitiva (cesantías, prima, vacaciones, indemnización) no está automatizado: hágalo con su contador.' };
  }

  /** Contratos a término fijo próximos a vencer y plazo para avisar la no renovación (30 días, art. 46 C.S.T.). */
  async expiring(ctx, days) {
    const today = todayOf(ctx), limit = addDays(today, days);
    const rows = await EmploymentContract.findAll({ where: { complexId: ctx.complexId, status: 'active', contractType: 'fixed_term', endDate: { [Op.between]: [today, limit] } }, include: inc, order: [['endDate', 'ASC']] });
    return rows.map((c) => ({ ...c.toJSON(), noticeDeadline: addDays(c.endDate, -30), noticeOverdue: addDays(c.endDate, -30) < today, daysToEnd: daysBetween(today, c.endDate) }));
  }
}
module.exports = new ContractsService();
