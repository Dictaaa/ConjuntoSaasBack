'use strict';
/**
 * Suscripciones (ver subscriptions.service.js para el ciclo).
 *   GET   /platform/subscriptions          filtros status, planId, companyId, current (solo la más reciente de cada empresa),
 *                                         expiring (prueba o periodo que termina en 7 días), search (empresa)
 *   GET   /platform/subscriptions/:id     con su historial de facturas de la plataforma
 *   POST  /platform/subscriptions          abrir una para una empresa sin suscripción vigente
 *   PATCH /platform/subscriptions/:id     condiciones: ciclo, precio, descuento, renovación automática, fin de la prueba o del periodo
 *   POST  /platform/subscriptions/:id/{activate|past-due|suspend|cancel|renew}
 *   POST  /platform/subscriptions/:id/change-plan
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../../middlewares/validate');
const { idParams } = require('../../core/crudRouter');
const { route, ok, created } = require('../../core/http');
const { Conflict } = require('../../core/errors');
const db = require('./platform.db');
const svc = require('./subscriptions.service');
const { BILLING_CYCLES, SUBSCRIPTION_STATUSES, LIVE_SUBSCRIPTION, opt } = require('./platform.schemas');

const money = z.coerce.number().min(0).max(999_999_999_999);
const pct = z.coerce.number().min(0).max(100);
const createBody = z.object({
  companyId: z.string().uuid(),
  planId: z.string().uuid(),
  status: z.enum(['trialing', 'active']).default('trialing'),
  billingCycle: z.enum(BILLING_CYCLES).default('monthly'),
  price: opt(money),
  discountPct: opt(pct),
  startedAt: opt(z.string().date()),
  trialEndsAt: opt(z.coerce.date()),
  autoRenew: z.boolean().optional(),
}).strict();
const updateBody = z.object({
  billingCycle: z.enum(BILLING_CYCLES).optional(),
  price: money.optional(),
  discountPct: pct.optional(),
  autoRenew: z.boolean().optional(),
  cancelAtPeriodEnd: z.boolean().optional(),
  trialEndsAt: opt(z.coerce.date()),
  currentPeriodEnd: opt(z.coerce.date()),
  externalCustomerId: opt(z.string().trim().max(120)),
  externalSubscriptionId: opt(z.string().trim().max(120)),
}).strict();
const reasonBody = z.object({ reason: z.string().trim().min(3).max(500), atPeriodEnd: z.boolean().optional() }).strict();
const changePlanBody = z.object({ planId: z.string().uuid(), billingCycle: z.enum(BILLING_CYCLES).optional(), price: opt(money), discountPct: opt(pct) }).strict();
const flag = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional());
const listQuery = z.object({ page: z.coerce.number().optional(), limit: z.coerce.number().optional(), sort: z.string().max(60).optional(),
  search: z.string().max(100).optional(), status: z.enum(SUBSCRIPTION_STATUSES).optional(), planId: z.string().uuid().optional(),
  companyId: z.string().uuid().optional(), current: flag, expiring: flag });

const SORT = { createdAt: 's.created_at', currentPeriodEnd: 's.current_period_end', trialEndsAt: 's.trial_ends_at', price: 's.price', status: 's.status',
  company: 'mc.legal_name', monthlyValue: 'monthly_value' };

const r = express.Router();

r.get('/', validate({ query: listQuery }), route(async (req) => {
  const q = req.query;
  const p = db.paging(q, SORT, 's.created_at DESC');
  const where = ['s.deleted_at IS NULL', 'mc.deleted_at IS NULL'];
  if (q.status) where.push('s.status = :status');
  if (q.planId) where.push('s.plan_id = :planId');
  if (q.companyId) where.push('s.company_id = :companyId');
  if (q.current) where.push(`NOT EXISTS (SELECT 1 FROM subscriptions n WHERE n.company_id = s.company_id AND n.deleted_at IS NULL AND n.created_at > s.created_at)`);
  if (q.expiring) where.push(`s.status IN (:live) AND COALESCE(CASE WHEN s.status = 'trialing' THEN s.trial_ends_at END, s.current_period_end) < now() + interval '7 days'`);
  if (q.search) where.push('(mc.legal_name ILIKE :like OR mc.trade_name ILIKE :like OR mc.tax_id ILIKE :like)');
  const rows = await db.select(`${svc.SELECT.replace('SELECT s.*', 'SELECT s.*, count(*) OVER()::int AS total')} WHERE ${where.join(' AND ')}
      ORDER BY ${p.order} LIMIT :limit OFFSET :offset`,
  { status: q.status ?? null, planId: q.planId ?? null, companyId: q.companyId ?? null, live: LIVE_SUBSCRIPTION, like: db.like(q.search ?? ''), limit: p.limit, offset: p.offset });
  const { rows: data, meta } = db.pageResult(rows, p);
  return ok(data.map(svc.shape), meta);
}));

r.get('/:id', validate({ params: idParams }), route(async (req) => {
  const s = await svc.find(req.params.id);
  const invoices = await db.select(`SELECT id, invoice_number, issue_date, due_date, period_start, period_end, total, currency, status, paid_at
      FROM saas_invoices WHERE subscription_id = :id AND deleted_at IS NULL ORDER BY issue_date DESC LIMIT 24`, { id: s.id });
  return ok({ ...s, invoices });
}));

r.post('/', validate({ body: createBody }), route(async (req) => {
  const by = req.platform.userId;
  const id = await db.tx(by, (t) => svc.open(t, by, req.body));
  db.clearTenantCaches();
  return created(await svc.find(id));
}));

r.patch('/:id', validate({ params: idParams, body: updateBody }), route(async (req) => {
  const by = req.platform.userId;
  await db.tx(by, async (t) => {
    const s = await svc.find(req.params.id, t);
    if (['canceled', 'expired'].includes(s.status)) throw Conflict('La suscripción está cerrada: abre una nueva', 'INVALID_STATUS');
    await db.update('subscriptions', s.id, { ...req.body, updatedBy: by }, t);
  });
  db.clearTenantCaches();
  return ok(await svc.find(req.params.id));
}));

for (const action of Object.keys(svc.TRANSITIONS)) {
  const body = action === 'cancel' ? reasonBody : z.object({}).passthrough();
  r.post(`/:id/${action}`, validate({ params: idParams, body }), route(async (req) => ok(await svc.transition(req.platform.userId, req.params.id, action, req.body))));
}

r.post('/:id/change-plan', validate({ params: idParams, body: changePlanBody }), route(async (req) => ok(await svc.changePlan(req.platform.userId, req.params.id, req.body))));

module.exports = r;
