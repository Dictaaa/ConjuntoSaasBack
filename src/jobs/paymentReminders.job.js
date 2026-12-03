'use strict';
const { Op } = require('sequelize');
const { liveSql } = require('../core/subscription');
const { adminQuery } = require('../config/database');
const { runInTenant } = require('../core/transaction');
const { localParts, addDays } = require('../core/tz');
const logger = require('../config/logger');
const { fanOut, getTemplate, render } = require('../modules/communications/notify');
const { personsOfUnits } = require('../modules/communications/audience');
const { BillingSetting, Invoice, Unit } = require('../models');

const money = (v) => Number(v).toLocaleString('es-CO', { maximumFractionDigits: 0 });

/** Recordatorios de vencimiento: billing_settings.reminder_days_before_due (p. ej. {5,1}). Idempotente por factura + día. */
async function remindComplex(ctx, { today } = {}) {
  const settings = await BillingSetting.findOne({ where: { complexId: ctx.complexId } });
  const days = (settings && settings.reminderDaysBeforeDue) || [];
  const base = today || localParts(new Date(), ctx.timezone || 'America/Bogota').date;
  const out = { invoices: 0, notifications: 0 };
  for (const d of days) {
    const due = addDays(base, d);
    const invoices = await Invoice.findAll({ where: { complexId: ctx.complexId, dueDate: due, status: { [Op.in]: ['issued', 'partially_paid'] }, balance: { [Op.gt]: 0 }, invoiceType: { [Op.notIn]: ['credit_note'] } },
      include: [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }] });
    const tplApp = await getTemplate(ctx, 'payment_reminder', 'in_app'), tplMail = await getTemplate(ctx, 'payment_reminder', 'email');
    for (const inv of invoices) {
      const personIds = inv.billedPersonId ? [inv.billedPersonId] : await personsOfUnits(ctx.complexId, [inv.unitId]);
      const vars = { invoiceNumber: inv.invoiceNumber, amount: money(inv.balance), dueDate: inv.dueDate, unit: inv.unit.code, days: d };
      const title = render((tplApp && tplApp.subject) || 'Tu factura {{invoiceNumber}} vence en {{days}} día(s)', vars);
      const body = render((tplApp && tplApp.body) || 'Tienes un saldo de ${{amount}} con vencimiento el {{dueDate}}.', vars);
      const r = await fanOut(ctx, { personIds, type: 'payment_reminder', title, body, data: { invoiceId: inv.id }, entityType: 'invoices', entityId: inv.id, channels: ['in_app'], dedupeKey: `payment_reminder:${inv.id}:${d}` });
      const mail = await fanOut(ctx, { personIds, type: 'payment_reminder', title: render((tplMail && tplMail.subject) || title, vars), body: render((tplMail && tplMail.body) || body, vars),
        data: { invoiceId: inv.id }, entityType: 'invoices', entityId: inv.id, channels: ['email'], dedupeKey: `payment_reminder:${inv.id}:${d}` });
      out.invoices++; out.notifications += Object.values(r.created).concat(Object.values(mail.created)).reduce((a, b) => a + b, 0);
    }
  }
  return out;
}
const runForComplex = (c, opts = {}) => runInTenant({ complexId: c.id, companyId: c.company_id, userId: null }, () => remindComplex({ complexId: c.id, timezone: c.timezone }, opts));

async function run() {
  const rows = await adminQuery(`SELECT c.id, c.company_id, c.timezone FROM complexes c JOIN billing_settings b ON b.complex_id = c.id AND b.deleted_at IS NULL
    WHERE c.deleted_at IS NULL AND c.status = 'active' AND cardinality(b.reminder_days_before_due) > 0
      AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.company_id = c.company_id AND s.deleted_at IS NULL AND ${liveSql('s')})`);
  for (const c of rows) { try { await runForComplex(c); } catch (err) { logger.error({ err, complexId: c.id }, 'payment reminders failed'); } }
}
module.exports = { name: 'paymentReminders', everyMs: 6 * 60 * 60 * 1000, run, runForComplex };
