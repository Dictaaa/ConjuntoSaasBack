'use strict';
/**
 * Intereses de mora de cuotas de administración (Ley 675 de 2001, art. 30: hasta 1,5 veces el interés
 * bancario corriente = tasa de usura certificada).
 *
 * Reglas implementadas:
 *  - La mora empieza el día siguiente a (vencimiento + días de gracia).
 *  - Interés SIMPLE sobre el capital pendiente; nunca se cobran intereses sobre intereses
 *    (las facturas de tipo "interest" y los conceptos con accrues_interest = false no generan mora).
 *  - Tasa diaria equivalente a la E.A.:  (1 + EA)^(1/365) − 1.
 *  - usury_max: se usa la tasa de usura vigente cada día. fixed_annual / fixed_monthly: tasa configurada,
 *    limitada por la usura cuando hay una registrada.
 *  - El saldo se ajusta por los pagos confirmados: un pago deja de generar interés desde el día SIGUIENTE a su fecha.
 *  - Idempotente: interest_calculations guarda hasta qué día se liquidó cada factura; repetir no duplica.
 *  - Genera UNA factura de intereses por vivienda y corrida, con un ítem por factura de origen.
 *    Anularla (condonar) no vuelve a cobrar esos días.
 */
const { Op, QueryTypes } = require('sequelize');
const { toCents, fromCents } = require('../../core/money');
const { Unprocessable } = require('../../core/errors');
const invoices = require('./invoices.service');
const { sequelize, Invoice, Unit, FeeConcept, FiscalPeriod, BillingSetting, UsuryRate, InterestCalculation } = require('../../models');

const OPEN = ['issued', 'partially_paid', 'overdue'];
const dayNum = (s) => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000);
const dayStr = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
const dailyRate = (eaPct) => (1 + eaPct / 100) ** (1 / 365) - 1;
const todayIn = (tz) => new Date().toLocaleDateString('en-CA', { timeZone: tz || 'America/Bogota' });

/** E.A. (%) aplicable según la configuración y la tasa de usura de ese día. null = falta la tasa de usura. */
function effectiveRate(settings, usury) {
  const cap = usury ? Number(usury.annualEffectiveRate) : null;
  if (settings.interestRateType === 'usury_max') return cap;
  const ea = settings.interestRateType === 'fixed_monthly'
    ? ((1 + Number(settings.interestRate) / 100) ** 12 - 1) * 100 : Number(settings.interestRate);
  return cap === null ? ea : Math.min(ea, cap);
}

async function calculate(ctx, { asOf, unitId, dryRun = false, dueDays = 10 } = {}) {
  const settings = await BillingSetting.findOne({ where: { complexId: ctx.complexId } });
  if (!settings || !settings.interestEnabled) throw Unprocessable('Los intereses de mora están deshabilitados en la configuración de facturación');
  if (settings.interestRateType !== 'usury_max' && !(Number(settings.interestRate) > 0)) throw Unprocessable('Falta interestRate en la configuración de facturación');

  const asOfStr = asOf || todayIn(ctx.timezone);
  const asOfDay = dayNum(asOfStr);
  const grace = settings.graceDays || 0;

  const open = await Invoice.findAll({
    where: { complexId: ctx.complexId, status: { [Op.in]: OPEN }, invoiceType: { [Op.notIn]: ['interest', 'credit_note'] }, balance: { [Op.gt]: 0 },
      dueDate: { [Op.lt]: dayStr(asOfDay - grace) }, ...(unitId ? { unitId } : {}) },
    include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }], order: [['unitId', 'ASC'], ['dueDate', 'ASC'], ['invoiceNumber', 'ASC']],
  });
  const result = { asOf: asOfStr, dryRun, evaluated: open.length, items: [], invoicesCreated: [], totalInterest: '0.00', warnings: [] };
  if (!open.length) return result;

  const ids = open.map((i) => i.id);
  const q = (sql) => sequelize.query(sql, { replacements: { ids }, type: QueryTypes.SELECT });
  const [shares, allocs, lasts] = await Promise.all([
    // parte del total que genera mora (ítems cuyo concepto tiene accrues_interest; sin concepto = sí genera)
    q(`SELECT it.invoice_id, SUM(it.total_amount) AS total,
              COALESCE(SUM(it.total_amount) FILTER (WHERE COALESCE(fc.accrues_interest, true)), 0) AS bearing
         FROM invoice_items it LEFT JOIN fee_concepts fc ON fc.id = it.fee_concept_id
        WHERE it.invoice_id IN (:ids) AND it.deleted_at IS NULL GROUP BY it.invoice_id`),
    q(`SELECT a.invoice_id, p.payment_date::text AS pay_date, a.amount FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
        WHERE a.invoice_id IN (:ids) AND a.reversed_at IS NULL AND a.deleted_at IS NULL AND p.status = 'confirmed' ORDER BY p.payment_date`),
    q(`SELECT invoice_id, MAX(period_end)::text AS last_end FROM interest_calculations WHERE invoice_id IN (:ids) GROUP BY invoice_id`),
  ]);
  const shareOf = new Map(shares.map((s) => [s.invoice_id, Number(s.total) > 0 ? Number(s.bearing) / Number(s.total) : 1]));
  const lastEnd = new Map(lasts.map((l) => [l.invoice_id, dayNum(l.last_end)]));
  const allocBy = new Map();
  for (const a of allocs) { if (!allocBy.has(a.invoice_id)) allocBy.set(a.invoice_id, []); allocBy.get(a.invoice_id).push({ day: dayNum(a.pay_date), cents: toCents(a.amount) }); }

  const minStart = Math.min(...open.map((i) => dayNum(i.dueDate) + grace + 1));
  const rates = await UsuryRate.findAll({ where: { rateType: 'consumer_ordinary', validTo: { [Op.gte]: dayStr(minStart) }, validFrom: { [Op.lte]: asOfStr } }, order: [['validFrom', 'ASC']] });
  const rateRows = rates.map((r) => ({ r, from: dayNum(r.validFrom), to: dayNum(r.validTo) }));
  const usuryAt = (d) => rateRows.find((x) => d >= x.from && d <= x.to)?.r || null;

  for (const inv of open) {
    const start = Math.max(dayNum(inv.dueDate) + grace + 1, (lastEnd.get(inv.id) ?? -Infinity) + 1);
    if (start > asOfDay) continue;
    const total = toCents(inv.total), share = shareOf.get(inv.id) ?? 1, pays = allocBy.get(inv.id) || [];

    const cuts = new Set([start, asOfDay + 1]);
    for (const x of rateRows) { for (const b of [x.from, x.to + 1]) if (b > start && b <= asOfDay) cuts.add(b); }
    for (const p of pays) if (p.day + 1 > start && p.day + 1 <= asOfDay) cuts.add(p.day + 1);
    const points = [...cuts].sort((a, b) => a - b);

    const segments = []; let missing = null;
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1], days = b - a;
      const balance = total - pays.filter((p) => p.day < a).reduce((s, p) => s + p.cents, 0);
      const base = Math.max(balance, 0) * share;
      if (base <= 0) continue;
      const usury = usuryAt(a); const ea = effectiveRate(settings, usury);
      if (ea === null) { missing = dayStr(a); break; }
      segments.push({ from: dayStr(a), to: dayStr(b - 1), days, principalBalance: fromCents(Math.round(base)), annualRate: ea,
        usuryRateId: usury ? usury.id : null, cents: Math.round(base * dailyRate(ea) * days) });
    }
    if (missing) { result.warnings.push(`${inv.invoiceNumber}: no hay tasa de usura registrada para ${missing}; se liquidará cuando exista`); continue; }
    const cents = segments.reduce((s, x) => s + x.cents, 0);
    if (cents <= 0) continue;
    result.items.push({ invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, unitId: inv.unitId, unitCode: inv.unit.code, billedPersonId: inv.billedPersonId,
      interest: fromCents(cents), cents, segments: segments.map(({ cents: c, ...s }) => ({ ...s, interest: fromCents(c) })), _segCents: segments.map((s) => s.cents), _segRaw: segments });
  }
  result.totalInterest = fromCents(result.items.reduce((s, i) => s + i.cents, 0));

  if (!dryRun && result.items.length) {
    const concept = await FeeConcept.findOne({ where: { complexId: ctx.complexId, code: 'INT' } });
    const d = new Date(asOfStr + 'T00:00:00Z'); const period = await FiscalPeriod.findOne({ where: { complexId: ctx.complexId, year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, status: 'open' } });
    const byUnit = new Map();
    for (const it of result.items) { if (!byUnit.has(it.unitId)) byUnit.set(it.unitId, []); byUnit.get(it.unitId).push(it); }

    for (const [uId, list] of byUnit) {
      const invoice = await Invoice.create({ complexId: ctx.complexId, unitId: uId, billedPersonId: list[0].billedPersonId, fiscalPeriodId: period?.id || null,
        invoiceType: 'interest', status: 'issued', issueDate: asOfStr, dueDate: dayStr(asOfDay + dueDays), invoiceNumber: await invoices.nextNumber(ctx),
        notes: `Intereses de mora liquidados al ${asOfStr}` });
      const items = await invoices.addItems(ctx, invoice.id, list.map((it, i) => ({ feeConceptId: concept?.id || null, quantity: 1, unitPrice: it.interest, discountAmount: 0, taxRate: 0,
        description: `Interés de mora ${it.invoiceNumber} del ${it.segments[0].from} al ${it.segments.at(-1).to}` })));
      for (let i = 0; i < list.length; i++) {
        await InterestCalculation.bulkCreate(list[i]._segRaw.map((s) => ({ complexId: ctx.complexId, invoiceId: list[i].invoiceId, usuryRateId: s.usuryRateId,
          chargedInvoiceItemId: items[i].id, calculatedOn: asOfStr, periodStart: s.from, periodEnd: s.to, days: s.days,
          principalBalance: s.principalBalance, annualRate: s.annualRate, interestAmount: fromCents(s.cents) })));
        list[i].chargedInvoiceId = invoice.id;
      }
      const fresh = await invoice.reload();
      result.invoicesCreated.push({ id: fresh.id, invoiceNumber: fresh.invoiceNumber, unitId: uId, unitCode: list[0].unitCode, total: fresh.total });
    }
  }
  for (const it of result.items) { delete it._segCents; delete it._segRaw; delete it.cents; delete it.billedPersonId; }
  return result;
}
module.exports = { calculate, effectiveRate, dailyRate };
