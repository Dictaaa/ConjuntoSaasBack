'use strict';
const { QueryTypes } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { toCents, fromCents } = require('../../core/money');
const { unitWhere } = require('../../core/ownScope');
const { Conflict, NotFound, Unprocessable } = require('../../core/errors');
const { amountCents } = require('./feeCalculator');
const { sequelize, Invoice, InvoiceItem, Unit, Person, FeeConcept, FeeSchedule, FiscalPeriod, BillingSetting, UnitOwnership } = require('../../models');

const detail = [
  { model: InvoiceItem, as: 'invoiceItems' },
  { model: Unit, as: 'unit', attributes: ['id', 'code'] },
  { model: Person, as: 'billedPerson', attributes: ['id', 'fullName', 'documentNumber'] },
];
const OPEN = ['issued', 'partially_paid', 'overdue'];

class InvoicesService extends BaseService {
  constructor() {
    super(Invoice, {
      searchFields: ['invoiceNumber'], filters: ['unitId', 'status', 'invoiceType', 'fiscalPeriodId'],
      sortFields: ['invoiceNumber', 'issueDate', 'dueDate', 'total', 'createdAt'], defaultSort: [['issueDate', 'DESC'], ['invoiceNumber', 'DESC']],
      listInclude: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }], detailInclude: detail,
    });
  }
  baseWhere(ctx) { return unitWhere(ctx, 'invoices.create'); } // el residente solo ve las facturas de sus viviendas

  async nextNumber(ctx) {
    const [[r]] = await sequelize.query(`SELECT app.next_number(:c, 'invoice') AS n`, { replacements: { c: ctx.complexId } });
    return r.n;
  }

  async create(ctx, dto) {
    const unit = await Unit.findOne({ where: { id: dto.unitId, complexId: ctx.complexId } });
    if (!unit) throw NotFound('Vivienda');
    const issueDate = dto.issueDate || new Date().toISOString().slice(0, 10);
    if (dto.dueDate < issueDate) throw Unprocessable('La fecha de vencimiento no puede ser anterior a la emisión');
    const invoice = await Invoice.create({
      complexId: ctx.complexId, unitId: dto.unitId, billedPersonId: dto.billedPersonId, fiscalPeriodId: dto.fiscalPeriodId,
      invoiceType: dto.invoiceType, status: 'draft', issueDate, dueDate: dto.dueDate, notes: dto.notes, invoiceNumber: await this.nextNumber(ctx),
    });
    await this.addItems(ctx, invoice.id, dto.items);
    return invoice.reload({ include: detail }); // totales calculados por trigger en la BD
  }

  addItems(ctx, invoiceId, items) {
    return InvoiceItem.bulkCreate(items.map((it, i) => ({ ...it, complexId: ctx.complexId, invoiceId, sortOrder: i })));
  }

  async draftOrFail(ctx, id) {
    const inv = await this.findOrFail(ctx, id);
    if (inv.status !== 'draft') throw Conflict('Solo se puede modificar una factura en borrador', 'INVOICE_NOT_DRAFT');
    return inv;
  }
  async update(ctx, id, dto) { const inv = await this.draftOrFail(ctx, id); await inv.update(dto); return inv.reload({ include: detail }); }
  async addItem(ctx, id, item) { await this.draftOrFail(ctx, id); await this.addItems(ctx, id, [item]); return (await this.findOrFail(ctx, id)).reload({ include: detail }); }
  async removeItem(ctx, id, itemId) {
    await this.draftOrFail(ctx, id);
    const it = await InvoiceItem.findOne({ where: { id: itemId, invoiceId: id } });
    if (!it) throw NotFound('Ítem');
    await it.destroy(); // el trigger recalcula totales (borrado lógico: excluido por deleted_at)
    return (await this.findOrFail(ctx, id)).reload({ include: detail });
  }
  async remove(ctx, id) { await this.draftOrFail(ctx, id); return super.remove(ctx, id); }

  async issue(ctx, id) {
    const inv = await this.draftOrFail(ctx, id);
    if (toCents(inv.total) <= 0) throw Unprocessable('No se puede emitir una factura con total cero');
    await inv.update({ status: 'issued' });
    return inv.reload({ include: detail });
  }

  async void(ctx, id, reason) {
    const inv = await this.findOrFail(ctx, id);
    if (inv.status === 'void') throw Conflict('La factura ya está anulada');
    if (toCents(inv.amountPaid) > 0) throw Conflict('Tiene pagos aplicados: reverse primero los pagos', 'INVOICE_HAS_PAYMENTS');
    await inv.update({ status: 'void', voidedAt: new Date(), voidedBy: ctx.userId, voidReason: reason });
    return inv.reload({ include: detail });
  }

  /**
   * Facturación masiva mensual: una factura por vivienda activa según la tarifa vigente del concepto.
   * Idempotente: si la vivienda ya tiene factura de ese concepto en el periodo, la omite.
   * Métodos: fixed (monto fijo), by_coefficient (total × coeficiente%), by_area (valor por m² × área privada).
   */
  async generateMonthly(ctx, dto) {
    const concept = await FeeConcept.findOne({ where: { id: dto.feeConceptId, complexId: ctx.complexId } });
    if (!concept) throw NotFound('Concepto de cobro');
    const start = `${dto.year}-${String(dto.month).padStart(2, '0')}-01`;
    const end = new Date(Date.UTC(dto.year, dto.month, 0)).toISOString().slice(0, 10);

    const { Op } = require('sequelize');
    const schedule = await FeeSchedule.findOne({
      where: { feeConceptId: concept.id, complexId: ctx.complexId, validFrom: { [Op.lte]: start }, [Op.or]: [{ validTo: null }, { validTo: { [Op.gte]: start } }] },
      order: [['validFrom', 'DESC']],
    });
    if (!schedule) throw Unprocessable(`No hay tarifa vigente para "${concept.name}" en ${start}`);

    const [period] = await FiscalPeriod.findOrCreate({ where: { complexId: ctx.complexId, year: dto.year, month: dto.month },
      defaults: { complexId: ctx.complexId, year: dto.year, month: dto.month, startDate: start, endDate: end } });
    if (period.status !== 'open') throw Conflict('El periodo contable está cerrado');

    const settings = await BillingSetting.findOne({ where: { complexId: ctx.complexId } });
    const dueDay = Math.min(settings?.dueDay || 10, Number(end.slice(8)));
    const dueDate = dto.dueDate || `${dto.year}-${String(dto.month).padStart(2, '0')}-${String(dueDay).padStart(2, '0')}`;

    const unitWhere = { complexId: ctx.complexId, isActive: true };
    if (schedule.unitKind) unitWhere.kind = schedule.unitKind;
    if (schedule.buildingId) unitWhere.buildingId = schedule.buildingId;
    const units = await Unit.findAll({ where: unitWhere, order: [['code', 'ASC']] });

    const billed = await sequelize.query(
      `SELECT DISTINCT i.unit_id FROM invoices i JOIN invoice_items it ON it.invoice_id = i.id AND it.deleted_at IS NULL
        WHERE i.fiscal_period_id = :p AND it.fee_concept_id = :c AND i.deleted_at IS NULL AND i.status <> 'void'`,
      { replacements: { p: period.id, c: concept.id }, type: QueryTypes.SELECT });
    const already = new Set(billed.map((r) => r.unit_id));
    const owners = new Map((await UnitOwnership.findAll({ where: { complexId: ctx.complexId, endDate: null, isPrimary: true } })).map((o) => [o.unitId, o.personId]));

    let created = 0, skipped = 0, total = 0; const warnings = [];
    for (const u of units) {
      if (already.has(u.id)) { skipped++; continue; }
      const cents = amountCents(concept, schedule, u);
      if (cents <= 0) { skipped++; warnings.push(`${u.code}: monto cero (revisa coeficiente/área)`); continue; }

      const inv = await Invoice.create({ complexId: ctx.complexId, unitId: u.id, billedPersonId: owners.get(u.id) || null, fiscalPeriodId: period.id,
        invoiceType: 'administration', status: 'draft', issueDate: start, dueDate, invoiceNumber: await this.nextNumber(ctx) });
      await this.addItems(ctx, inv.id, [{ feeConceptId: concept.id, description: `${concept.name} ${String(dto.month).padStart(2, '0')}/${dto.year}`,
        quantity: 1, unitPrice: fromCents(cents), discountAmount: 0, taxRate: concept.isTaxable ? concept.taxRate : 0 }]);
      if (dto.issue) await inv.update({ status: 'issued' });
      created++; total += cents;
    }
    return { period: { id: period.id, year: dto.year, month: dto.month }, dueDate, created, skipped, totalBilled: fromCents(total), warnings };
  }
}
module.exports = new InvoicesService();
module.exports.OPEN = OPEN;
