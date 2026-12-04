'use strict';
/**
 * Empresas administradoras (clientes del SaaS). Cada una tiene sus conjuntos y una suscripción vigente.
 *   GET  /platform/companies            filtros status, search
 *   GET  /platform/companies/:id        con conjuntos, historial de suscripciones y administradores
 *   POST /platform/companies            crea la empresa; con planId abre la prueba gratis del plan
 *   PATCH /platform/companies/:id       datos y estado (onboarding, active, inactive, suspended)
 *   POST /platform/companies/:id/admins             invitar administrador de la empresa
 *   DELETE /platform/companies/:id/admins/:adminId  quitarle el acceso
 */
const express = require('express');
const planLimits = require('../../core/planLimits');
const { z } = require('zod');
const validate = require('../../middlewares/validate');
const { idParams } = require('../../core/crudRouter');
const { route, ok, created, noContent } = require('../../core/http');
const { NotFound } = require('../../core/errors');
const db = require('./platform.db');
const { listAdmins, inviteAdmin, revokeAdmin } = require('./admins');
const subs = require('./subscriptions.service');
const { TENANT_STATUSES, DOC_TYPES, adminBody, slug, opt } = require('./platform.schemas');

const base = z.object({
  legalName: z.string().trim().min(2).max(200),
  tradeName: opt(z.string().trim().max(200)),
  taxIdType: z.enum(DOC_TYPES).default('NIT'),
  taxId: z.string().trim().min(3).max(30),
  taxIdDv: opt(z.string().trim().regex(/^\d$/)),
  email: opt(z.string().trim().email().max(200)),
  phone: opt(z.string().trim().max(30)),
  address: opt(z.string().trim().max(500)),
  website: opt(z.string().trim().max(200)),
  legalRepresentativeName: opt(z.string().trim().max(200)),
  legalRepresentativeDocument: opt(z.string().trim().max(30)),
  timezone: z.string().trim().max(50).optional(),
  status: z.enum(TENANT_STATUSES).optional(),
});
const createBody = base.extend({ slug, planId: z.string().uuid().nullable().optional() }).strict();
const updateBody = base.partial().extend({ slug: slug.optional() }).strict();
const listQuery = z.object({ page: z.coerce.number().optional(), limit: z.coerce.number().optional(), sort: z.string().max(60).optional(),
  search: z.string().max(100).optional(), status: z.enum(TENANT_STATUSES).optional() });

const SORT = { legalName: 'mc.legal_name', createdAt: 'mc.created_at', status: 'mc.status', complexCount: 'complex_count', monthlyValue: 'monthly_value' };
const nameOf = (c) => c.tradeName || c.legalName;

async function findCompany(id, t = null) {
  const c = await db.one(`SELECT * FROM management_companies WHERE id = :id AND deleted_at IS NULL`, { id }, t);
  if (!c) throw NotFound('Empresa');
  return c;
}

async function detail(id) {
  const c = await findCompany(id);
  const [complexes, subscriptions, admins, usage] = await Promise.all([
    db.select(`SELECT c.id, c.name, c.slug, c.status, c.complex_type, c.created_at,
        (SELECT count(*)::int FROM units u WHERE u.complex_id = c.id AND u.deleted_at IS NULL) AS unit_count
        FROM complexes c WHERE c.company_id = :id AND c.deleted_at IS NULL ORDER BY c.name`, { id }),
    subs.listForCompany(id),
    listAdmins({ companyId: id }),
    planLimits.usage(id),
  ]);
  const { settings, ...rest } = c;
  return { ...rest, displayName: nameOf(c), complexes, subscriptions, currentSubscription: subscriptions[0] || null, admins, usage };
}

const r = express.Router();

r.get('/', validate({ query: listQuery }), route(async (req) => {
  const q = req.query;
  const p = db.paging(q, SORT, 'mc.created_at DESC');
  const where = ['mc.deleted_at IS NULL'];
  if (q.status) where.push('mc.status = :status');
  if (q.search) where.push('(mc.legal_name ILIKE :like OR mc.trade_name ILIKE :like OR mc.tax_id ILIKE :like OR mc.slug ILIKE :like OR mc.email ILIKE :like)');
  const rows = await db.select(`
    SELECT mc.id, mc.slug, mc.legal_name, mc.trade_name, mc.tax_id_type, mc.tax_id, mc.tax_id_dv, mc.email, mc.phone, mc.status, mc.created_at,
           (SELECT count(*)::int FROM complexes c WHERE c.company_id = mc.id AND c.deleted_at IS NULL) AS complex_count,
           cur.id AS subscription_id, cur.status AS subscription_status, cur.billing_cycle, cur.monthly_value,
           p.name AS plan_name, p.price_monthly AS plan_price_monthly, count(*) OVER()::int AS total
      FROM management_companies mc
      LEFT JOIN LATERAL (SELECT s.id, s.status, s.plan_id, s.billing_cycle, ${subs.MONTHLY_SQL()} AS monthly_value
                           FROM subscriptions s WHERE s.company_id = mc.id AND s.deleted_at IS NULL
                          ORDER BY s.created_at DESC LIMIT 1) cur ON true
      LEFT JOIN plans p ON p.id = cur.plan_id
     WHERE ${where.join(' AND ')} ORDER BY ${p.order} LIMIT :limit OFFSET :offset`,
  { status: q.status ?? null, like: db.like(q.search ?? ''), limit: p.limit, offset: p.offset });
  const { rows: data, meta } = db.pageResult(rows, p);
  const num = (v) => (v === null || v === undefined ? null : Number(v));
  // monthlyValue: lo que paga la empresa al mes (precio de su suscripción con descuento); planPriceMonthly: precio de lista del plan.
  return ok(data.map(({ subscriptionId, subscriptionStatus, billingCycle, monthlyValue, planName, planPriceMonthly, ...c }) => ({
    ...c, displayName: nameOf(c),
    subscription: subscriptionId
      ? { id: subscriptionId, status: subscriptionStatus, planName, billingCycle, monthlyValue: num(monthlyValue), planPriceMonthly: num(planPriceMonthly) }
      : null,
  })), meta);
}));

r.get('/:id', validate({ params: idParams }), route(async (req) => ok(await detail(req.params.id))));

r.post('/', validate({ body: createBody }), route(async (req) => {
  const { planId, ...dto } = req.body;
  const by = req.platform.userId;
  const id = await db.tx(by, async (t) => {
    const companyId = await db.insert('management_companies', { ...dto, status: dto.status || 'onboarding', createdBy: by }, t);
    if (planId) await subs.open(t, by, { companyId, planId, status: 'trialing' });
    return companyId;
  });
  db.clearTenantCaches();
  return created(await detail(id));
}));

r.patch('/:id', validate({ params: idParams, body: updateBody }), route(async (req) => {
  const by = req.platform.userId;
  await db.tx(by, async (t) => {
    const c = await findCompany(req.params.id, t);
    const onboarded = req.body.status === 'active' && !c.onboardingCompletedAt ? { onboardingCompletedAt: new Date() } : {};
    await db.update('management_companies', c.id, { ...req.body, ...onboarded, updatedBy: by }, t);
  });
  db.clearTenantCaches();
  return ok(await detail(req.params.id));
}));

r.post('/:id/admins', validate({ params: idParams, body: adminBody }), route(async (req) => {
  const by = req.platform.userId;
  const result = await db.tx(by, async (t) => {
    const c = await findCompany(req.params.id, t);
    return inviteAdmin(t, by, req.body, { roleCode: 'company_admin', companyId: c.id, placeName: nameOf(c) });
  });
  return created({ ...(await detail(req.params.id)), invitationSent: result.invitationSent });
}));

r.delete('/:id/admins/:adminId', validate({ params: idParams.extend({ adminId: z.string().uuid() }) }), route(async (req) => {
  await db.tx(req.platform.userId, (t) => revokeAdmin(t, req.platform.userId, req.params.adminId, { companyId: req.params.id }));
  return noContent();
}));

module.exports = r;
