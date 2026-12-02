'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { nextNumber } = require('../../core/numbering');
const { employeeOf } = require('../../core/selfEmployee');
const { localParts, addDays } = require('../../core/tz');
const { AppError, Conflict, NotFound, Unprocessable } = require('../../core/errors');
const { getParams } = require('./hrParams');
const { calculatePayroll, overlapDays, round } = require('./payrollCalc');
const { sequelize, PayrollPeriod, PayrollEntry, PayrollEntryItem, Payslip, EmploymentContract, Employee, Person, LeaveRequest, AttendanceRecord, OvertimeRecord, Expense, ExpenseCategory } = require('../../models');

const E = (s, c, m) => new AppError(s, c, m);
const empInc = [{ model: Employee, as: 'employee', attributes: ['id', 'employeeCode'], include: [{ model: Person, as: 'person', attributes: ['id', 'fullName', 'documentNumber'] }] }];
const todayOf = (ctx) => localParts(new Date(), ctx.timezone || 'America/Bogota').date;
const lastDay = (d) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0)).getUTCDate();
const sumBy = (items, t) => items.filter((i) => i.itemType === t).reduce((s, i) => s + Number(i.amount), 0);

/** Nómina interna por periodos. Ciclo: draft → calculated → approved (con desprendibles) → paid. */
class PayrollService extends BaseService {
  constructor() {
    super(PayrollPeriod, { filters: ['status', 'periodType'], sortFields: ['periodStart', 'createdAt'], defaultSort: [['periodStart', 'DESC']] });
  }
  async create(ctx, dto) {
    const { periodType: t, periodStart: s, periodEnd: e } = dto;
    if (e < s) throw Unprocessable('periodEnd no puede ser anterior a periodStart');
    const day = +s.slice(8), eday = +e.slice(8), sameMonth = s.slice(0, 7) === e.slice(0, 7);
    if (t === 'monthly' && !(day === 1 && sameMonth && eday === lastDay(s))) throw E(422, 'BAD_PERIOD', 'Un periodo mensual va del día 1 al último día del mes');
    if (t === 'biweekly' && !sameMonth) throw E(422, 'BAD_PERIOD', 'Un periodo quincenal va del 1 al 15 o del 16 al último día del mes');
    if (t === 'biweekly' && !((day === 1 && eday === 15) || (day === 16 && eday === lastDay(s)))) throw E(422, 'BAD_PERIOD', 'Un periodo quincenal va del 1 al 15 o del 16 al último día del mes');
    if (t === 'weekly' && addDays(s, 6) !== e) throw E(422, 'BAD_PERIOD', 'Un periodo semanal tiene 7 días');
    if (await PayrollPeriod.count({ where: { complexId: ctx.complexId, status: { [Op.ne]: 'void' }, periodStart: { [Op.lte]: e }, periodEnd: { [Op.gte]: s }, periodType: t } })) throw E(409, 'PERIOD_OVERLAP', 'Ya existe un periodo de ese tipo que se cruza');
    return super.create(ctx, { ...dto, status: 'draft' });
  }
  async remove(ctx, id) {
    const p = await this.findOrFail(ctx, id);
    if (p.status !== 'draft') throw Conflict('Solo se elimina un periodo en borrador', 'NOT_DRAFT');
    return super.remove(ctx, id);
  }

  /** Para cada empleado con contrato en el periodo: ausencias, licencias y horas extra aprobadas → liquidación. Recalcular conserva los ajustes manuales. */
  async calculate(ctx, id) {
    const period = await this.findOrFail(ctx, id);
    if (!['draft', 'calculated'].includes(period.status)) throw Conflict(`El periodo está "${period.status}"`, 'NOT_CALCULABLE');
    const P = await getParams(ctx, period.periodStart.slice(0, 4));
    const { periodStart: ps, periodEnd: pe } = period;

    const all = await EmploymentContract.findAll({ where: { complexId: ctx.complexId, status: { [Op.in]: ['active', 'terminated', 'renewed', 'expired'] }, startDate: { [Op.lte]: pe } }, include: [{ model: Employee, as: 'employee' }] });
    const byEmp = new Map();
    for (const c of all) {
      const effEnd = c.terminatedAt || c.endDate;
      if (effEnd && effEnd < ps) continue;
      const cur = byEmp.get(c.employeeId);
      if (!cur || c.startDate > cur.startDate) byEmp.set(c.employeeId, c);
    }
    const previous = await PayrollEntry.findAll({ where: { payrollPeriodId: id }, include: [{ model: PayrollEntryItem, as: 'payrollEntryItems' }] });
    const manual = new Map(previous.map((e) => [e.employeeId, e.payrollEntryItems.filter((i) => i.conceptCode.startsWith('MANUAL_'))]));
    await PayrollEntry.destroy({ where: { payrollPeriodId: id }, force: true });
    await OvertimeRecord.update({ payrollPeriodId: null }, { where: { payrollPeriodId: id } });

    const out = [], skipped = [];
    for (const [employeeId, c] of byEmp) {
      const contract = { ...c.toJSON(), endDate: c.terminatedAt || c.endDate };
      const leaves = await LeaveRequest.findAll({ where: { employeeId, status: 'approved', startDate: { [Op.lte]: pe }, endDate: { [Op.gte]: ps } } });
      const absence = { unpaid: 0, absent: 0, incapacity: 0, vacation: 0, paidLeave: 0 };
      for (const l of leaves) {
        const n = overlapDays(l.startDate, l.endDate, ps, pe);
        if (!l.isPaid || l.leaveType === 'unpaid_leave') absence.unpaid += n;
        else if (l.leaveType === 'vacation') absence.vacation += n;
        else if (['sick_leave', 'work_accident'].includes(l.leaveType)) absence.incapacity += n;
        else absence.paidLeave += n;
      }
      absence.absent = await AttendanceRecord.count({ where: { employeeId, status: 'absent', workDate: { [Op.between]: [ps, pe] } }, distinct: true, col: 'work_date' });
      const overtime = await OvertimeRecord.findAll({ where: { employeeId, status: 'approved', workDate: { [Op.between]: [ps, pe] }, payrollPeriodId: null } });

      const r = calculatePayroll({ contract, period: { start: ps, end: pe, type: period.periodType }, params: P, absence, overtime });
      if (r.employedDays <= 0) { skipped.push(employeeId); continue; }
      const items = [...r.items, ...(manual.get(employeeId) || []).map((m, i) => ({ itemType: m.itemType, conceptCode: m.conceptCode, name: m.name, baseAmount: m.baseAmount, rate: m.rate, amount: Number(m.amount), sortOrder: 900 + i }))];
      const entry = await PayrollEntry.create({ complexId: ctx.complexId, payrollPeriodId: id, employeeId, contractId: c.id, baseSalary: contract.baseSalary, daysWorked: r.paidSalaryDays, status: 'calculated',
        earningsTotal: sumBy(items, 'earning'), deductionsTotal: sumBy(items, 'deduction'), employerContributionsTotal: sumBy(items, 'employer_contribution'), provisionsTotal: sumBy(items, 'provision') });
      await PayrollEntryItem.bulkCreate(items.map((i) => ({ ...i, complexId: ctx.complexId, payrollEntryId: entry.id })));
      if (overtime.length) await OvertimeRecord.update({ payrollPeriodId: id }, { where: { id: overtime.map((o) => o.id) } });
      out.push(entry.id);
    }
    await period.update({ status: 'calculated' });
    return { ...(await this.summary(ctx, id)), skippedEmployees: skipped.length };
  }

  async summary(ctx, id) {
    const period = await this.findOrFail(ctx, id);
    const entries = await PayrollEntry.findAll({ where: { payrollPeriodId: id }, include: empInc, order: [['createdAt', 'ASC']] });
    const t = (k) => entries.reduce((s, e) => s + Number(e[k]), 0);
    return { period: period.toJSON(), entries: entries.map((e) => ({ id: e.id, employee: e.employee.person.fullName, employeeCode: e.employee.employeeCode, baseSalary: e.baseSalary, daysWorked: e.daysWorked, earningsTotal: e.earningsTotal,
      deductionsTotal: e.deductionsTotal, netPay: e.netPay, employerContributionsTotal: e.employerContributionsTotal, provisionsTotal: e.provisionsTotal, status: e.status })),
      totals: { employees: entries.length, earnings: t('earningsTotal'), deductions: t('deductionsTotal'), netPay: t('netPay'), employerContributions: t('employerContributionsTotal'), provisions: t('provisionsTotal'),
        employerCost: t('earningsTotal') + t('employerContributionsTotal') + t('provisionsTotal') } };
  }
  async entry(ctx, id, entryId) {
    await this.findOrFail(ctx, id);
    const e = await PayrollEntry.findOne({ where: { id: entryId, payrollPeriodId: id, complexId: ctx.complexId }, include: [...empInc, { model: PayrollEntryItem, as: 'payrollEntryItems', required: false }] });
    if (!e) throw NotFound('Liquidación');
    const j = e.toJSON(); j.payrollEntryItems.sort((a, b) => a.sortOrder - b.sortOrder);
    return j;
  }

  // ---------- ajustes manuales ----------
  async editable(ctx, id, entryId) {
    const p = await this.findOrFail(ctx, id);
    if (!['draft', 'calculated'].includes(p.status)) throw Conflict('El periodo ya está aprobado: reábralo para ajustar', 'NOT_EDITABLE');
    const e = await PayrollEntry.findOne({ where: { id: entryId, payrollPeriodId: id, complexId: ctx.complexId } });
    if (!e) throw NotFound('Liquidación');
    return e;
  }
  async retotal(entry) {
    const items = await PayrollEntryItem.findAll({ where: { payrollEntryId: entry.id } });
    await entry.update({ earningsTotal: sumBy(items, 'earning'), deductionsTotal: sumBy(items, 'deduction'), employerContributionsTotal: sumBy(items, 'employer_contribution'), provisionsTotal: sumBy(items, 'provision') });
  }
  /** Bonificación, comisión o descuento autorizado por el trabajador (los descuentos requieren su autorización escrita). */
  async addManual(ctx, id, entryId, { itemType, name, amount }) {
    const e = await this.editable(ctx, id, entryId);
    const n = await PayrollEntryItem.count({ where: { payrollEntryId: e.id, conceptCode: { [Op.like]: 'MANUAL_%' } } });
    await PayrollEntryItem.create({ complexId: ctx.complexId, payrollEntryId: e.id, itemType, conceptCode: `MANUAL_${n + 1}`, name, amount, sortOrder: 900 + n });
    await this.retotal(e);
    return this.entry(ctx, id, entryId);
  }
  async removeManual(ctx, id, entryId, itemId) {
    const e = await this.editable(ctx, id, entryId);
    const it = await PayrollEntryItem.findOne({ where: { id: itemId, payrollEntryId: e.id } });
    if (!it || !it.conceptCode.startsWith('MANUAL_')) throw NotFound('Ajuste manual');
    await it.destroy({ force: true });
    await this.retotal(e);
    return this.entry(ctx, id, entryId);
  }

  // ---------- ciclo ----------
  async approve(ctx, id) {
    const p = await this.findOrFail(ctx, id);
    if (p.status !== 'calculated') throw Conflict(`El periodo está "${p.status}": calcúlelo primero`, 'NOT_CALCULATED');
    const entries = await PayrollEntry.findAll({ where: { payrollPeriodId: id } });
    if (!entries.length) throw Unprocessable('El periodo no tiene liquidaciones');
    for (const e of entries) {
      await e.update({ status: 'approved' });
      await Payslip.create({ complexId: ctx.complexId, payrollEntryId: e.id, payslipNumber: await nextNumber(ctx, 'payslip'), issuedAt: new Date() });
    }
    await p.update({ status: 'approved' });
    return this.summary(ctx, id);
  }
  async reopen(ctx, id) {
    const p = await this.findOrFail(ctx, id);
    if (p.status !== 'approved') throw Conflict('Solo se reabre un periodo aprobado y no pagado', 'NOT_REOPENABLE');
    const entries = await PayrollEntry.findAll({ where: { payrollPeriodId: id } });
    await Payslip.destroy({ where: { payrollEntryId: entries.map((e) => e.id) }, force: true });
    await PayrollEntry.update({ status: 'calculated' }, { where: { payrollPeriodId: id } });
    await p.update({ status: 'calculated' });
    return this.summary(ctx, id);
  }
  async pay(ctx, id, { paymentMethod, paymentDate }) {
    const p = await this.findOrFail(ctx, id);
    if (p.status !== 'approved') throw Conflict(`El periodo está "${p.status}": apruébelo primero`, 'NOT_APPROVED');
    await PayrollEntry.update({ status: 'paid', paidAt: new Date(), paymentMethod }, { where: { payrollPeriodId: id } });
    await p.update({ status: 'paid', paymentDate: paymentDate || todayOf(ctx) });
    return this.summary(ctx, id);
  }
  /** Gasto en borrador (categoría NOMINA) por el neto pagado, ligado a las liquidaciones. */
  async expense(ctx, id) {
    const p = await this.findOrFail(ctx, id);
    if (!['approved', 'paid'].includes(p.status)) throw Conflict('Solo se genera el gasto de una nómina aprobada o pagada', 'NOT_APPROVED');
    const entries = await PayrollEntry.findAll({ where: { payrollPeriodId: id } });
    if (entries.some((e) => e.expenseId)) throw Conflict('La nómina ya tiene un gasto asociado', 'HAS_EXPENSE');
    const net = entries.reduce((s, e) => s + Number(e.netPay), 0), cat = await ExpenseCategory.findOne({ where: { complexId: ctx.complexId, code: 'NOMINA' } });
    const exp = await Expense.create({ complexId: ctx.complexId, expenseNumber: await nextNumber(ctx, 'expense'), expenseCategoryId: cat ? cat.id : null, description: `Nómina ${p.periodType} ${p.periodStart} a ${p.periodEnd}`, subtotal: net, status: 'draft' });
    await PayrollEntry.update({ expenseId: exp.id }, { where: { payrollPeriodId: id } });
    return { expense: { id: exp.id, expenseNumber: exp.expenseNumber, subtotal: exp.subtotal, status: exp.status }, summary: await this.summary(ctx, id) };
  }

  // ---------- desprendibles ----------
  async payslipView(ctx, slip) {
    const e = await PayrollEntry.findByPk(slip.payrollEntryId, { include: [...empInc, { model: PayrollEntryItem, as: 'payrollEntryItems' }, { model: PayrollPeriod, as: 'payrollPeriod' }] });
    const j = e.toJSON(); j.payrollEntryItems.sort((a, b) => a.sortOrder - b.sortOrder);
    return { payslip: slip.toJSON(), period: j.payrollPeriod, employee: j.employee, baseSalary: j.baseSalary, daysWorked: j.daysWorked, earningsTotal: j.earningsTotal, deductionsTotal: j.deductionsTotal, netPay: j.netPay,
      items: j.payrollEntryItems.filter((i) => ['earning', 'deduction'].includes(i.itemType)) };     // el empleado ve devengados y deducciones, no el costo patronal
  }
  async myPayslips(ctx) {
    const me = await employeeOf(ctx);
    if (!me) return [];
    const entries = await PayrollEntry.findAll({ where: { employeeId: me.id }, attributes: ['id'] });
    const slips = await Payslip.findAll({ where: { payrollEntryId: entries.map((e) => e.id) }, order: [['issuedAt', 'DESC']] });
    return slips;
  }
  async payslip(ctx, id, isStaff) {
    const slip = await Payslip.findOne({ where: { id, complexId: ctx.complexId } });
    if (!slip) throw NotFound('Desprendible');
    if (!isStaff) {
      const me = await employeeOf(ctx), e = await PayrollEntry.findByPk(slip.payrollEntryId);
      if (!me || !e || e.employeeId !== me.id) throw NotFound('Desprendible');
      if (!slip.viewedAt) await slip.update({ viewedAt: new Date() });
    }
    return this.payslipView(ctx, slip);
  }
}
module.exports = new PayrollService();
