'use strict';
const express = require('express');
const { z } = require('zod');
const { BillingSetting } = require('../../models');
const validate = require('../../middlewares/validate');
const authorize = require('../../middlewares/authorize');
const { route, ok } = require('../../core/http');
const { Unprocessable } = require('../../core/errors');

const pct = z.coerce.number().min(0).max(100);
const schema = z.object({
  billingDay: z.coerce.number().int().min(1).max(28), dueDay: z.coerce.number().int().min(1).max(31),
  graceDays: z.coerce.number().int().min(0).max(90),                       // la mora empieza el día siguiente a vencimiento + gracia
  interestEnabled: z.boolean(),
  interestRateType: z.enum(['usury_max', 'fixed_annual', 'fixed_monthly']),
  interestRate: z.coerce.number().min(0).max(1000).nullable(),             // % E.A. (fixed_annual) o % mensual (fixed_monthly)
  interestCompounded: z.literal(false),                                    // anatocismo no permitido
  earlyPaymentDiscountPct: pct, earlyPaymentDays: z.coerce.number().int().min(0).max(31),
  allowPartialPayments: z.boolean(), autoGenerateInvoices: z.boolean(), autoSendInvoices: z.boolean(),
  reminderDaysBeforeDue: z.array(z.coerce.number().int().min(0).max(60)).max(5),
  invoicePrefix: z.string().max(10), receiptPrefix: z.string().max(10),
  defaultBankAccountId: z.string().uuid().nullable(), paymentInstructions: z.string().max(4000).nullable(), invoiceFooter: z.string().max(2000).nullable(),
}).partial().strict();

const r = express.Router();
const get = async (ctx) => (await BillingSetting.findOrCreate({ where: { complexId: ctx.complexId }, defaults: { complexId: ctx.complexId } }))[0];
r.get('/', authorize('settings.view'), route(async (req) => ok(await get(req.ctx))));
r.patch('/', authorize('settings.update'), validate({ body: schema }), route(async (req) => {
  const row = await get(req.ctx);
  const next = { ...row.toJSON(), ...req.body };
  if (next.interestRateType !== 'usury_max' && !(Number(next.interestRate) > 0)) throw Unprocessable('interestRate es obligatorio cuando el tipo no es "usury_max"');
  await row.update(req.body);
  return ok(await row.reload());
}));
module.exports = r;
