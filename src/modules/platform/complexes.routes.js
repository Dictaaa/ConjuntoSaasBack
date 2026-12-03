'use strict';
/**
 * Conjuntos de todas las empresas.
 *   GET   /platform/complexes          filtros status, companyId, search
 *   GET   /platform/complexes/:id      con empresa, suscripción de la empresa, conteos y administradores
 *   POST  /platform/complexes          lo crea en una empresa (respeta max_complexes del plan). El trigger trg_complexes_seed
 *                                      siembra sus valores por defecto.
 *   PATCH /platform/complexes/:id      datos y estado; al activarlo se guarda activated_at
 *   POST  /platform/complexes/:id/admins             invitar administrador del conjunto (complex_admin)
 *   DELETE /platform/complexes/:id/admins/:adminId
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../../middlewares/validate');
const { idParams } = require('../../core/crudRouter');
const { route, ok, created, noContent } = require('../../core/http');
const { Conflict, NotFound } = require('../../core/errors');
const db = require('./platform.db');
const { listAdmins, inviteAdmin, revokeAdmin } = require('./admins');
const subs = require('./subscriptions.service');
const { TENANT_STATUSES, DOC_TYPES, COMPLEX_TYPES, LIVE_SUBSCRIPTION, adminBody, slug, opt } = require('./platform.schemas');

const color = opt(z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color hexadecimal (#RRGGBB)'));
const base = z.object({
  name: z.string().trim().min(2).max(200),
  legalName: opt(z.string().trim().max(200)),
  taxIdType: z.enum(DOC_TYPES).optional(),
  taxId: opt(z.string().trim().max(30)),
  taxIdDv: opt(z.string().trim().regex(/^\d$/)),
  complexType: z.enum(COMPLEX_TYPES).optional(),
  address: opt(z.string().trim().max(500)),
  neighborhood: opt(z.string().trim().max(120)),
  phone: opt(z.string().trim().max(30)),
  email: opt(z.string().trim().email().max(200)),
  website: opt(z.string().trim().max(200)),
  primaryColor: color,
  secondaryColor: color,
  timezone: z.string().trim().max(50).optional(),
  totalUnits: opt(z.coerce.number().int().min(1).max(100000)),
  constructionYear: opt(z.coerce.number().int().min(1800).max(2100)),
  status: z.enum(TENANT_STATUSES).optional(),
});
const createBody = base.extend({ companyId: z.string().uuid(), slug }).strict();
const updateBody = base.partial().extend({ slug: slug.optional() }).strict();
const listQuery = z.object({ page: z.coerce.number().optional(), limit: z.coerce.number().optional(), sort: z.string().max(60).optional(),
  search: z.string().max(100).optional(), status: z.enum(TENANT_STATUSES).optional(), companyId: z.string().uuid().optional() });

const SORT = { name: 'c.name', createdAt: 'c.created_at', status: 'c.status', unitCount: 'unit_count', company: 'mc.legal_name' };
const COUNTS = `(SELECT count(*)::int FROM units u WHERE u.complex_id = c.id AND u.deleted_at IS NULL) AS unit_count,
  (SELECT count(DISTINCT m.user_id)::int FROM memberships m WHERE m.complex_id = c.id AND m.deleted_at IS NULL AND m.status = 'active') AS user_count`;
const companyOf = ({ companyLegalName, companyTradeName, companyStatus, ...c }) => ({
  ...c, company: { id: c.companyId, legalName: companyLegalName, tradeName: companyTradeName, displayName: companyTradeName || companyLegalName, status: companyStatus },
});

async function findComplex(id, t = null) {
  const c = await db.one(`SELECT c.*, mc.legal_name AS company_legal_name, mc.trade_name AS company_trade_name, mc.status AS company_status, ${COUNTS}
      FROM complexes c JOIN management_companies mc ON mc.id = c.company_id WHERE c.id = :id AND c.deleted_at IS NULL`, { id }, t);
  if (!c) throw NotFound('Conjunto');
  const { settings, mapConfig, ...rest } = c;
  return companyOf(rest);
}

async function detail(id) {
  const c = await findComplex(id);
  const [history, admins] = await Promise.all([subs.listForCompany(c.companyId), listAdmins({ complexId: id })]);
  return { ...c, subscription: history[0] || null, admins };
}

/** Límite de conjuntos del plan vigente de la empresa (NULL = ilimitado). */
async function assertComplexLimit(t, companyId) {
  const row = await db.one(`SELECT p.max_complexes, p.name,
        (SELECT count(*)::int FROM complexes c WHERE c.company_id = :companyId AND c.deleted_at IS NULL) AS used
      FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.company_id = :companyId AND s.deleted_at IS NULL AND s.status IN (:live) ORDER BY s.created_at DESC LIMIT 1`,
  { companyId, live: LIVE_SUBSCRIPTION }, t);
  if (row && row.maxComplexes !== null && row.used >= row.maxComplexes) {
    throw Conflict(`El plan ${row.name} permite ${row.maxComplexes} conjunto(s) y la empresa ya tiene ${row.used}: cámbiale el plan`, 'PLAN_LIMIT');
  }
}

const r = express.Router();

r.get('/', validate({ query: listQuery }), route(async (req) => {
  const q = req.query;
  const p = db.paging(q, SORT, 'c.created_at DESC');
  const where = ['c.deleted_at IS NULL', 'mc.deleted_at IS NULL'];
  if (q.status) where.push('c.status = :status');
  if (q.companyId) where.push('c.company_id = :companyId');
  if (q.search) where.push('(c.name ILIKE :like OR c.slug ILIKE :like OR c.tax_id ILIKE :like OR c.address ILIKE :like OR mc.legal_name ILIKE :like OR mc.trade_name ILIKE :like)');
  const rows = await db.select(`
    SELECT c.id, c.company_id, c.name, c.slug, c.complex_type, c.tax_id, c.address, c.status, c.activated_at, c.created_at,
           mc.legal_name AS company_legal_name, mc.trade_name AS company_trade_name, mc.status AS company_status, ${COUNTS}, count(*) OVER()::int AS total
      FROM complexes c JOIN management_companies mc ON mc.id = c.company_id
     WHERE ${where.join(' AND ')} ORDER BY ${p.order} LIMIT :limit OFFSET :offset`,
  { status: q.status ?? null, companyId: q.companyId ?? null, like: db.like(q.search ?? ''), limit: p.limit, offset: p.offset });
  const { rows: data, meta } = db.pageResult(rows, p);
  return ok(data.map(companyOf), meta);
}));

r.get('/:id', validate({ params: idParams }), route(async (req) => ok(await detail(req.params.id))));

r.post('/', validate({ body: createBody }), route(async (req) => {
  const by = req.platform.userId;
  const id = await db.tx(by, async (t) => {
    const company = await db.one(`SELECT id, timezone FROM management_companies WHERE id = :id AND deleted_at IS NULL`, { id: req.body.companyId }, t);
    if (!company) throw NotFound('Empresa');
    await assertComplexLimit(t, company.id);
    const status = req.body.status || 'onboarding';
    return db.insert('complexes', { ...req.body, timezone: req.body.timezone || company.timezone, status,
      activatedAt: status === 'active' ? new Date() : undefined, createdBy: by }, t);
  });
  db.clearTenantCaches();
  return created(await detail(id));
}));

r.patch('/:id', validate({ params: idParams, body: updateBody }), route(async (req) => {
  const by = req.platform.userId;
  await db.tx(by, async (t) => {
    const c = await findComplex(req.params.id, t);
    const activated = req.body.status === 'active' && !c.activatedAt ? { activatedAt: new Date() } : {};
    await db.update('complexes', c.id, { ...req.body, ...activated, updatedBy: by }, t);
  });
  db.clearTenantCaches();
  return ok(await detail(req.params.id));
}));

r.post('/:id/admins', validate({ params: idParams, body: adminBody }), route(async (req) => {
  const by = req.platform.userId;
  const result = await db.tx(by, async (t) => {
    const c = await findComplex(req.params.id, t);
    return inviteAdmin(t, by, req.body, { roleCode: 'complex_admin', complexId: c.id, placeName: c.name });
  });
  return created({ ...(await detail(req.params.id)), invitationSent: result.invitationSent });
}));

r.delete('/:id/admins/:adminId', validate({ params: idParams.extend({ adminId: z.string().uuid() }) }), route(async (req) => {
  await db.tx(req.platform.userId, (t) => revokeAdmin(t, req.platform.userId, req.params.adminId, { complexId: req.params.id }));
  return noContent();
}));

module.exports = r;
