'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { toCents, fromCents } = require('../../core/money');
const { unitWhere } = require('../../core/ownScope');
const { Conflict, NotFound, Unprocessable } = require('../../core/errors');
const { sequelize, Payment, PaymentAllocation, Invoice, Unit } = require('../../models');

const OPEN = ['issued', 'partially_paid', 'overdue'];
const detail = [
  { model: PaymentAllocation, as: 'paymentAllocations', where: { reversedAt: null }, required: false },
  { model: Unit, as: 'unit', attributes: ['id', 'code'] },
];

class PaymentsService extends BaseService {
  constructor() {
    super(Payment, {
      searchFields: ['receiptNumber', 'reference'], filters: ['unitId', 'status', 'paymentMethod'],
      sortFields: ['receiptNumber', 'paymentDate', 'amount', 'createdAt'], defaultSort: [['paymentDate', 'DESC'], ['receiptNumber', 'DESC']],
      listInclude: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }], detailInclude: detail,
    });
  }
  baseWhere(ctx) { return unitWhere(ctx, 'payments.confirm'); }

  async create(ctx, dto) {
    const unit = await Unit.findOne({ where: { id: dto.unitId, complexId: ctx.complexId } });
    if (!unit) throw NotFound('Vivienda');
    const [[n]] = await sequelize.query(`SELECT app.next_number(:c, 'receipt') AS n`, { replacements: { c: ctx.complexId } });
    const { autoConfirm, ...data } = dto;
    const pay = await Payment.create({ ...data, complexId: ctx.complexId, receiptNumber: n.n, status: 'pending', receivedBy: ctx.userId,
      paymentDate: dto.paymentDate || new Date().toISOString().slice(0, 10) });
    if (autoConfirm) return this.confirm(ctx, pay.id, {});
    return pay.reload({ include: detail });
  }

  /**
   * Confirma el pago e imputa a facturas. Todo en una transacción; las facturas se bloquean (FOR UPDATE)
   * para que dos pagos simultáneos no sobre-apliquen un saldo. Los triggers de la BD recalculan
   * amount_paid y el estado (partially_paid / paid) de cada factura.
   * Lo no imputado queda como saldo a favor (vista v_unit_credit_balance).
   */
  async confirm(ctx, id, { allocations } = {}) {
    const pay = await this.findOrFail(ctx, id);
    if (pay.status !== 'pending') throw Conflict(`El pago está "${pay.status}"; solo se confirman pagos pendientes`, 'PAYMENT_NOT_PENDING');
    const open = await Invoice.findAll({ where: { unitId: pay.unitId, complexId: ctx.complexId, status: { [Op.in]: OPEN } },
      order: [['dueDate', 'ASC'], ['invoiceNumber', 'ASC']], lock: true });
    // Imputación legal (C.C. art. 1653): primero intereses, luego capital (más antiguo primero)
    open.sort((a, b) => (b.invoiceType === 'interest') - (a.invoiceType === 'interest') || (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.invoiceNumber.localeCompare(b.invoiceNumber)));
    const byId = new Map(open.map((i) => [i.id, i]));
    let remaining = toCents(pay.amount);
    const plan = [];

    if (allocations?.length) {
      for (const a of allocations) {
        const inv = byId.get(a.invoiceId);
        if (!inv) throw Unprocessable(`La factura ${a.invoiceId} no está abierta o no pertenece a esta vivienda`);
        const cents = toCents(a.amount);
        if (cents > toCents(inv.balance)) throw Unprocessable(`El valor imputado supera el saldo de ${inv.invoiceNumber} (${inv.balance})`);
        plan.push({ invoiceId: inv.id, cents }); remaining -= cents;
      }
      if (remaining < 0) throw Unprocessable('Las imputaciones superan el valor del pago');
    } else {
      for (const inv of open) {
        if (remaining <= 0) break;
        const cents = Math.min(remaining, toCents(inv.balance));
        if (cents > 0) { plan.push({ invoiceId: inv.id, cents }); remaining -= cents; }
      }
    }
    // 1) confirmar el pago ANTES de imputar (los triggers solo cuentan pagos confirmados)
    await pay.update({ status: 'confirmed', confirmedAt: new Date(), confirmedBy: ctx.userId });
    if (plan.length) {
      await PaymentAllocation.bulkCreate(plan.map((p) => ({ complexId: ctx.complexId, paymentId: pay.id, invoiceId: p.invoiceId, amount: fromCents(p.cents) })));
    }
    const out = await pay.reload({ include: detail });
    return { ...out.toJSON(), unappliedAmount: fromCents(remaining) };
  }

  async reject(ctx, id, reason) {
    const pay = await this.findOrFail(ctx, id);
    if (pay.status !== 'pending') throw Conflict('Solo se rechazan pagos pendientes');
    await pay.update({ status: 'rejected', rejectedReason: reason });
    return pay.reload({ include: detail });
  }

  async reverse(ctx, id, reason) {
    const pay = await this.findOrFail(ctx, id);
    if (pay.status !== 'confirmed') throw Conflict('Solo se reversan pagos confirmados');
    await pay.update({ status: 'reversed', reversedAt: new Date(), reversedBy: ctx.userId, reversalReason: reason }); // trigger recalcula facturas
    await PaymentAllocation.update({ reversedAt: new Date() }, { where: { paymentId: id, reversedAt: null } });
    return pay.reload({ include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
  }

  remove() { throw Conflict('Los pagos no se eliminan: use rechazar o reversar', 'PAYMENT_NOT_DELETABLE'); }
}
module.exports = new PaymentsService();
