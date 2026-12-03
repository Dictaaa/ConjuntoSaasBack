'use strict';
/**
 * Planes del SaaS y sus funcionalidades (features: assemblies, payroll, map_builder…, que requireFeature exige en la API).
 *   GET    /platform/plans               con suscriptores vigentes y funcionalidades incluidas; filtro isActive
 *   GET    /platform/plans/:id           con todas las funcionalidades del catálogo (incluida o no, y su límite)
 *   POST   /platform/plans               `features`: claves incluidas (las demás quedan excluidas)
 *   PATCH  /platform/plans/:id           el código no cambia
 *   PUT    /platform/plans/:id/features  [{ featureKey, isEnabled, limitValue }] reemplaza la configuración
 *   DELETE /platform/plans/:id           solo si ninguna empresa lo ha usado (si no, se desactiva)
 *   GET    /platform/features            catálogo
 */
const express = require('express');
const { z } = require('zod');
const validate = require('../../middlewares/validate');
const { idParams } = require('../../core/crudRouter');
const { route, ok, created, noContent } = require('../../core/http');
const { BadRequest, Conflict, NotFound } = require('../../core/errors');
const db = require('./platform.db');
const { LIVE_SUBSCRIPTION, opt } = require('./platform.schemas');

const money = z.coerce.number().min(0).max(999_999_999_999);
const limit = opt(z.coerce.number().int().min(1).max(10_000_000));
const base = z.object({
  name: z.string().trim().min(2).max(100),
  description: opt(z.string().trim().max(1000)),
  priceMonthly: money,
  priceAnnual: opt(money),
  maxComplexes: limit,
  maxUnits: limit,
  maxUsers: limit,
  maxStorageMb: limit,
  trialDays: z.coerce.number().int().min(0).max(365).optional(),
  isPublic: z.boolean().optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(999).optional(),
});
const createBody = base.extend({
  code: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{2,40}$/, 'Solo minúsculas, números y guion bajo'),
  features: z.array(z.string().max(80)).max(100).optional(),
}).strict();
const updateBody = base.partial().strict();
const featuresBody = z.object({ features: z.array(z.object({
  featureKey: z.string().max(80), isEnabled: z.boolean(), limitValue: opt(z.coerce.number().int().min(0)),
}).strict()).max(100) }).strict();
const flag = z.preprocess((v) => (v === 'true' ? true : v === 'false' ? false : v), z.boolean().optional());
const listQuery = z.object({ page: z.coerce.number().optional(), limit: z.coerce.number().optional(), sort: z.string().max(60).optional(),
  search: z.string().max(100).optional(), isActive: flag });

const SORT = { sortOrder: 'p.sort_order', name: 'p.name', priceMonthly: 'p.price_monthly', subscriberCount: 'subscriber_count' };
const COUNTS = `(SELECT count(*)::int FROM subscriptions s WHERE s.plan_id = p.id AND s.deleted_at IS NULL AND s.status IN (:live)) AS subscriber_count,
  (SELECT COALESCE(array_agg(f.feature_key ORDER BY f.feature_key), '{}') FROM plan_features pf JOIN features f ON f.id = pf.feature_id
    WHERE pf.plan_id = p.id AND pf.is_enabled AND f.deleted_at IS NULL) AS feature_keys`;

async function detail(id) {
  const p = await db.one(`SELECT p.*, ${COUNTS} FROM plans p WHERE p.id = :id AND p.deleted_at IS NULL`, { id, live: LIVE_SUBSCRIPTION });
  if (!p) throw NotFound('Plan');
  const features = await db.select(`SELECT f.id, f.feature_key, f.name, f.module, f.description, COALESCE(pf.is_enabled, false) AS is_enabled, pf.limit_value
      FROM features f LEFT JOIN plan_features pf ON pf.feature_id = f.id AND pf.plan_id = :id
     WHERE f.deleted_at IS NULL ORDER BY f.module NULLS LAST, f.name`, { id });
  return { ...p, features };
}

/** Guarda la configuración de funcionalidades del plan (upsert por funcionalidad). */
async function saveFeatures(t, planId, entries) {
  const catalog = await db.select(`SELECT id, feature_key FROM features WHERE deleted_at IS NULL`, {}, t);
  const byKey = new Map(catalog.map((f) => [f.featureKey, f.id]));
  const unknown = entries.filter((e) => !byKey.has(e.featureKey)).map((e) => e.featureKey);
  if (unknown.length) throw BadRequest(`Funcionalidades desconocidas: ${unknown.join(', ')}`);
  for (const e of entries) {
    await db.exec(`INSERT INTO plan_features (plan_id, feature_id, is_enabled, limit_value) VALUES (:planId, :featureId, :isEnabled, :limitValue)
        ON CONFLICT (plan_id, feature_id) DO UPDATE SET is_enabled = EXCLUDED.is_enabled, limit_value = EXCLUDED.limit_value, updated_at = now()`,
    { planId, featureId: byKey.get(e.featureKey), isEnabled: e.isEnabled, limitValue: e.limitValue ?? null }, t);
  }
}

const r = express.Router();

r.get('/', validate({ query: listQuery }), route(async (req) => {
  const q = req.query;
  const p = db.paging(q, SORT, 'p.sort_order, p.name');
  const where = ['p.deleted_at IS NULL'];
  if (q.isActive !== undefined) where.push('p.is_active = :isActive');
  if (q.search) where.push('(p.name ILIKE :like OR p.code ILIKE :like)');
  const rows = await db.select(`SELECT p.*, ${COUNTS}, count(*) OVER()::int AS total FROM plans p WHERE ${where.join(' AND ')}
      ORDER BY ${p.order} LIMIT :limit OFFSET :offset`,
  { isActive: q.isActive ?? null, like: db.like(q.search ?? ''), live: LIVE_SUBSCRIPTION, limit: p.limit, offset: p.offset });
  const { rows: data, meta } = db.pageResult(rows, p);
  return ok(data, meta);
}));

r.get('/:id', validate({ params: idParams }), route(async (req) => ok(await detail(req.params.id))));

r.post('/', validate({ body: createBody }), route(async (req) => {
  const by = req.platform.userId;
  const { features = [], ...dto } = req.body;
  const id = await db.tx(by, async (t) => {
    const planId = await db.insert('plans', { ...dto, createdBy: by }, t);
    const all = await db.select(`SELECT feature_key FROM features WHERE deleted_at IS NULL`, {}, t);
    await saveFeatures(t, planId, all.map((f) => ({ featureKey: f.featureKey, isEnabled: features.includes(f.featureKey) })));
    return planId;
  });
  return created(await detail(id));
}));

r.patch('/:id', validate({ params: idParams, body: updateBody }), route(async (req) => {
  const by = req.platform.userId;
  await db.tx(by, async (t) => {
    if (!(await db.one(`SELECT id FROM plans WHERE id = :id AND deleted_at IS NULL`, { id: req.params.id }, t))) throw NotFound('Plan');
    await db.update('plans', req.params.id, { ...req.body, updatedBy: by }, t);
  });
  db.clearTenantCaches();
  return ok(await detail(req.params.id));
}));

r.put('/:id/features', validate({ params: idParams, body: featuresBody }), route(async (req) => {
  await db.tx(req.platform.userId, async (t) => {
    if (!(await db.one(`SELECT id FROM plans WHERE id = :id AND deleted_at IS NULL`, { id: req.params.id }, t))) throw NotFound('Plan');
    await saveFeatures(t, req.params.id, req.body.features);
  });
  db.clearTenantCaches();
  return ok(await detail(req.params.id));
}));

r.delete('/:id', validate({ params: idParams }), route(async (req) => {
  await db.tx(req.platform.userId, async (t) => {
    const p = await db.one(`SELECT id, (SELECT count(*)::int FROM subscriptions s WHERE s.plan_id = plans.id) AS used FROM plans WHERE id = :id AND deleted_at IS NULL`, { id: req.params.id }, t);
    if (!p) throw NotFound('Plan');
    if (p.used) throw Conflict('Hay empresas que usan o usaron este plan: desactívalo en lugar de eliminarlo', 'PLAN_IN_USE');
    await db.exec(`UPDATE plans SET deleted_at = now() WHERE id = :id`, { id: p.id }, t);
  });
  return noContent();
}));

const features = express.Router();
features.get('/', route(async () => {
  const rows = await db.select(`SELECT id, feature_key, name, module, description FROM features WHERE deleted_at IS NULL ORDER BY module NULLS LAST, name`);
  return ok(rows, { page: 1, limit: rows.length, total: rows.length, pages: 1 });
}));

module.exports = { plans: r, features };
