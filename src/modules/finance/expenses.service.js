'use strict';
/**
 * Gastos (cuentas por pagar) y sus pagos (comprobantes de egreso).
 *
 * Ciclo: borrador → aprobado → abonado → pagado (o anulado). El total y el saldo los calcula PostgreSQL (columnas generadas) y
 * el trigger trg_expense_payments_refresh mantiene amount_paid y el estado al registrar o reversar pagos: aquí solo se valida.
 * Los gastos que nacen de una orden de trabajo o de una nómina llegan en borrador con su vínculo.
 */
const { Op, col, where: sqlWhere } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { nextNumber } = require('../../core/numbering');
const { toCents } = require('../../core/money');
const { localParts } = require('../../core/tz');
const { BadRequest, Conflict, NotFound, Unprocessable } = require('../../core/errors');
const { Expense, ExpenseCategory, ExpensePayment, Provider, BankAccount, WorkOrder, PayrollEntry, Contract, User } = require('../../models');

const PAYABLE = ['approved', 'partially_paid'];
const today = (ctx) => localParts(new Date(), ctx.timezone || 'America/Bogota').date;

const listInclude = [
  { model: ExpenseCategory, as: 'expenseCategory', attributes: ['id', 'code', 'name'] },
  { model: Provider, as: 'provider', attributes: ['id', 'legalName', 'tradeName', 'taxId'] },
];
const detailInclude = [
  ...listInclude,
  { model: ExpensePayment, as: 'expensePayments', separate: true, order: [['paymentDate', 'DESC'], ['createdAt', 'DESC']],
    include: [{ model: BankAccount, as: 'bankAccount', attributes: ['id', 'bankName', 'accountNumber', 'accountType'] }] },
  { model: WorkOrder, as: 'workOrders', attributes: ['id', 'orderNumber', 'title'], separate: true },
  { model: Contract, as: 'contract', attributes: ['id', 'contractNumber', 'title'], required: false },
  { model: User, as: 'approvedByUser', attributes: ['id', 'firstName', 'lastName'], required: false },
];

class ExpensesService extends BaseService {
  constructor() {
    super(Expense, {
      searchFields: ['expenseNumber', 'description', 'providerInvoiceNumber'],
      filters: ['status', 'providerId', 'expenseCategoryId'],
      sortFields: ['expenseNumber', 'expenseDate', 'dueDate', 'total', 'balance', 'createdAt'],
      defaultSort: [['expenseDate', 'DESC'], ['createdAt', 'DESC']],
      listInclude, detailInclude,
    });
  }

  /** Rango de fechas y "vencidos" (por pagar con vencimiento anterior a hoy). */
  queryWhere(ctx, q) {
    const w = [];
    if (q.from) w.push({ expenseDate: { [Op.gte]: q.from } });
    if (q.to) w.push({ expenseDate: { [Op.lte]: q.to } });
    if (q.payable === true) w.push({ status: { [Op.in]: PAYABLE } });
    if (q.overdue === true) w.push({ status: { [Op.in]: PAYABLE }, dueDate: { [Op.lt]: today(ctx) } });
    return w.length ? { [Op.and]: w } : {};
  }

  async getById(ctx, id) {
    const row = await this.findOrFail(ctx, id, { include: detailInclude });
    const payroll = await PayrollEntry.count({ where: { expenseId: id } });
    return { ...row.toJSON(), payrollEntryCount: payroll };
  }

  async checkRefs(ctx, dto) {
    const own = async (Model, id, what) => { if (id && !(await Model.count({ where: { id, complexId: ctx.complexId } }))) throw NotFound(what); };
    await own(ExpenseCategory, dto.expenseCategoryId, 'Categoría de gasto');
    await own(Provider, dto.providerId, 'Proveedor');
    await own(Contract, dto.contractId, 'Contrato');
  }

  /** El total (subtotal + IVA − retenciones) no puede quedar negativo. */
  checkAmounts(row) {
    const sub = toCents(row.subtotal ?? 0), tax = toCents(row.taxTotal ?? 0), wh = toCents(row.withholdingTotal ?? 0);
    if (wh > sub + tax) throw BadRequest('Las retenciones no pueden superar el subtotal más impuestos');
  }

  async create(ctx, dto) {
    await this.checkRefs(ctx, dto);
    this.checkAmounts(dto);
    if (dto.dueDate && dto.expenseDate && dto.dueDate < dto.expenseDate) throw BadRequest('El vencimiento no puede ser anterior a la fecha del gasto');
    return super.create(ctx, { ...dto, expenseNumber: await nextNumber(ctx, 'expense'), status: 'draft', createdBy: ctx.userId });
  }

  /** En borrador se edita todo; aprobado, solo vencimiento, factura del proveedor y notas. */
  async update(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    if (row.status === 'void') throw Conflict('El gasto está anulado', 'EXPENSE_VOID');
    if (row.status !== 'draft') {
      const allowed = ['dueDate', 'providerInvoiceNumber', 'notes', 'documentId'];
      const extra = Object.keys(dto).filter((k) => !allowed.includes(k));
      if (extra.length) throw Conflict(`Un gasto aprobado solo cambia vencimiento, factura del proveedor y notas (${extra.join(', ')})`, 'EXPENSE_LOCKED');
    }
    await this.checkRefs(ctx, dto);
    this.checkAmounts({ subtotal: row.subtotal, taxTotal: row.taxTotal, withholdingTotal: row.withholdingTotal, ...dto });
    const expenseDate = dto.expenseDate ?? row.expenseDate, dueDate = dto.dueDate === undefined ? row.dueDate : dto.dueDate;
    if (dueDate && expenseDate && dueDate < expenseDate) throw BadRequest('El vencimiento no puede ser anterior a la fecha del gasto');
    return super.update(ctx, id, { ...dto, updatedBy: ctx.userId });
  }

  /** Solo borradores. Si venía de una orden de trabajo o de una nómina, se suelta el vínculo para poder generarlo de nuevo. */
  async remove(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    if (row.status !== 'draft') throw Conflict('Solo se elimina un gasto en borrador; anúlalo si ya fue aprobado', 'EXPENSE_NOT_DRAFT');
    await WorkOrder.update({ expenseId: null }, { where: { expenseId: id } });
    await PayrollEntry.update({ expenseId: null }, { where: { expenseId: id } });
    await row.destroy();
  }

  async approve(ctx, id) {
    const row = await this.findOrFail(ctx, id);
    if (row.status !== 'draft') throw Conflict('Solo se aprueba un gasto en borrador', 'EXPENSE_NOT_DRAFT');
    if (!(toCents(row.total) > 0)) throw Unprocessable('El gasto no tiene valor');
    if (!row.expenseCategoryId) throw Unprocessable('Asigna una categoría antes de aprobar el gasto');
    await row.update({ status: 'approved', approvedBy: ctx.userId, approvedAt: new Date(), updatedBy: ctx.userId });
    return this.getById(ctx, id);
  }

  /** Anula un gasto sin pagos vigentes (los pagos se reversan primero). */
  async void(ctx, id, reason) {
    const row = await this.findOrFail(ctx, id);
    if (row.status === 'void') throw Conflict('El gasto ya está anulado', 'EXPENSE_VOID');
    if (await ExpensePayment.count({ where: { expenseId: id, status: 'confirmed' } })) throw Conflict('El gasto tiene pagos: revérsalos antes de anularlo', 'EXPENSE_HAS_PAYMENTS');
    const notes = [row.notes, `Anulado: ${reason}`].filter(Boolean).join('\n');
    await row.update({ status: 'void', notes, updatedBy: ctx.userId });
    return this.getById(ctx, id);
  }

  /** Registra un pago (comprobante de egreso). El trigger recalcula lo pagado y el estado del gasto. */
  async pay(ctx, id, dto) {
    const row = await this.findOrFail(ctx, id);
    if (!PAYABLE.includes(row.status)) throw Conflict(row.status === 'draft' ? 'Aprueba el gasto antes de pagarlo' : 'El gasto no tiene saldo por pagar', 'EXPENSE_NOT_PAYABLE');
    if (toCents(dto.amount) > toCents(row.balance)) throw BadRequest(`El pago supera el saldo del gasto (${row.balance})`);
    if (dto.bankAccountId && !(await BankAccount.count({ where: { id: dto.bankAccountId, complexId: ctx.complexId, isActive: true } }))) throw NotFound('Cuenta bancaria');
    const paymentDate = dto.paymentDate || today(ctx);
    if (paymentDate < row.expenseDate) throw BadRequest('El pago no puede ser anterior a la fecha del gasto');
    await ExpensePayment.create({ ...dto, paymentDate, complexId: ctx.complexId, expenseId: id, paymentNumber: await nextNumber(ctx, 'expense_payment'),
      status: 'confirmed', paidBy: ctx.userId, createdBy: ctx.userId });
    return this.getById(ctx, id);
  }

  /** Reversa un pago (queda en el historial); el gasto vuelve a tener saldo. */
  async reversePayment(ctx, id, paymentId, reason) {
    await this.findOrFail(ctx, id);
    const p = await ExpensePayment.findOne({ where: { id: paymentId, expenseId: id, complexId: ctx.complexId } });
    if (!p) throw NotFound('Pago');
    if (p.status !== 'confirmed') throw Conflict('Solo se reversa un pago confirmado', 'PAYMENT_NOT_CONFIRMED');
    const notes = [p.notes, `Reversado: ${reason}`].filter(Boolean).join('\n');
    await p.update({ status: 'reversed', notes, updatedBy: ctx.userId });
    return this.getById(ctx, id);
  }

  /** Comprobantes de egreso (todos los pagos), para el listado de egresos y la conciliación. */
  async listPayments(ctx, q) {
    const { page = 1, limit = 25, search, status, bankAccountId, from, to } = q;
    const conds = [{ complexId: ctx.complexId }];
    if (status) conds.push({ status });
    if (bankAccountId) conds.push({ bankAccountId });
    if (from) conds.push({ paymentDate: { [Op.gte]: from } });
    if (to) conds.push({ paymentDate: { [Op.lte]: to } });
    if (search) {
      const like = { [Op.iLike]: `%${String(search).replace(/[%_]/g, '\\$&')}%` };
      conds.push({ [Op.or]: [{ paymentNumber: like }, { reference: like }, sqlWhere(col('expense.expense_number'), like), sqlWhere(col('expense.description'), like)] });
    }
    const lim = Math.min(Number(limit) || 25, 100), pg = Math.max(Number(page) || 1, 1);
    const { rows, count } = await ExpensePayment.findAndCountAll({
      where: { [Op.and]: conds },
      include: [
        { model: Expense, as: 'expense', attributes: ['id', 'expenseNumber', 'description', 'providerId'], include: [{ model: Provider, as: 'provider', attributes: ['id', 'legalName', 'tradeName'] }] },
        { model: BankAccount, as: 'bankAccount', attributes: ['id', 'bankName', 'accountNumber'] },
      ],
      order: [['paymentDate', 'DESC'], ['createdAt', 'DESC']], limit: lim, offset: (pg - 1) * lim, distinct: true,
    });
    return { rows, meta: { page: pg, limit: lim, total: count, pages: Math.ceil(count / lim) } };
  }

  async getPayment(ctx, paymentId) {
    const p = await ExpensePayment.findOne({ where: { id: paymentId, complexId: ctx.complexId }, include: [
      { model: Expense, as: 'expense', include: listInclude },
      { model: BankAccount, as: 'bankAccount', attributes: ['id', 'bankName', 'accountNumber', 'accountType'] },
    ] });
    if (!p) throw NotFound('Comprobante de egreso');
    return p;
  }

  /** Cuentas por pagar: saldo pendiente, vencido y por vencer en los próximos días, y lo pagado en el mes. */
  async summary(ctx) {
    const t = today(ctx);
    const in7 = new Date(Date.parse(`${t}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
    const month = `${t.slice(0, 7)}-01`;
    const sum = (where, field = 'balance') => Expense.sum(field, { where: { complexId: ctx.complexId, ...where } });
    const [payable, overdue, dueSoon, drafts, paidThisMonth] = await Promise.all([
      sum({ status: { [Op.in]: PAYABLE } }),
      sum({ status: { [Op.in]: PAYABLE }, dueDate: { [Op.lt]: t } }),
      sum({ status: { [Op.in]: PAYABLE }, dueDate: { [Op.between]: [t, in7] } }),
      Expense.count({ where: { complexId: ctx.complexId, status: 'draft' } }),
      ExpensePayment.sum('amount', { where: { complexId: ctx.complexId, status: 'confirmed', paymentDate: { [Op.gte]: month } } }),
    ]);
    const n = (v) => Number(v || 0).toFixed(2);
    return { payable: n(payable), overdue: n(overdue), dueSoon: n(dueSoon), draftCount: drafts, paidThisMonth: n(paidThisMonth), asOf: t };
  }
}

module.exports = new ExpensesService();
